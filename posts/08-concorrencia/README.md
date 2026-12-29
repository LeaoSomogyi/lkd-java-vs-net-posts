# Post #8 — Concorrência (virtual threads x async/await)

| | |
|---|---|
| **Java** | [lkd-concorrencia-8-java](https://github.com/LeaoSomogyi/lkd-concorrencia-8-java) — Spring Boot 4.2.1 / Java 25 / virtual threads |
| **.NET** | [lkd-concorrencia-8-net](https://github.com/LeaoSomogyi/lkd-concorrencia-8-net) — ASP.NET Core 10 / async/await |
| **Swagger** | Java: http://localhost:8081/swagger · .NET: http://localhost:8082/swagger (Authorize → `lkd-demo-key`) |
| **Post** | [linkedin.md](linkedin.md) · carrossel: `carrossel.pdf` (_a produzir_) |
| **Status** | ✅ CI verde (157 testes Java / 211 testes .NET, Docker, Swagger e smoke test) · ✅ validação local e k6 |

## O problema

Uma API passa a maior parte do tempo **esperando**: o banco, outro serviço. Se cada espera prende uma thread, a conta é cruel:
200 threads e 200 ms de espera dão, no máximo, 200 / 0,2 s = **1.000 requisições por segundo**, com a CPU parada.

As duas stacks resolveram isso, em lugares diferentes:

- **O Java mudou a thread.** O código continua bloqueante, e a JVM solta a thread do sistema durante a espera.
- **O .NET mudou o código.** O compilador corta o método em cada `await`, e a thread volta para o pool.

```java
Thread.sleep(200);                          // numa virtual thread, não prende thread do sistema
```

```csharp
await Task.Delay(200, cancellationToken);   // o resto do método continua depois, em qualquer thread livre
```

> Os "fornecedores" e o "serviço de estoque" dos repos são simulados com uma espera dentro do processo. Clientes HTTP são o post #16.

## Em que thread eu estou?

`GET /api/concurrency/threads` anota a thread, espera 50 ms e anota de novo. No CI:

| | Antes | Depois | Mesma thread? |
|---|---|---|---|
| Java | virtual thread 140 | virtual thread 140 | sempre |
| .NET | thread 16 do pool | thread 9 do pool | às vezes (em 4 de 5 chamadas, mudou) |

No Java, a requisição tem uma thread do começo ao fim, e `ThreadLocal`, stack trace e debugger funcionam como sempre. No .NET, "a thread
da requisição" não existe.

## "No Boot 4 já vem ligado". Não vem.

Vários textos dizem que o Spring Boot 4 liga as virtual threads por padrão. O
[código da versão 4.2.1](https://github.com/spring-projects/spring-boot/blob/v4.2.1/core/spring-boot/src/main/java/org/springframework/boot/thread/Threading.java)
diz o contrário: a propriedade é lida com `false` como padrão. Se você não escreveu isto, sua API atende em um pool de 200 threads:

```yaml
spring.threads.virtual.enabled: true
```

## O modo errado de cada um

Os dois repos ligam o próprio erro clássico por uma variável de ambiente, para dar para medir:

- **Java**: esquecer de ligar as virtual threads.
- **.NET**: um `.GetAwaiter().GetResult()` no meio de um caminho `async` (o mesmo que `.Result`). A thread do pool fica parada.

No .NET há um efeito extra. A cotação consulta três fornecedores (100, 150 e 200 ms) com `Task.WhenAll`:

| Cotação, no CI | Tempo |
|---|---|
| Um de cada vez | ~450 ms nas duas stacks |
| Em paralelo | 200 ms nas duas stacks |
| "Em paralelo" com chamada bloqueante, no .NET | **452 ms** |

**`Task.WhenAll` não cria paralelismo**: ele espera tarefas que já começaram. Se cada chamada bloqueia antes de devolver a `Task`, a
segunda só começa quando a primeira termina.

## A fila que recusava requisições

Tirar o limite de threads leva 1.000 requisições juntas até o pool de conexões do Mongo, que tem 100. As outras esperam numa fila, e os
drivers tratam essa fila de jeitos diferentes. No .NET (`MongoDB.Driver` 3.14.2), por padrão cabem **500** esperando. Quem chega depois
disso é recusado na hora, com `MongoWaitQueueFullException`. O driver Java não recusou nenhuma na mesma carga.

Com a fila padrão, o .NET `async` teve 4.177 erros por rodada (mediana), mesmo com p95 de 219 ms: recusar é rápido, e a latência
sozinha não mostra o problema. A correção é uma linha, sem mexer no pool:

```csharp
settings.WaitQueueSize = 10_000;   // padrão: 500. A propriedade está marcada como obsoleta no driver 3.x
```

Com ela, as rodadas novas não tiveram erro. No modo bloqueante, o que antes virava recusa passou a aparecer como espera: o p95 foi de
1,7 s para 2,1 s. O antes e depois está em [Performance](#performance).

## O que um lado tem pronto e o outro precisa codar à mão

| Recurso | Tem pronto | Do outro lado, à mão |
|---|---|---|
| **Ligar sem mexer no código** | **Spring**: uma propriedade | **.NET**: `async` do controller ao driver |
| **Limitar um método a N execuções** | **Spring**: `@ConcurrencyLimit(2)` | **.NET**: `SemaphoreSlim`, `try` e `finally` |
| **Limite na porta, com fila limitada e 503** | **.NET**: `AddConcurrencyLimiter` com `PermitLimit` e `QueueLimit` | **Spring**: um interceptor com `Semaphore` e um contador |
| **Contexto nas tarefas paralelas** | **.NET**: o `AsyncLocal` vai junto | **Spring**: o `MDC` é um `ThreadLocal`; é preciso copiá-lo para a outra thread |
| **Cancelar quando o cliente desiste** | **.NET**: o `CancellationToken` da action | **Spring MVC**: não há equivalente; a defesa é o prazo |

O limite por método, lado a lado. O comportamento é o mesmo: seis pedidos juntos, nunca mais de dois imprimindo, todos atendidos.

```java
@ConcurrencyLimit(2)
public PrintedLabel print(long arrivedAtNanos) { ... }
```

```csharp
await _slots.WaitAsync(cancellationToken);   // fora do try: cancelar aqui não pode devolver uma vaga que não pegou
try { ... }
finally { _slots.Release(); }
```

E no sentido contrário, "2 rodando, 2 na fila, o resto recebe 503" é configuração no .NET:

```csharp
options.AddConcurrencyLimiter("export", limiter => { limiter.PermitLimit = 2; limiter.QueueLimit = 2; });
```

No Spring, o `@ConcurrencyLimit` espera ou rejeita na hora (`policy = REJECT`). O que falta é só a fila limitada, e ela é o
`ExportLimitInterceptor` do repo Java.

## O cliente desistiu. Alguém avisou o servidor?

A cotação sequencial com um fornecedor lento leva mais de 3 segundos. O cliente desiste depois de 1:

```mermaid
sequenceDiagram
    participant C as Cliente
    participant N as ASP.NET Core
    participant J as Spring MVC
    C->>N: GET quote lento
    C->>J: GET quote lento
    Note over C: desiste depois de 1 s
    C--xN: fecha a conexão
    C--xJ: fecha a conexão
    Note over N: o token é cancelado e o trabalho para
    Note over J: ninguém avisa, e o trabalho vai até o fim
```

| Chamadas a fornecedores, no CI | Iniciadas | Concluídas | Canceladas |
|---|---|---|---|
| ASP.NET Core | 2 | 1 | 1 |
| Spring MVC | 3 | 3 | 0 |

No .NET, isso só funciona se o `CancellationToken` for repassado até o fim. No Spring, a saída é não deixar o trabalho passar de um
**prazo**, que as duas stacks têm: `invokeAll(tasks, 500, MILLISECONDS)` e `CancelAfter`. Com ele, a cotação lenta sai em 500 ms com as
duas ofertas que chegaram a tempo.

## Pegadinhas

1. **No Java, um `ExecutorService` como `@Bean` derruba o `applicationTaskExecutor` do Boot**, sem aviso. Guarde-o dentro do componente que o usa.
2. **`synchronized` não prende mais o carrier.** Desde o JDK 24 ([JEP 491](https://openjdk.org/projects/jdk/25/jeps-since-jdk-21)), o conselho de trocar tudo por `ReentrantLock` envelheceu.
3. **`@ConcurrencyLimit` falha em silêncio** sem `@EnableResilientMethods`, e em chamada de dentro da própria classe.
4. **No .NET, a `OperationCanceledException` tem dois donos**: o prazo e o cliente. Só o primeiro merece resposta.
5. **`UseRateLimiter` antes do `UseRouting`** ignora o `[EnableRateLimiting]`, e tudo passa.
6. **Os limites valem por instância.** Com três réplicas, o "2 por vez" vira 6.

## Quando isto não ajuda

- **Trabalho de CPU.** Duas CPUs continuam sendo duas.
- **Quando o gargalo é o próximo da fila.** Sem o limite de threads, 1.000 requisições chegam juntas ao pool de conexões do Mongo, que tem 100 por padrão nos dois drivers. No .NET, a fila de espera também tem limite: ver [A fila que recusava requisições](#a-fila-que-recusava-requisições).
- **Uma requisição sozinha** não fica mais rápida. O ganho é quantas cabem ao mesmo tempo.

## O que vem por aí

- **Java**: o `StructuredTaskScope`, feito para o fan-out, ainda é prévia no Java 25. Vira final no [JDK 28](https://www.infoq.com/news/2026/10/jep-543-jdk-28/), previsto para março de 2027.
- **.NET 11** (novembro de 2026): o *runtime async* passa para o runtime o trabalho que hoje é do compilador. É um recurso em [preview](https://learn.microsoft.com/en-us/dotnet/csharp/asynchronous-programming/runtime-async), que se liga por projeto, e o código não muda.

## Pontos fortes de cada lado

**Virtual threads (Java)**
- Código bloqueante, simples de ler e de depurar, com a vazão de código assíncrono.
- Uma propriedade muda a API inteira, inclusive o driver síncrono.
- `@ConcurrencyLimit` protege quem não aguenta a nova vazão.

**async/await (.NET)**
- A espera aparece no código: dá para ver, na assinatura, onde a requisição para.
- Cancelamento e contexto viajam juntos, do controller ao driver.
- O limitador de requisições, com fila, já vem no framework.

## Performance

Dois cenários, um depois do outro, com 2 CPUs e 1 GB por app:
- **Espera**: 1.000 usuários por 30 s, cada requisição com uma busca no Mongo e 200 ms de espera. Teto teórico: 5.000 req/s.
- **Fan-out**: 200 usuários por 20 s na cotação em paralelo. Teto teórico: 1.000 req/s.

O teto é o mesmo para os dois. **Chegar perto dele quer dizer que a espera não custou thread**; não é corrida de velocidade.

Medido em 28/12/2026 num Apple M5 (Docker 29.9.3 com 10 CPUs e 8 GB; 2 CPUs e 1 GB por app), Java 25 + Spring Boot 4.2.1, .NET 10 + ASP.NET Core 10, `mongo:8`, k6 2.4.0 em container, um app de cada vez, sem outros containers na máquina.

Mediana das rodadas 2 a 5 (modos certos) e 2 a 3 (modos errados), com `down -v` entre rodadas; a rodada 1 é warmup. O req/s divide as requisições pela duração nominal do cenário (30 s e 20 s). Os percentis incluem as respostas com erro, que são rápidas.

| Modo | Espera: req/s com sucesso (mín–máx) | Espera: p50 | Espera: p95 | Espera: p99 (mín–máx) | Fan-out: req/s | Fan-out: p50 / p95 / p99 | Cotações incompletas | Erros HTTP | Pico de memória |
|---|---|---|---|---|---|---|---|---|---|
| Spring Boot 4, virtual threads | 4.649 (4.584–4.708) | 205 ms | 237 ms | 349 (303–421) ms | 953 (937–957) | 209 / 222 / 255 ms | 0 | 0 | 789 MiB |
| Spring Boot 4, 200 threads (o padrão) | 1.012 (1.012–1.013) | 1.019 ms | 1.142 ms | 1.171 (1.134–1.208) ms | 971 (971–971) | 204 / 212 / 266 ms | 0 | 0 | 545 MiB |
| ASP.NET Core 10, async | 4.872 (4.856–4.892) | 203 ms | 214 ms | 245 (237–247) ms | 974 (970–980) | 205 / 214 / 235 ms | 0 | 0 | 157 MiB |
| ASP.NET Core 10, bloqueante | 935 (867–1.004) | 979 ms | 2.076 ms | 4.471 (4.352–4.590) ms | 434 (433–434) | 460 / 481 / 629 ms | 1 | 0 | 235 MiB |

**A fila do driver .NET:** por padrão, o driver aceita 5 vezes o pool (500) esperando uma conexão e recusa o excedente com `MongoWaitQueueFullException` (conferido no log do modo `async`). O driver Java não recusou. O repo .NET passou a usar fila de 10.000, com o mesmo pool de 100. Antes e depois, pela mesma regra de mediana:

| Modo ASP.NET Core | Fila do driver | Espera: req/s com sucesso | Espera: p95 | Espera: p99 | Erros HTTP |
|---|---|---|---|---|---|
| async | 500 (padrão) | 4.666 | 219 ms | 241 ms | 4.177 |
| async | 10.000 | 4.872 | 214 ms | 245 ms | 0 |
| bloqueante | 500 (padrão) | 548 | 1.703 ms | 2.973 ms | 39.950 |
| bloqueante | 10.000 | 935 | 2.076 ms | 4.471 ms | 0 |

> **Ressalva:** a espera é simulada. O teste mede quantas requisições cabem esperando ao mesmo tempo, e não a velocidade de cada stack.

## Como reproduzir

```bash
# na raiz deste repositório
docker compose down -v
export POST=concorrencia-8 POST_DIR=08-concorrencia
docker compose up --build -d

# a mesma thread de um lado, qualquer thread do outro
for p in 8081 8082; do curl -s http://localhost:$p/api/concurrency/threads | jq -c; done

# carga, um lado de cada vez
docker compose --profile perf run --rm --no-deps k6-java
docker compose --profile perf run --rm --no-deps k6-net

# o modo errado, com outro nome de arquivo. O --no-deps evita recriar o app no modo certo
JAVA_VIRTUAL_THREADS=false docker compose up -d --force-recreate --no-deps java
docker compose --profile perf run --rm --no-deps -e STACK=spring-boot-4-platform k6-java
NET_BLOCKING_CALLS=true docker compose up -d --force-recreate --no-deps net
docker compose --profile perf run --rm --no-deps -e STACK=aspnetcore-10-blocking k6-net
```

## Fontes

- Código-fonte nas versões usadas: [Spring Boot 4.2.1](https://github.com/spring-projects/spring-boot/tree/v4.2.1), [Spring Framework 7.1.1](https://github.com/spring-projects/spring-framework/tree/v7.1.1), [ASP.NET Core 10.0.16](https://github.com/dotnet/aspnetcore/tree/v10.0.16), [runtime do .NET 10.0.16](https://github.com/dotnet/runtime/tree/v10.0.16)
- [Spring Boot: execução de tarefas e virtual threads](https://docs.spring.io/spring-boot/reference/features/task-execution-and-scheduling.html)
- [JEPs entre o JDK 21 e o 25](https://openjdk.org/projects/jdk/25/jeps-since-jdk-21) e [JEP 543 no JDK 28](https://www.infoq.com/news/2026/10/jep-543-jdk-28/)
- [Novidades do ASP.NET Core no .NET 11](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-11?view=aspnetcore-11.0) e [runtime async no C#](https://learn.microsoft.com/en-us/dotnet/csharp/asynchronous-programming/runtime-async)
