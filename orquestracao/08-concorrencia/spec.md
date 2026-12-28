# Spec compartilhada — Post #8: Concorrência (virtual threads x async/await)

Série: "ASP.NET Core vs Spring Boot" (LinkedIn) do Leão Somogyi (GitHub: LeaoSomogyi).
Objetivo: NÃO dizer qual é melhor, e sim mostrar os pontos fortes de cada stack. Os dois repos implementam
EXATAMENTE o mesmo contrato HTTP. Onde a stack se comporta diferente **de propósito** (é o conteúdo do post), a spec diz isso.

Repos (já criados, privados e vazios; o Leão torna públicos no dia da publicação):
- `lkd-concorrencia-8-java` → Java 25, **Spring Boot 4.2.x** (Spring MVC, NÃO WebFlux), Maven, **virtual threads**
- `lkd-concorrencia-8-net` → .NET 10, ASP.NET Core MVC com Controllers (SEM Minimal API), **async/await**

Escrita em 28/12/2026 (segunda, 8h38) pela rotina de produção, sem input prévio do Leão. Publicação prevista: **terça, 29/12/2026**.
Se uma execução futura encontrar este arquivo, reaproveita: só confere versões e complementa.

**Fronteira com outros posts (não invadir):** #7 (concorrência otimista e `$inc`: já feito), #13 (métricas e tracing), #16 (HTTP clients, retry, circuit
breaker). Aqui os "fornecedores" são **simulados dentro do processo**, com uma espera. O README diz isso com todas as letras.

Base de código: partir dos repos do **post #7** (`../lkd-acesso-dados-7-<stack>`) e REMOVER `search`, `by-sku`, `low-stock`, `stats`, `stock-movements`
e o que só existia para eles (filtro, regex, agregação, `ProductStats`, testes, textos do README). MANTER CRUD com paginação, `version`, auditoria, índices,
documento sem `version` (PUT), ProblemDetails, correlation id, chave de API, Swagger e G1. Nada do #7 é reexplicado no README (uma linha com link).

## Versões (conferidas em 28/12/2026 nas tags dos repositórios: nenhum patch novo desde o #7)

| Item | Versão |
|---|---|
| Spring Boot (parent) | **4.2.1** (Spring Framework 7.1.1) |
| springdoc-openapi-starter-webmvc-ui | **3.3.1** |
| .NET runtime / Microsoft.AspNetCore.OpenApi / Mvc.Testing | **10.0.16** |
| MongoDB.Driver | **3.14.2** |
| Swashbuckle.AspNetCore.SwaggerUI | **11.0.1** |
| xunit / runner / Test.Sdk | 2.9.3 / 3.1.4 / 17.14.1 |
| GitHub Actions | `checkout@v5`, `setup-java@v5`, `setup-dotnet@v5` |

**Nenhuma dependência nova** nos dois lados: tudo o que o post usa já vem no JDK, no Spring Framework, no runtime do .NET ou no ASP.NET Core.

## O tema em uma frase
Uma API passa a maior parte do tempo **esperando** (banco, outro serviço). As duas stacks resolveram o mesmo problema, não prender uma thread do sistema
operacional durante a espera, em lugares diferentes: o **Java** mudou a **thread** (virtual thread: o código continua bloqueante, quem solta a thread é a
JVM) e o **.NET** mudou o **código** (`async`/`await`: o compilador corta o método em cada `await`).

As peças (cada uma visível num endpoint, num teste ou no CI):
1. **Em que thread eu estou?** (`GET /api/concurrency/threads`)
2. **A espera que prende (ou não) uma thread** (`GET /api/products/{id}/availability`), com o **modo errado** de cada stack ligável por variável de ambiente.
3. **Fan-out**: três fornecedores em paralelo (`GET /api/products/{id}/quote`): `invokeAll` num executor de virtual threads x `Task.WhenAll`.
4. **Contexto**: o correlation id chega às tarefas paralelas? Sozinho no .NET (`AsyncLocal`), à mão no Java (`MDC` é `ThreadLocal`).
5. **Prazo e cancelamento** (`?slow=true`): `invokeAll(tasks, timeout)` + interrupção x `CancellationTokenSource.CancelAfter`. E o cliente que desiste.
6. **No máximo N por vez, o resto espera** (`POST /api/products/{id}/labels`): `@ConcurrencyLimit` x `SemaphoreSlim`.
7. **N rodando, M na fila, o resto recebe 503** (`GET /api/products/export`): interceptor com `Semaphore` x `AddRateLimiter`.

### Item obrigatório da série: "o que um lado tem pronto e o outro precisa codar à mão" (nos DOIS sentidos)

| Recurso | Tem pronto | No outro lado, à mão | Onde fica observável |
|---|---|---|---|
| **Limitar um método qualquer a N execuções** | **Spring**: `@ConcurrencyLimit(2)` + `@EnableResilientMethods` (Framework 7). Também tem `policy = REJECT` (7.0.3) e `accessTimeout` (7.1.1) | **.NET**: `SemaphoreSlim(2, 2)` com `WaitAsync`/`try`/`finally`/`Release` no serviço singleton | `labels`: 6 ao mesmo tempo, `concurrent` nunca passa de 2, todos 200 |
| **Limite na porta, com fila LIMITADA e rejeição** | **.NET**: `AddRateLimiter` + `AddConcurrencyLimiter("export", PermitLimit = 2, QueueLimit = 2)` + `[EnableRateLimiting("export")]` | **Spring**: o `@ConcurrencyLimit` espera sem limite de fila, espera com prazo ou rejeita na hora, mas não tem "até M na fila". À mão: `ExportLimitInterceptor` (~40 linhas) com `Semaphore` justo e contador de espera | `export`: 6 ao mesmo tempo → 4x 200 e 2x 503 com `Retry-After` |
| **Contexto nas tarefas paralelas** | **.NET**: `AsyncLocal` acompanha o `await`, o `Task.Run` e o `Task.WhenAll` | **Spring**: `MdcPropagation.wrap(Callable)` (~15 linhas: copia o MDC, repõe na outra thread, limpa no fim). O caminho semipronto (`spring.task.execution.propagate-context=true` + biblioteca `context-propagation` + accessor do MDC) só vale para o executor do Boot; o README cita em 2 linhas | `quote`: `correlationId` de cada oferta igual ao da requisição |
| **Cancelar quando o cliente desiste** | **.NET**: o parâmetro `CancellationToken` da action é o `HttpContext.RequestAborted` | **Spring MVC**: a API de servlet não avisa. O trabalho vai até o fim. Não há equivalente honesto à mão: a defesa é o **prazo** (peça 5) | `counters` depois de um `curl --max-time 1`: passo do CI de cada repo, com resultado DIFERENTE de propósito |
| **Ligar tudo sem mexer no código** | **Spring**: `spring.threads.virtual.enabled=true`, e o controller, o driver síncrono e o `Thread.sleep` continuam iguais | **.NET**: `async`/`await` em toda a cadeia; um `.Result` no meio estraga | peça 2, medida no k6 nos quatro modos |

README: **"O que o .NET não tem pronto (e tudo bem)"** no repo -net (limite por anotação em método; ligar sem mexer no código) e **"O que o Spring não tem pronto
(e tudo bem)"** no repo -java (fila limitada, contexto, cancelamento pelo cliente), cada um citando a seção do irmão em uma linha.

## Domínio, documento e arquitetura
Documento, índices (`sku_unique`, `price_asc`), JSON do produto, paginação e regras de validação IGUAIS aos do #7.
```
ProductController ──> ProductService ──────> ProductRepository ──> MongoDB
                  ├─> AvailabilityService ─> ProductRepository + StockGateway (espera de 200 ms)
                  ├─> QuoteService ────────> ProductRepository + SupplierGateway x3 (100, 150 e 200 ms)
                  ├─> LabelService ────────> ProductRepository + LabelPrinter (200 ms, no máximo 2 por vez)
                  └─> ExportService ───────> ProductRepository.count() + espera de 1000 ms (2 rodando + 2 na fila)
ConcurrencyController ─> threads e counters
```
Toda espera simulada passa por UM componente, `SimulatedLatency` (`await(ms)` / `WaitAsync(ms, ct)`): Java `Thread.sleep`; .NET `Task.Delay(ms, ct)`, ou
`Task.Delay(ms, ct).GetAwaiter().GetResult()` quando `App:Concurrency:BlockingCalls=true` (o "sync-over-async" clássico). É o único lugar que conhece o modo.

## Endpoints

| Método | Rota | Auth | Resposta |
|---|---|---|---|
| GET | /health | não | 200 `{"status":"UP","stack":"spring-boot-4"}` / `"aspnetcore-10"` |
| GET | /api/products?page&size&sort | não | 200 página / 400 |
| GET | /api/products/{id} | não | 200 / 404 |
| POST | /api/products | X-Api-Key | 201 / 400 / 401 / 409 |
| PUT | /api/products/{id} | X-Api-Key | 200 / 400 / 401 / 404 / 409 |
| DELETE | /api/products/{id} | X-Api-Key | 204 / 401 / 404 |
| GET | /api/products/{id}/availability | não | 200 / 404 |
| GET | /api/products/{id}/quote?mode&slow | não | 200 / 400 / 404 |
| POST | /api/products/{id}/labels (sem corpo) | X-Api-Key | 200 / 401 / 404 |
| GET | /api/products/export | não | 200 / 503 |
| GET | /api/concurrency/threads | não | 200 |
| GET | /api/concurrency/counters | não | 200 |

`export` é rota literal: não pode cair no `{id}` (teste).

### Peça 1 — `GET /api/concurrency/threads`
Anota a thread, espera 50 ms (`SimulatedLatency`), anota de novo:
```json
{ "stack": "spring-boot-4", "mode": "virtual",
  "before": { "threadId": 61, "virtual": true, "carrier": "ForkJoinPool-1-worker-1" },
  "after":  { "threadId": 61, "virtual": true, "carrier": "ForkJoinPool-1-worker-2" },
  "sameThread": true }
```
- `mode`: Java `virtual` ou `platform` (pela thread que atendeu: `Thread.currentThread().isVirtual()`); .NET `async` ou `blocking` (pela opção).
- `threadId`: Java `Thread.currentThread().threadId()`; .NET `Environment.CurrentManagedThreadId`. `virtual`: sempre `false` no .NET.
- `carrier`: a thread do sistema que carrega a virtual thread. O Java não tem API pública para isso: sai do `toString()`
  (`VirtualThread[#61,tomcat-handler-0]/runnable@ForkJoinPool-1-worker-1`), o trecho depois do `@`. `null` em thread de plataforma e no .NET. Comentar que é só para o post.
- `sameThread` = `before.threadId == after.threadId`. **A diferença que o post mostra:** no Java é sempre `true` (a requisição tem UMA virtual thread, o que pode mudar
  é o carrier); no .NET async pode dar `false` (quem continua depois do `await` é qualquer thread livre do pool). NÃO testar o valor no .NET async: é loteria.

### Peça 2 — `GET /api/products/{id}/availability`
Busca o produto (404 se não existe), espera **200 ms** (o "serviço de estoque") e responde, nesta ordem: `{"productId":"...","available":true,"stock":9}` (`available` = `stock > 0`).
É o alvo do k6. **O modo errado**, por variável de ambiente:

| | Certo (padrão) | Errado (para medir) |
|---|---|---|
| Java | `APP_VIRTUAL_THREADS=true` → `spring.threads.virtual.enabled: ${APP_VIRTUAL_THREADS:true}` no `application.yml` | `false`: Tomcat com o pool padrão de **200** threads de plataforma |
| .NET | `App__Concurrency__BlockingCalls=false` | `true`: `.GetAwaiter().GetResult()` prende a thread do pool, que cresce aos poucos (starvation) |

- **O padrão do Boot é `false`** (conferido em `Threading.java`, tag v4.2.1: `getProperty("spring.threads.virtual.enabled", boolean.class, false)`). Vários textos na internet
  dizem que no Boot 4 já vem ligado: **não vem**. Destaque no README -java e no artigo.
- Com 200 threads e 200 ms de espera, o teto do Java clássico é 200 / 0,2 s = **1.000 req/s**, por aritmética, com a CPU parada.
- No .NET, o pool nasce com o número de CPUs (2 no container). Ele percebe o bloqueio no `Task` e injeta threads (`PortableThreadPool.Blocking.cs`), com atraso. Não prometer números: o k6 mede.
- Com virtual threads o limite muda de lugar: o próximo gargalo é o pool de conexões do Mongo (**100** por padrão nos dois drivers) e a memória. Uma seção curta no README.
- `RuntimeSettingsLogger` (Java) e o `Program.cs` (.NET) logam no startup: `Modo de concorrência: virtual` / `platform` / `async` / `blocking`.

### Peças 3, 4 e 5 — `GET /api/products/{id}/quote?mode=parallel|sequential&slow=false`

| Fornecedor | Espera | Com `slow=true` | Preço |
|---|---|---|---|
| `alfa` | 100 ms | 100 ms | preço x `1.00` |
| `beta` | 150 ms | **3000 ms** | preço x `0.97` |
| `gama` | 200 ms | 200 ms | preço x `0.93` |

Preço com 2 casas, arredondamento metade para o par (`HALF_EVEN` / `Math.Round(x, 2)`), escala 2 preservada no JSON.
```json
{ "productId": "...", "mode": "parallel", "complete": true, "elapsedMs": 203,
  "bestOffer": { "supplier": "gama", "price": 185.91 },
  "offers": [ { "supplier": "alfa", "status": "OK", "price": 199.90, "correlationId": "..." }, { "...": "beta" }, { "...": "gama" } ] }
```
- `offers` sempre na ordem alfa, beta, gama. `elapsedMs` mede só a consulta aos fornecedores (relógio monotônico: `System.nanoTime` / `Stopwatch.GetTimestamp`). `bestOffer` = menor preço entre as `OK`; `null` se nenhuma.
- **`parallel` (padrão)**: três tarefas, prazo total de **500 ms**. Quem não terminou sai `{"status":"TIMEOUT","price":null,"correlationId":null}`, é **cancelado**, e `complete` vira `false`. Continua 200: resposta parcial é decisão de negócio.
- **`sequential`**: um depois do outro na própria requisição, **sem prazo** (é a régua de comparação, ~450 ms; com `slow=true`, ~3,3 s).
- `mode` ausente ou vazio = `parallel`; outro valor (diferencia maiúsculas) → 400 com `errors.mode: ["mode must be one of: parallel, sequential"]`, no formato do post 6
  (Java `@Pattern`; .NET `[RegularExpression]`). A validação vem antes do 404. `slow` ausente = `false`; valor inválido → 400 (corpo livre).
- **Contexto (peça 4)**: `SupplierGateway` NÃO recebe o correlation id por parâmetro: lê do contexto ambiente, que é o ponto da peça. Java `MDC.get("correlationId")`; .NET
  `CorrelationContext.Current` (um `AsyncLocal<string?>` estático preenchido pelo `CorrelationIdMiddleware`). O fornecedor também loga uma linha (DEBUG): o id aparece sozinho no log.
- **Java**: `SupplierFanOut`, um `@Component` DONO de um `Executors.newVirtualThreadPerTaskExecutor()` (fecha no `@PreDestroy`). `executor.invokeAll(tasks, 500, MILLISECONDS)` devolve os
  `Future` **na ordem** e cancela (interrompe) os atrasados. `future.state()` decide: `SUCCESS` → oferta, `CANCELLED` → TIMEOUT, `FAILED` → relança a causa. **Não expor o executor como bean:** o
  `applicationTaskExecutor` do Boot é `@ConditionalOnMissingBean(Executor.class)` e sumiria em silêncio (comentar no código). O fan-out usa virtual threads nos dois modos: `APP_VIRTUAL_THREADS` só troca as threads do Tomcat.
- **.NET**: `CancellationTokenSource.CreateLinkedTokenSource(requestAborted)` + `CancelAfter(500)` + `Task.WhenAll` (devolve na ordem). Cada tarefa captura `OperationCanceledException` **só se** o
  token da requisição não foi cancelado (aí é prazo, e vira TIMEOUT); se foi o cliente, deixa subir: o `UseExceptionHandler` responde 499 e não chama o `GlobalExceptionHandler` (confirmar no código do aspnetcore 10.0.16; se chamar, tratar).
- **Pegadinha do .NET, com teste:** `Task.WhenAll` não cria paralelismo. Com `BlockingCalls=true`, cada chamada só devolve a `Task` depois de terminar, e o "paralelo" leva a soma (~450 ms).
- **Java, citar sem usar:** `StructuredTaskScope` é o desenho certo para isto (uma falha cancela as irmãs, `ScopedValue` é herdado), mas está em *preview* no Java 25 (JEP 505, 5ª prévia); vira final no **JDK 28**
  (JEP 543, previsto para março/2027). O `ScopedValue` já é final no 25 (JEP 506), mas só é herdado por tarefas de um `StructuredTaskScope`: por isso não resolve a peça 4 hoje.
- **.NET, citar sem usar:** no .NET 11 (GA em 11/2026) existe o *runtime async*, opcional por projeto: o runtime assume o que hoje é a máquina de estados do compilador. O código não muda. A série segue no .NET 10 (LTS).

**Contadores** (`GET /api/concurrency/counters`), só das chamadas a fornecedores, desde o startup:
`{"started":12,"completed":11,"cancelled":1}`. Atômicos (`AtomicLong`/`Interlocked`). `cancelled` = a espera foi interrompida (`InterruptedException` / `OperationCanceledException`). Pegadinha Java: ao capturar
`InterruptedException`, repor `Thread.currentThread().interrupt()` e lançar uma exceção própria.

**O cliente desistiu** (passo do CI, NÃO entra no smoke, porque o resultado é diferente de propósito): `curl --max-time 1 ".../quote?mode=sequential&slow=true"`, esperar 4 s e ler os contadores.
- .NET: `started +2`, `completed +1`, `cancelled +1` (parou no `beta`; o `gama` nem começou).
- Java: `started +3`, `completed +3`, `cancelled +0` (trabalhou até o fim para ninguém).

### Peça 6 — `POST /api/products/{id}/labels`
Busca o produto e "imprime" a etiqueta (200 ms). A impressora só aguenta **2** por vez; o resto **espera a vez**, sem erro. Resposta 200: `{"productId":"...","sku":"...","concurrent":2,"waitedMs":201}`.
- `concurrent`: quantas impressões estavam em curso logo depois de esta começar, contando com ela (um `AtomicInteger`/`Interlocked` DENTRO do trecho protegido). `waitedMs`: tempo até entrar.
- **Java**: `LabelPrinter.print(...)` com `@ConcurrencyLimit(2)`; `@EnableResilientMethods` numa `@Configuration`. O `waitedMs` é medido passando o instante de chegada. Pegadinhas: é proxy (chamada de dentro da
  própria classe não passa pelo limite); **sem** virtual threads quem espera prende uma das 200 threads; o limite é por instância do app, não do cluster.
- **.NET**: `SemaphoreSlim` num `LabelPrinter` singleton; `await _slots.WaitAsync(ct)` FORA do `try`, `Release` no `finally`. Pegadinha: `lock` não aceita `await` dentro.

### Peça 7 — `GET /api/products/export`
Finge um relatório pesado: conta os produtos e espera **1000 ms**. Resposta 200: `{"totalProducts":42}`. **2** rodando, **2** na fila (ordem de chegada), o resto recebe na hora:
503 ProblemDetails, title `Too many concurrent requests`, detail `The export is busy. Try again in a moment.`, `type` `https://tools.ietf.org/html/rfc9110#section-15.6.4`, `instance` e `correlationId` como nos outros erros, header `Retry-After: 1`.
- **.NET**: `AddRateLimiter` com `RejectionStatusCode` 503 (já é o padrão), `AddConcurrencyLimiter("export", ...)` com `QueueProcessingOrder.OldestFirst`, e `OnRejected` escrevendo `Retry-After` e o ProblemDetails pelo `IProblemDetailsService`.
  `[EnableRateLimiting("export")]` na action; `UseRateLimiter()` **depois** do `UseRouting()` (senão não enxerga o atributo). O corpo nasce fora do MVC: o `type` e o `title` têm de sair iguais aos do contrato (o padrão do 503 seria "Service Unavailable").
- **Java**: `ExportLimitInterceptor` só em `/api/products/export`: `Semaphore(2, true)`; `tryAcquire(0, SECONDS)` (o `tryAcquire()` sem prazo fura a fila); se não deu, incrementa `waiting`: acima de 2 → decrementa e lança
  `ExportBusyException extends ErrorResponseException` (503, com o header `Retry-After` no `getHeaders()`), senão `acquire()`. A vaga volta no `afterCompletion` (não no `postHandle`: exceção no controller não passa por ele). Acrescentar 503 ao mapa `TYPES` do `ApiExceptionHandler`.
- README: o `@ConcurrencyLimit(policy = REJECT)` resolveria o caso sem fila, com uma linha. O que falta é só a fila limitada. Ser justo.

## Configuração, Docker, compose
Igual ao #7 (portas 8081/8082, `cpus: "2"`, `mem_limit: 1g`, `mongo:8`, k6 no profile `perf`), nomes `lkd-concorrencia-java-*`/`lkd-concorrencia-net-*`, imagem `<repo>:local`. **Variável nova, repassada pelo compose do repo:**
- Java: `APP_VIRTUAL_THREADS: ${APP_VIRTUAL_THREADS:-true}`. .NET: `App__Concurrency__BlockingCalls: ${BLOCKING_CALLS:-false}`.
- O serviço `k6` recebe `STACK: ${STACK:-spring-boot-4}` / `${STACK:-aspnetcore-10}`, para o resultado do modo errado sair em outro arquivo.
```bash
# modo errado: recria só o app e guarda o resultado com outro nome
APP_VIRTUAL_THREADS=false docker compose up -d --force-recreate app && STACK=spring-boot-4-platform docker compose --profile perf run --rm --no-deps k6     # Java
BLOCKING_CALLS=true       docker compose up -d --force-recreate app && STACK=aspnetcore-10-blocking docker compose --profile perf run --rm --no-deps k6     # .NET
```
(`--no-deps`: sem ele o `run` recriaria o app com o modo padrão. Conferir e documentar no README.)

## Swagger / OpenAPI
Padrão `_padrao/swagger.md`. Todas as rotas novas documentadas em pt-BR, com 401 no `labels` e 503 no `export`; `mode` com os valores possíveis.

## CI (`.github/workflows/ci.yml`)
Copiar do #7 e trocar só o necessário (solution, nomes, retirar o que era de `stats`/`search`/movimento). `docker-smoke` (`if: ${{ !cancelled() }}`):
1. sobe com `--wait`, roda o smoke; 2. G1 no log (Java), índices, tipos BSON e documento antigo com PUT, como no #7; 3. log do modo de concorrência certo;
4. **"O cliente desistiu"**: a conta dos contadores acima, com falha se não bater; 5. respostas reais de `threads` (5 vezes), `quote`, `quote?slow=true`, `labels` e do 503, para o README e o artigo;
6. **modo errado**: recria o app com a variável, espera o `/health`, confere `mode` = `platform`/`blocking` em `/api/concurrency/threads` e imprime o `elapsedMs` do `quote` (no .NET tem de ser ≥ 440; no Java continua < 440);
7. logs e `down -v` (sempre).

## scripts/smoke.sh — IDÊNTICO nos dois repos (byte a byte)
```bash
#!/usr/bin/env bash
# Smoke test do contrato HTTP — IDÊNTICO nos repos -java e -net.
# Uso: BASE_URL=http://localhost:8081 ./scripts/smoke.sh
set -euo pipefail
BASE_URL="${BASE_URL:-http://localhost:8080}"
API_KEY="${API_KEY:-lkd-demo-key}"
RUN="${RUN:-$(date +%s)}"   # SKUs e nomes únicos por execução (o índice sku_unique recusa repetidos)
fail() { echo "❌ $1" >&2; exit 1; }   # stderr: também aparece quando falha dentro de $(create ...)
ok()   { echo "✅ $1"; }

echo "Aguardando $BASE_URL/health ..."
for i in $(seq 1 60); do
  if curl -fsS "$BASE_URL/health" >/dev/null 2>&1; then break; fi
  sleep 2
  [ "$i" = 60 ] && fail "app não respondeu /health em 120s"
done
ok "/health ($(curl -fsS "$BASE_URL/health" | jq -r .stack))"

hdr=$(mktemp); body=$(mktemp)
ct='Content-Type: application/json'
get() { curl -s -o "$body" -D "$hdr" -w '%{http_code}' "$BASE_URL$1"; }
send() { # send <método> <rota> <corpo>  (com a chave)
  curl -s -o "$body" -D "$hdr" -w '%{http_code}' -X "$1" -H "$ct" -H "X-Api-Key: $API_KEY" --data-binary "$3" "$BASE_URL$2"
}
problem() { # problem <status> <title>: o ProblemDetails padrão da série (post 6)
  grep -qi '^content-type: application/problem+json' "$hdr" || fail "Content-Type não é problem+json ($1): $(grep -i '^content-type' "$hdr" || true)"
  jq -e --argjson s "$1" --arg t "$2" '.status == $s and .title == $t
    and (.type | startswith("https://tools.ietf.org/html/rfc9110#section-"))
    and (.instance | startswith("/")) and (.correlationId | length > 0)' "$body" >/dev/null \
    || fail "ProblemDetails inesperado (esperado $1 \"$2\"): $(cat "$body")"
}
errors() { # errors <json esperado>: compara o campo errors como conjunto
  jq -e --argjson e "$1" '(.errors | with_entries(.value |= sort)) == ($e | with_entries(.value |= sort))' "$body" >/dev/null \
    || fail "errors inesperado. Esperado: $1. Veio: $(jq -c .errors "$body")"
}
create() { # create <nome> <sku> <preço> <estoque> -> imprime o id
  code=$(send POST /api/products "{\"name\":\"$1\",\"sku\":\"$2\",\"price\":$3,\"stock\":$4}")
  [ "$code" = 201 ] || fail "POST $2 devolveu $code: $(cat "$body")"
  jq -r .id "$body"
}

# between <campo> <mínimo> <máximo>: tempo medido pelo servidor, em ms (com folga para a máquina do CI)
between() {
  jq -e --arg f "$1" --argjson lo "$2" --argjson hi "$3" '.[$f] >= $lo and .[$f] < $hi' "$body" >/dev/null \
    || fail "$1 fora da faixa [$2, $3): $(cat "$body")"
}
counter() { curl -s "$BASE_URL/api/concurrency/counters" | jq -r ".$1"; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp" "$hdr" "$body"' EXIT

# --- CRUD (o mesmo dos posts anteriores) --------------------------------------------------------
id=$(create "Teclado mecânico" "KEEP-$RUN" 199.90 10)
code=$(send PUT "/api/products/$id" "{\"name\":\"Teclado mecânico 2\",\"sku\":\"KEEP-$RUN\",\"price\":199.90,\"stock\":9,\"version\":0}")
[ "$code" = 200 ] || fail "PUT devolveu $code: $(cat "$body")"
jq -e '.version == 1 and .stock == 9' "$body" >/dev/null || fail "PUT inesperado: $(cat "$body")"
code=$(send PUT "/api/products/$id" "{\"name\":\"Teclado\",\"sku\":\"KEEP-$RUN\",\"price\":1,\"stock\":1,\"version\":0}")
[ "$code" = 409 ] || fail "PUT com versão velha devolveu $code"
problem 409 "Version conflict"
code=$(get "/api/products?size=1")
[ "$code" = 200 ] || fail "lista devolveu $code"
jq -e '.page.size == 1 and (.content | length) == 1' "$body" >/dev/null || fail "lista inesperada: $(cat "$body")"
code=$(send POST /api/products '{"name":"","sku":"X-1","price":1,"stock":1}')
[ "$code" = 400 ] || fail "POST inválido devolveu $code"
problem 400 "One or more validation errors occurred."
ok "CRUD: 201, 200 com version+1, 409, lista paginada, 400"

# --- Peça 1: em que thread a requisição roda ----------------------------------------------------
code=$(get /api/concurrency/threads)
[ "$code" = 200 ] || fail "threads devolveu $code"
jq -e '(.stack | type) == "string" and (.mode | IN("virtual", "platform", "async", "blocking"))
  and (.before.threadId | type) == "number" and (.after.threadId | type) == "number"
  and (.before.virtual | type) == "boolean"
  and .sameThread == (.before.threadId == .after.threadId)' "$body" >/dev/null || fail "threads inesperado: $(cat "$body")"
ok "threads ($(jq -c . "$body"))"

# --- Peça 2: a espera que prende (ou não) uma thread --------------------------------------------
code=$(get "/api/products/$id/availability")
[ "$code" = 200 ] || fail "availability devolveu $code: $(cat "$body")"
jq -e --arg id "$id" '. == {productId: $id, available: true, stock: 9}' "$body" >/dev/null || fail "availability inesperado: $(cat "$body")"
code=$(get "/api/products/000000000000000000000000/availability")
[ "$code" = 404 ] || fail "availability inexistente devolveu $code"
problem 404 "Product not found"
ok "availability -> 200 e 404"

# --- Peça 3: três fornecedores em paralelo -------------------------------------------------------
get "/api/products/$id/quote" >/dev/null   # aquece o caminho antes de medir
code=$(get "/api/products/$id/quote?mode=sequential")
[ "$code" = 200 ] || fail "quote sequential devolveu $code: $(cat "$body")"
jq -e '.mode == "sequential" and .complete == true' "$body" >/dev/null || fail "quote sequential inesperado: $(cat "$body")"
between elapsedMs 440 1500
seq_ms=$(jq -r .elapsedMs "$body")
code=$(get "/api/products/$id/quote")
[ "$code" = 200 ] || fail "quote devolveu $code: $(cat "$body")"
between elapsedMs 190 440
jq -e --arg id "$id" '.productId == $id and .mode == "parallel" and .complete == true
  and [.offers[].supplier] == ["alfa", "beta", "gama"] and all(.offers[]; .status == "OK")
  and [.offers[].price] == [199.90, 193.90, 185.91]
  and .bestOffer == {supplier: "gama", price: 185.91}' "$body" >/dev/null || fail "quote inesperado: $(cat "$body")"
grep -q '"price":199.90' "$body" || fail "escala do decimal perdida na oferta: $(cat "$body")"
ok "quote: sequencial ${seq_ms} ms, paralelo $(jq -r .elapsedMs "$body") ms, na ordem dos fornecedores"

code=$(get "/api/products/$id/quote?mode=turbo")
[ "$code" = 400 ] || fail "mode=turbo devolveu $code"
problem 400 "One or more validation errors occurred."
errors '{"mode":["mode must be one of: parallel, sequential"]}'
ok "mode inválido -> 400"

# --- Peça 4: o contexto (correlation id) chega às tarefas paralelas ------------------------------
curl -s -o "$body" -D "$hdr" -H "X-Correlation-Id: smoke-$RUN" "$BASE_URL/api/products/$id/quote"
jq -e --arg c "smoke-$RUN" 'all(.offers[]; .correlationId == $c)' "$body" >/dev/null \
  || fail "o correlation id não chegou às tarefas paralelas: $(cat "$body")"
ok "correlation id nas três tarefas"

# --- Peça 5: prazo e cancelamento ----------------------------------------------------------------
cancelled=$(counter cancelled)
code=$(get "/api/products/$id/quote?slow=true")
[ "$code" = 200 ] || fail "quote lento devolveu $code: $(cat "$body")"
between elapsedMs 490 1500
jq -e '.complete == false and [.offers[].status] == ["OK", "TIMEOUT", "OK"]
  and (.offers[1] | .supplier == "beta" and .price == null and .correlationId == null)
  and .bestOffer.supplier == "gama"' "$body" >/dev/null || fail "quote com prazo estourado inesperado: $(cat "$body")"
sleep 1   # a tarefa cancelada registra o contador na thread dela
[ "$(counter cancelled)" -gt "$cancelled" ] || fail "o fornecedor lento não foi cancelado (cancelled não aumentou)"
ok "prazo de 500 ms: resposta parcial em $(jq -r .elapsedMs "$body") ms e a tarefa lenta cancelada"

# --- Peça 6: no máximo 2 por vez, o resto ESPERA --------------------------------------------------
code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -X POST "$BASE_URL/api/products/$id/labels")
[ "$code" = 401 ] || fail "labels sem chave devolveu $code"
problem 401 "Unauthorized"
for i in 1 2 3 4 5 6; do
  curl -s -o "$tmp/label-$i" -w '%{http_code}\n' -X POST -H "X-Api-Key: $API_KEY" "$BASE_URL/api/products/$id/labels" > "$tmp/label-code-$i" &
done
wait
[ "$(cat "$tmp"/label-code-* | grep -c '^200$')" = 6 ] || fail "labels: esperado 6x 200, veio: $(cat "$tmp"/label-code-* | tr '\n' ' ')"
jq -s -e --arg s "KEEP-$RUN" 'length == 6 and all(.[]; .sku == $s and .concurrent >= 1 and .concurrent <= 2)
  and any(.[]; .concurrent == 2) and ([.[].waitedMs] | max) >= 350' "$tmp"/label-[1-6] >/dev/null \
  || fail "labels: limite de 2 não respeitado: $(cat "$tmp"/label-[1-6])"
ok "labels: 6 ao mesmo tempo, nunca mais de 2 imprimindo, todos atendidos"

# --- Peça 7: 2 rodando, 2 na fila, o resto recebe 503 ----------------------------------------------
for i in 1 2 3 4 5 6; do
  curl -s -o "$tmp/export-$i" -D "$tmp/export-hdr-$i" -w '%{http_code}\n' "$BASE_URL/api/products/export" > "$tmp/export-code-$i" &
done
wait
codes=$(cat "$tmp"/export-code-* | sort | tr '\n' ' ')
[ "$codes" = "200 200 200 200 503 503 " ] || fail "export: esperado 4x 200 e 2x 503, veio: $codes"
for i in 1 2 3 4 5 6; do
  if [ "$(cat "$tmp/export-code-$i")" = 503 ]; then
    cp "$tmp/export-$i" "$body"; cp "$tmp/export-hdr-$i" "$hdr"
    problem 503 "Too many concurrent requests"
    grep -qi '^retry-after: 1' "$hdr" || fail "503 sem Retry-After: 1"
  else
    jq -e '.totalProducts >= 1' "$tmp/export-$i" >/dev/null || fail "export inesperado: $(cat "$tmp/export-$i")"
  fi
done
code=$(get /api/products/export)
[ "$code" = 200 ] || fail "export depois da rajada devolveu $code (vaga não devolvida?)"
ok "export: 4x 200 (2 rodando + 2 na fila) e 2x 503 com Retry-After"

# --- Limpeza --------------------------------------------------------------------------------------
tmp_id=$(create "Mouse" "DEL-$RUN" 49.90 0)
code=$(get "/api/products/$tmp_id/availability")
jq -e '.available == false and .stock == 0' "$body" >/dev/null || fail "availability sem estoque inesperado: $(cat "$body")"
code=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -H "X-Api-Key: $API_KEY" "$BASE_URL/api/products/$tmp_id")
[ "$code" = 204 ] || fail "DELETE devolveu $code"
code=$(get "/api/products/$tmp_id")
[ "$code" = 404 ] || fail "GET após DELETE devolveu $code"
ok "DELETE -> 204, depois 404"

# --- Swagger --------------------------------------------------------------------------------------
code=$(get "/openapi/v1.json")
[ "$code" = 200 ] || fail "openapi devolveu $code"
jq -e '.paths["/api/products"] and .paths["/api/products/{id}/quote"] and .paths["/api/products/{id}/labels"]
  and .paths["/api/products/export"] and .paths["/api/concurrency/threads"]
  and .components.securitySchemes.ApiKey' "$body" >/dev/null || fail "openapi sem as rotas ou sem esquema ApiKey"
ok "openapi"
code=$(curl -s -L -o /dev/null -w '%{http_code}' "$BASE_URL/swagger")
[ "$code" = 200 ] || fail "swagger ui devolveu $code"
ok "swagger ui"

echo "🎉 smoke test OK em $BASE_URL"
```

## perf/load.js — IDÊNTICO nos dois repos (byte a byte)
```javascript
// k6 - concorrência: muitas requisições esperando ao mesmo tempo
// -----------------------------------------------------------------------------
// Script IDÊNTICO nos repos lkd-concorrencia-8-java e lkd-concorrencia-8-net.
// Só muda o ambiente (variáveis):
//   BASE_URL    URL do app            (default http://localhost:8080)
//   API_KEY     chave para o setup    (default lkd-demo-key)
//   STACK       nome no arquivo       (default: o "stack" devolvido por /health)
//   RESULTS_DIR pasta do summary JSON (default perf/results)
//
// Dois cenários, um depois do outro:
//   wait    30s, 1000 VUs: GET /api/products/{id}/availability -> busca por _id + 200 ms de espera
//           Teto teórico: 1000 / 0,2 s = 5.000 req/s. Com 200 threads presas, o teto cai para 200 / 0,2 s = 1.000.
//   fanout  20s, 200 VUs: GET /api/products/{id}/quote         -> três esperas em paralelo (100, 150 e 200 ms)
//           Teto teórico: 200 / 0,2 s = 1.000 req/s.
// O mesmo script mede o modo errado de cada stack (threads de plataforma no Java, chamada bloqueante no .NET):
// mude o modo do app e o STACK. Nesse modo, latência alta e até erro são o RESULTADO, não um defeito do teste.
// NÃO é benchmark definitivo.
// -----------------------------------------------------------------------------
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const API_KEY = __ENV.API_KEY || 'lkd-demo-key';
const RESULTS_DIR = (__ENV.RESULTS_DIR || 'perf/results').replace(/\/$/, '');
const PRODUCTS = 50;
const WRITE = { 'Content-Type': 'application/json', 'X-Api-Key': API_KEY };
// Cotações em que algum fornecedor passou do prazo de 500 ms. Não reprova: mostra app sem fôlego.
const quotesIncomplete = new Counter('quotes_incomplete');

export const options = {
  setupTimeout: '120s',
  scenarios: {
    wait: { executor: 'constant-vus', exec: 'wait', vus: 1000, duration: '30s', gracefulStop: '10s' },
    fanout: { executor: 'constant-vus', exec: 'fanout', vus: 200, duration: '20s', startTime: '42s', gracefulStop: '10s' },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_reqs{scenario:wait}': ['count>0'],
    'http_reqs{scenario:fanout}': ['count>0'],
    'http_req_duration{scenario:wait}': ['p(95)<1000'],
    'http_req_duration{scenario:fanout}': ['p(95)<1000'],
  },
  summaryTrendStats: ['avg', 'min', 'p(50)', 'p(95)', 'p(99)', 'max'],
};

function waitUntilHealthy() {
  for (let i = 0; i < 60; i++) {
    const res = http.get(`${BASE_URL}/health`, { tags: { endpoint: 'setup' } });
    if (res.status === 200) {
      return res.json('stack') || 'unknown';
    }
    sleep(1);
  }
  throw new Error(`App não respondeu em ${BASE_URL}/health`);
}

export function setup() {
  const stack = waitUntilHealthy();
  const mode = http.get(`${BASE_URL}/api/concurrency/threads`, { tags: { endpoint: 'setup' } }).json('mode');
  console.log(`stack: ${stack}, modo: ${mode}`);
  const runId = Date.now();
  const ids = [];
  for (let i = 0; i < PRODUCTS; i++) {
    const payload = JSON.stringify({
      name: `Produto k6 ${i}`,
      sku: `K6-${runId}-${i}`,
      price: Number((10 + i * 1.5).toFixed(2)),
      stock: 10 + i,
    });
    const res = http.post(`${BASE_URL}/api/products`, payload, { headers: WRITE, tags: { endpoint: 'setup' } });
    if (res.status !== 201) {
      throw new Error(`Falha ao criar produto (${res.status}): ${res.body}`);
    }
    ids.push(res.json('id'));
  }
  return { ids, stack, mode };
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function wait(data) {
  const res = http.get(`${BASE_URL}/api/products/${pick(data.ids)}/availability`, {
    tags: { endpoint: 'availability', name: 'GET /api/products/{id}/availability' },
  });
  check(res, { 'availability 200': (r) => r.status === 200 });
}

export function fanout(data) {
  const res = http.get(`${BASE_URL}/api/products/${pick(data.ids)}/quote`, {
    tags: { endpoint: 'quote', name: 'GET /api/products/{id}/quote' },
  });
  check(res, { 'quote 200': (r) => r.status === 200 });
  if (res.status === 200 && res.json('complete') !== true) {
    quotesIncomplete.add(1);
  }
}

export function handleSummary(data) {
  const setup = data.setup_data || {};
  const stack = __ENV.STACK || setup.stack || 'unknown';
  return {
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
    [`${RESULTS_DIR}/summary-${stack}.json`]: JSON.stringify(data, null, 2),
  };
}
```
- Medir os **quatro modos**: `spring-boot-4`, `spring-boot-4-platform`, `aspnetcore-10`, `aspnetcore-10-blocking`. Nos modos errados os limites do k6 podem reprovar: é o resultado.
- O teto teórico (5.000 e 1.000 req/s) é igual para os dois. Chegar perto dele significa "a espera não custou thread"; não é corrida de velocidade.
- 1000 conexões: se a máquina reclamar de descritores, `ulimit -n 10240` no host.

## Testes (sem Mongo real; repository em memória do #7)
Nos DOIS: CRUD, paginação, validação e erros que sobraram do #7; `availability` (200, sem estoque, 404); `quote` (paralelo < 440 ms e ordem; sequencial ≥ 440 ms; `mode` inválido; 404; preços e escala; `slow` com TIMEOUT e contador `cancelled`);
correlation id nas três ofertas; `labels` (6 simultâneos, `concurrent` ≤ 2, 401, 404); `export` (6 simultâneos → 4 e 2; `Retry-After`; vaga devolvida depois de sucesso e de **exceção**); `threads`; rota literal; OpenAPI.
Tempo em teste: margens largas, nada de `< 210 ms`. Os testes concorrentes não rodam em paralelo com outros (xUnit: coleção sem paralelismo; JUnit já é sequencial).
Só Java: `MdcDoesNotFollowVirtualThreadsTest` (sem o `wrap`, o MDC chega vazio; com ele, chega e não vaza); `ConcurrencyLimitSelfInvocationTest` (chamada interna fura o limite); a virtual thread é a mesma antes e depois do `sleep`;
`ApplicationTaskExecutorTest` (o bean do Boot existe e é `SimpleAsyncTaskExecutor`: prova que o executor do fan-out não o derrubou); contexto com `APP_VIRTUAL_THREADS=false` atende em thread de plataforma (Tomcat de verdade, `RANDOM_PORT`: o MockMvc roda na thread do teste e não prova nada).
Só .NET: `AsyncLocal` atravessa `Task.Run` e `await`; `Task.WhenAll` com chamada bloqueante leva a soma; cliente cancela → contador `cancelled` sobe e o fornecedor seguinte nem começa (`HttpClient` com `CancellationToken` sobre o `TestServer`; se ele não propagar o abort, testar o `QuoteService` direto com o token).

## README (CAPRICHADO, pt-BR)
Estrutura dos posts anteriores. Badges, link do irmão e do central; o que demonstra; **"Duas respostas para o mesmo problema"** (Mermaid `sequenceDiagram`: virtual thread desmonta do carrier no `sleep` | método cortado no `await`); arquitetura (Mermaid);
como rodar (curls de TODOS os endpoints, rajadas de 6 com `&` e `wait`; Swagger); tour "peça → arquivo"; **"O modo errado, para comparar"** (os comandos acima e a conta do teto); **"Prazo, cancelamento e o cliente que desiste"**; **"Dois jeitos de limitar"** (esperar x rejeitar, quando usar cada um);
**"Quando isto NÃO ajuda"** (trabalho de CPU: 2 CPUs continuam 2; o próximo gargalo é o pool de conexões); pegadinhas; lado a lado; pronto x à mão; testes; performance (`_(preenchido após a validação local)_`, com as quatro linhas); estrutura; licença MIT.
Repo -java: "Virtual threads vêm ligadas no Boot 4? Não." e "E o StructuredTaskScope?". Repo -net: "E o runtime async do .NET 11?".

Lado a lado (mínimo): `spring.threads.virtual.enabled` ↔ `async`/`await` na cadeia toda; `Thread.sleep` ↔ `await Task.Delay`; `newVirtualThreadPerTaskExecutor` + `invokeAll` ↔ `Task.WhenAll`; `invokeAll(tasks, timeout)` ↔ `CancelAfter`; interrupção ↔ `CancellationToken`;
`MDC`/`ThreadLocal` ↔ `AsyncLocal`; `ScopedValue` ↔ (sem equivalente direto); `StructuredTaskScope` (preview) ↔ `Task.WhenAll` + token ligado; `@ConcurrencyLimit` ↔ `SemaphoreSlim`; (à mão) interceptor + `Semaphore` ↔ `AddRateLimiter`; `synchronized`/`ReentrantLock` ↔ `lock`/`SemaphoreSlim`; carrier (`ForkJoinPool`) ↔ thread do `ThreadPool`.

## Pegadinhas esperadas
Java:
1. Padrão do Boot é thread de plataforma (peça 2). 2. `MDC` não segue para outra thread (peça 4). 3. `Executor` como bean derruba o `applicationTaskExecutor` (peça 3).
4. `synchronized` **não** prende mais o carrier desde o JDK 24 (JEP 491): o conselho antigo de trocar tudo por `ReentrantLock` envelheceu. Continua prendendo com código nativo na pilha. 5. Não fazer pool de virtual threads: limite com semáforo.
6. `InterruptedException`: repor a interrupção. 7. `ThreadLocal` caro (cache por thread) vira um por requisição. 8. `@ConcurrencyLimit` sem `@EnableResilientMethods` não faz nada, em silêncio.
9. Do #7: `jsonPath` de lista com matcher do Hamcrest; `@MockitoBean`; 429 do Maven Central (re-run do job).
.NET:
1. `.Result`/`.Wait()`/`GetAwaiter().GetResult()` prendem a thread do pool. 2. `Task.WhenAll` com método que bloqueia vira sequencial. 3. Esquecer de repassar o `CancellationToken` é não cancelar. 4. `UseRateLimiter` antes do `UseRouting` ignora o atributo.
5. `OperationCanceledException` tem dois donos: prazo ou cliente. 6. `WaitAsync` dentro do `try` devolve vaga que não pegou. 7. `AsyncLocal` desce, não sobe: valor posto num método `async` chamado não volta para quem chamou.
8. Não há `SynchronizationContext` no ASP.NET Core: `ConfigureAwait(false)` não muda nada na API. 9. Do #7: método `static` não enxerga parâmetro de construtor primário (CS9105); extensões no `ProblemDetails` pelo writer do MVC.
Ambos: 1. os limites são por instância do app. 2. Tempo em teste com margem. 3. Mermaid com rótulos entre aspas (e sem `;` nas mensagens do `sequenceDiagram`).

## Depois deste post
Nada daqui vira padrão da série automaticamente: o #9 segue como está na spec dele. Ligar virtual threads em todos os repos Java do #9 em diante é uma decisão do Leão (muda a comparação de performance com os posts anteriores).

## Validação local (para a skill lkd-post)
Quatro modos no k6. Certos (`spring-boot-4`, `aspnetcore-10`): 5 rodadas cada, mediana das rodadas 2 a 5, como sempre. Errados (`-platform`, `-blocking`): 3 rodadas bastam, mediana das 2 e 3.
O container é recriado entre rodadas. Além do req/s e dos percentis por cenário, anotar `quotes_incomplete`, erros HTTP e o pico de memória (`docker stats`) de cada modo.

## Situação (28/12/2026)
Implementado e na `main` dos dois repos, CI verde no 1º ciclo. Imprecisões achadas na implementação: `@ConcurrencyLimit` não garante ordem de chegada; o executor também pode ser bean com
`@Bean(defaultCandidate = false)`; em `sequenceDiagram`, `participant X as Nome` vai SEM aspas (elas aparecem no desenho). Bordas de `mode` e `slow` que divergem: `validacao-*.md`.

## Qualidade
Código em inglês; comentários e README em pt-BR; comentários explicam o porquê e apontam o equivalente na outra stack. Nenhum número inventado: só do CI ou do k6, com a origem.

## Fontes (consultadas em 28/12/2026)
- Código-fonte nas tags: [Spring Framework 7.1.1](https://github.com/spring-projects/spring-framework/tree/v7.1.1) (`ConcurrencyLimit`, `ConcurrencyThrottleSupport`), [Spring Boot 4.2.1](https://github.com/spring-projects/spring-boot/tree/v4.2.1) (`Threading`, `TaskExecutorConfigurations`), [aspnetcore 10.0.16](https://github.com/dotnet/aspnetcore/tree/v10.0.16) (`RateLimitingMiddleware`), [runtime 10.0.16](https://github.com/dotnet/runtime/tree/v10.0.16) (`ConcurrencyLimiter`, `PortableThreadPool.Blocking`)
- Spring Boot, execução de tarefas: https://docs.spring.io/spring-boot/reference/features/task-execution-and-scheduling.html
- JEPs do JDK 21 ao 25 (485, 491, 505, 506): https://openjdk.org/projects/jdk/25/jeps-since-jdk-21
- JEP 543, Structured Concurrency final no JDK 28: https://www.infoq.com/news/2026/10/jep-543-jdk-28/
- ASP.NET Core no .NET 11 (runtime async): https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-11?view=aspnetcore-11.0
