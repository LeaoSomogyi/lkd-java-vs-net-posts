# Post #2 — Injeção de dependência

| | |
|---|---|
| **Java** | [lkd-injecao-dependencia-2-java](https://github.com/LeaoSomogyi/lkd-injecao-dependencia-2-java) — Spring Boot 4.2 / Java 25 |
| **.NET** | [lkd-injecao-dependencia-2-net](https://github.com/LeaoSomogyi/lkd-injecao-dependencia-2-net) — ASP.NET Core 10 |
| **Swagger** | Java: http://localhost:8081/swagger · .NET: http://localhost:8082/swagger (Authorize → `lkd-demo-key`) |
| **Post** | [linkedin.md](linkedin.md) · carrossel: `carrossel.pdf` |
| **Status** | ✅ CI verde (build, testes, Docker, smoke test e Swagger) · ✅ validação local e k6 (07/12/2026) |

## O problema

Os dois frameworks têm um container de DI no centro, mas com filosofias opostas:

- **Spring:** todo bean tem **nome**, o padrão é **singleton** e o container resolve "magias" por você (proxy de escopo, `Map<String, T>`, `ObjectProvider`, `@ConditionalOnProperty`).
- **ASP.NET Core:** o container é **mínimo e explícito**. Você escolhe o lifetime em cada registro, o container **valida o grafo no startup**, e o que não existe nele (decorator, registro condicional) você escreve em C#.

Para enxergar a diferença, os dois repos expõem endpoints que mostram o container funcionando: `/api/di/lifetimes`, `/api/di/decorator` e `/api/di/registrations`, além de `/api/products/{id}/price?policy=...`.

## As 6 peças lado a lado

| Peça | Spring Boot 4.2 | ASP.NET Core 10 |
|---|---|---|
| 1. Lifetimes | singleton / `@RequestScope` / prototype | `AddSingleton` / `AddScoped` / `AddTransient` |
| 2. Serviço por requisição (`RequestContext`) | `@RequestScope`, injetado por construtor até em singleton (chega um proxy CGLIB) | `AddScoped`, recebido no `InvokeAsync` do middleware (method injection) |
| 3. Várias implementações por chave | `Map<String, PricingPolicy>` + `@Qualifier("regular")` | keyed services + `[FromKeyedServices("regular")]` |
| 4. Decorator do repository | `@Bean @Primary` + `@Qualifier("mongoProductRepository")` | factory no registro (sem Scrutor) |
| 5. Registro programático e validação | `BeanRegistrar` (novo no Spring 7) e falha no refresh do contexto | extension methods `AddXxx()` e `ValidateScopes` + `ValidateOnBuild` |
| 6. Registro condicional por configuração | `@ConditionalOnProperty` | `if (configuration.GetValue(...))` no registro |
| Bônus | `@ConditionalOnMissingBean` | `TryAddSingleton` |

## O coração do post: a dependência cativa

O `GET /api/di/lifetimes` mostra o id de três "sondas" (singleton, scoped e transient), vistas pelo controller e por um service. Duas chamadas seguidas, no CI:

```jsonc
// Spring Boot 4.2: transient.controller NÃO muda entre requisições
"transient": { "controller": "a5b74a0b", ... }   // 1ª chamada
"transient": { "controller": "a5b74a0b", ... }   // 2ª chamada

// ASP.NET Core 10: muda a cada requisição
"transient": { "controller": "bf0c11d5", ... }   // 1ª chamada
"transient": { "controller": "adec8598", ... }   // 2ª chamada
```

- **No Spring**, o controller é singleton. Um bean prototype injetado nele é criado **uma vez**, na injeção, e fica preso lá para sempre: é uma **dependência cativa**, e o Spring não avisa. A saída certa é pedir um novo a cada uso com `ObjectProvider<T>` (ou `@Lookup`).
- **No ASP.NET**, o controller é criado a cada requisição, então o transient também é novo a cada requisição. E se você tentar injetar um **scoped** num **singleton**, o `ValidateScopes` derruba a aplicação no startup.
- O `@RequestScope` do Spring não sofre disso: o singleton recebe um **proxy** que resolve o alvo da requisição corrente. Por isso o `scoped` muda a cada chamada nos dois lados.

## O que um lado tem pronto e o outro precisa codar à mão

| Recurso | Tem pronto | No outro lado, à mão | Onde fica observável |
|---|---|---|---|
| Registro condicional por configuração | **Spring:** `@ConditionalOnProperty` | **.NET:** `if` na configuração dentro do `AddPricingPolicies` | `BLACK_FRIDAY_ENABLED=false docker compose up -d app` → `?policy=black-friday` vira 400 e some do `/api/di/registrations` |
| Decorator | **Spring:** `@Primary` + `@Qualifier` | **.NET:** factory de 4 linhas no registro (ou Scrutor) | `/api/di/decorator` → `["CountingProductRepository","MongoProductRepository"]` |
| Detecção da dependência cativa no startup | **.NET:** `ValidateScopes` + `ValidateOnBuild` | **Spring:** um `CaptiveDependencyDetector` de ~60 linhas, em teste, que percorre o container | testes nos dois repos |

Nenhum dos dois lados está "faltando" algo: são escolhas de design. O Spring aposta em anotações avaliadas pelo container. O .NET aposta em C# comum, que você lê de cima para baixo no `Program.cs` e depura com breakpoint. Cada repo tem uma seção **"O que o <stack> não tem pronto (e tudo bem)"**.

## Pegadinhas que só aparecem rodando

### 1. Filtro do Spring escrevendo num bean `@RequestScope`

O `CorrelationIdFilter` preenche o `RequestContext`. Se ele rodar **antes** do `RequestContextFilter` do Boot (order -105), o escopo de request ainda não existe e o proxy lança `ScopeNotActiveException`. No post 1 o filtro tinha a maior precedência; aqui virou `@Order(0)`. E os testes com MockMvc **não pegam** o erro, porque o MockMvc já publica a requisição antes da cadeia de filtros. Só o Tomcat de verdade (smoke no Docker) prova.

### 2. Scoped no construtor de middleware no ASP.NET

Middleware convencional é singleton. Com `ValidateScopes`, um scoped no construtor derruba a aplicação no startup. Sem a validação, é pior: todas as requisições compartilham o mesmo `RequestContext`, em silêncio. A saída é receber o scoped como parâmetro do `InvokeAsync`. O mesmo vale para o `IExceptionHandler`, que também é singleton: ele usa `httpContext.RequestServices`.

### 3. A factory esconde a implementação no .NET

Com decorator por factory, o `ServiceDescriptor` não sabe mais qual é a classe concreta (`ImplementationType` é null). E ler `ImplementationType` de um registro **keyed** lança exceção: quem inspeciona o container precisa das propriedades `Keyed*`. No Spring, `beanFactory.getType(name)` sempre responde, e todo bean tem nome.

### 4. Keyed services são invisíveis para quem pede sem chave

No Spring, o `Map<String, PricingPolicy>` já entrega a lista de políticas registradas, e a black-friday desligada simplesmente não está no mapa. No .NET, keyed services não aparecem num `IEnumerable<IPricingPolicy>` sem chave, então a lista de chaves registradas (usada na mensagem de erro) é montada à mão, num `PricingCatalog`.

### 5. Configuração lida durante o registro

O `if` do .NET lê a configuração enquanto o container está sendo montado. No teste, a configuração tem de chegar antes: `builder.UseSetting(...)` no `WebApplicationFactory`. No Spring, o `ApplicationContextRunner().withPropertyValues(...)` resolve de forma declarativa.

## Pontos fortes de cada lado

**Spring Boot 4.2**
- `@RequestScope` com proxy permite usar dados da requisição em qualquer singleton, sem mudar o desenho.
- Nome do bean vira chave: `Map<String, T>` e `@Qualifier` saem de graça.
- `@ConditionalOnProperty` e `@ConditionalOnMissingBean` são o mesmo mecanismo que as auto-configurations do próprio Boot usam.
- `BeanRegistrar` (Spring 7) traz registro programático sem precisar de `@Bean` por classe.

**ASP.NET Core 10**
- O lifetime é explícito em cada registro, e o grafo inteiro fica visível no `Program.cs`.
- `ValidateScopes` + `ValidateOnBuild` pegam a dependência cativa (scoped em singleton) no startup, antes da primeira requisição.
- O controller nasce a cada requisição, o que elimina a classe de bug do prototype preso em singleton.
- Condicionais e decorators são C# comum: fáceis de ler, testar e depurar.

## Performance

Mesmo script k6 nos dois repos ([`perf/load.js`](perf/load.js)): o setup cria 50 produtos e depois roda 50 VUs por 30s em três endpoints, por iteração: `GET /api/products/{id}` (passa pelo decorator), `GET /api/products/{id}/price?policy=...` (resolve a política por chave) e `GET /api/di/lifetimes` (cria sondas scoped e transient a cada chamada). Cada app tem 2 CPUs e 1 GB.

> O objetivo é medir o **custo da resolução de dependências por requisição**, não fazer um benchmark definitivo entre as stacks.

| Stack | req/s | p50 | p95 | p99 | req/s (mín–máx) | p99 (mín–máx) |
|---|---|---|---|---|---|---|
| Spring Boot 4.2 | 5.888 | 1,68 ms | 72,58 ms | 84,53 ms | 5.637–6.231 | 83,99–84,95 ms |
| ASP.NET Core 10 | 45.546 | 0,78 ms | 2,01 ms | 5,08 ms | 44.975–46.038 | 4,23–5,54 ms |

Medido em 07/12/2026, mediana das rodadas 2 a 5 de cada stack (a 1ª é warmup), em containers, um de cada vez, com volume do Mongo zerado entre rodadas. Apple M5 (10 núcleos, 16 GB), macOS 27.2.1, Docker 29.9.3 (VM com ~8 GB). Spring Boot 4.2.0 / Java 25.0.5, ASP.NET Core 10.0.15, MongoDB 8.3.17, k6 2.4.0. Notebook na tomada em todas as rodadas. Nenhum check falhou (o Java registrou 2 requisições com falha por rodada, fora dos checks). Todas as rodadas em [perf/results](perf/results/).

### Lendo os números

- O p95 alto do Java coincide com o **limite de 2 CPUs**: numa rodada de diagnóstico, o container Java foi estrangulado (throttling) em 314 de 324 períodos, somando cerca de 120 s de espera entre as threads; o .NET, em 230 de 307 períodos, somando cerca de 10 s.
- Um profile (JFR) do app Java mostra a resolução de dependências em cerca de **7% das amostras de CPU**; o acesso ao Mongo (Spring Data + driver) pesa bem mais. Estes números não medem "o custo da DI" isolado.
- **A cauda não é do Mongo.** O `GET /api/di/lifetimes` não toca no banco e, no Java, tem o mesmo p95 dos outros dois endpoints (cerca de 69 ms, contra 74 ms). Quando a CPU do container esgota a cota, tudo o que está na fila espera o próximo período do agendador, seja qual for o endpoint.
- **Por endpoint (mediana das rodadas 2 a 5, p50 / p95 / p99):**

  | Endpoint | Spring Boot 4.2 | ASP.NET Core 10 |
  |---|---|---|
  | `GET /api/products/{id}` | 1,97 / 73,6 / 84,9 ms | 0,86 / 2,23 / 6,7 ms |
  | `GET /api/products/{id}/price` | 1,96 / 74,0 / 85,0 ms | 0,86 / 2,23 / 6,3 ms |
  | `GET /api/di/lifetimes` | 1,15 / 69,2 / 82,9 ms | 0,59 / 1,61 / 3,0 ms |

- **As 2 falhas por rodada do Java são do setup**, não da carga: o total de requisições é 3 × iterações + 54 (50 POSTs, 1 `lifetimes` e 3 polls de `/health`). Os dois polls que falharam são o k6 esperando o Java terminar de subir. Todas as requisições medidas passaram nos checks.
- **Comparando com o post #1, o Java ficou 3,5x mais caro por requisição e o .NET não mudou.** Com os 2 CPUs saturados nos dois casos, o Java gastou cerca de 340 µs de CPU por requisição aqui (contra cerca de 97 µs no post #1); o .NET, cerca de 44 µs nos dois posts. Este post trocou o Boot 4.1.2 pelo 4.2.0, passou dois terços das requisições pelo Mongo (no post #1 era metade) e cria beans `@RequestScope` e prototype a cada requisição. Com 7% da CPU em DI no profile, a DI sozinha não explica o salto. **Ainda não sei a causa**: fica para investigar no post de concorrência (#8), junto com virtual threads e o heap padrão da JVM em container.

## Como reproduzir

```bash
# na raiz deste repositório
POST=injecao-dependencia-2 POST_DIR=02-injecao-dependencia docker compose up --build
# Swagger: http://localhost:8081/swagger (Java) e http://localhost:8082/swagger (.NET)
curl -s http://localhost:8081/api/di/lifetimes | jq .transient   # rode duas vezes
curl -s http://localhost:8082/api/di/lifetimes | jq .transient   # rode duas vezes
POST=injecao-dependencia-2 POST_DIR=02-injecao-dependencia docker compose --profile perf run --rm k6-java
POST=injecao-dependencia-2 POST_DIR=02-injecao-dependencia docker compose --profile perf run --rm k6-net
```
