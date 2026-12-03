# Post #1 — Pipeline de middlewares

| | |
|---|---|
| **Java** | [lkd-middlewares-1-java](https://github.com/LeaoSomogyi/lkd-middlewares-1-java) — Spring Boot 4.1 / Java 25 |
| **.NET** | [lkd-middlewares-1-net](https://github.com/LeaoSomogyi/lkd-middlewares-1-net) — ASP.NET Core 10 |
| **Swagger** | Java: http://localhost:8081/swagger · .NET: http://localhost:8082/swagger (Authorize → `lkd-demo-key`) |
| **Post** | [linkedin.md](linkedin.md) · carrossel: `carrossel.pdf` |
| **Status** | ✅ CI verde (build, testes, Docker, smoke test e Swagger) · ✅ validação e k6 local (02/12/2026) |

## O problema

Toda API séria acaba com as mesmas preocupações transversais, que não pertencem a nenhum controller:

1. **Correlation Id**: um id por requisição, propagado no header e em toda linha de log.
2. **Tempo de resposta**: log `METHOD PATH -> STATUS em X ms` e header `X-Elapsed-Ms`.
3. **API key nas rotas de escrita** (POST/PUT/DELETE).
4. **Tratamento global de erro**: tudo vira ProblemDetails (RFC 9457), com o correlation id dentro.

As duas stacks resolvem isso, mas com modelos mentais diferentes.

## As peças lado a lado

| Peça | Spring Boot 4 | ASP.NET Core 10 |
|---|---|---|
| Correlation Id | `OncePerRequestFilter` + MDC | Middleware convencional + `ILogger.BeginScope` |
| Tempo + header | `OncePerRequestFilter` + `ContentCachingResponseWrapper` | Middleware + `Response.OnStarting` |
| API key | `HandlerInterceptor.preHandle` | Action filter global (`IAsyncActionFilter`) + `[RequireApiKey]` |
| Erro global | `@RestControllerAdvice` estendendo `ResponseEntityExceptionHandler` | `IExceptionHandler` + `AddProblemDetails()` |
| Erro de saída | `ProblemDetail` | `ProblemDetails` / `ValidationProblemDetails` |

**Spring tem três conceitos** com alcances diferentes: Filters (nível servlet, antes do Spring MVC), Interceptors (dentro do DispatcherServlet, já sabem qual handler vai rodar) e Advice (trata exceções do MVC).

**ASP.NET tem dois pipelines**: o de middlewares (toda requisição, na ordem de registro) e o de filtros do MVC (Authorization → Resource → model binding → Action → Exception → Result).

## A ordem de execução

Os dois repos expõem `GET /api/pipeline/trace`, que devolve a ordem real em que as peças rodaram:

```jsonc
// Spring Boot 4
["CorrelationIdFilter", "RequestTimingFilter", "DispatcherServlet", "ApiKeyInterceptor(skipped: GET)", "PipelineController.trace"]

// ASP.NET Core 10
["CorrelationIdMiddleware", "RequestTimingMiddleware", "Routing", "ApiKeyFilter(skipped: GET)", "PipelineController.Trace"]
```

```mermaid
flowchart LR
  subgraph Spring Boot 4
    direction TB
    F1[CorrelationIdFilter] --> F2[RequestTimingFilter] --> DS[DispatcherServlet] --> I[ApiKeyInterceptor] --> C1[Controller]
    DS -.exceções.-> A[RestControllerAdvice]
  end
  subgraph ASP.NET Core 10
    direction TB
    EH[UseExceptionHandler] --> M1[CorrelationIdMiddleware] --> M2[RequestTimingMiddleware] --> R[UseRouting] --> MS[ModelStateInvalidFilter -2000] --> AF[ApiKeyFilter 0] --> C2[Controller]
  end
```

## Pegadinhas que só aparecem rodando

### 1. POST sem API key e com body inválido: 401 ou 400?

- **Spring → 401.** O `HandlerInterceptor` roda antes do binding e do `@Valid`.
- **ASP.NET → 400.** Com `[ApiController]`, o `ModelStateInvalidFilter` tem `Order = -2000` e roda antes de um action filter de ordem padrão.

Nenhum dos dois está errado, mas o contrato muda. Para alinhar no ASP.NET, registre o filtro com ordem menor (`options.Filters.AddService<ApiKeyFilter>(order: -5000)`) ou transforme-o num authorization filter. Mantive a diferença de propósito, com teste nos dois repos.

### 2. Header depois do controller

Depois que a resposta é commitada, o `setHeader` do servlet é **ignorado em silêncio**: sem erro, sem log. Por isso o Spring precisa do `ContentCachingResponseWrapper`, que segura o corpo em memória, seta o header e só então chama `copyBodyToResponse()`. O custo é bufferizar o corpo inteiro, o que não serve para streaming ou SSE.

No ASP.NET, `Response.OnStarting` registra um callback que roda imediatamente antes dos headers saírem, sem buffer. E tem um bônus: o `ExceptionHandlerMiddleware` chama `Response.Clear()`, que apaga headers já setados mas não os callbacks, então `X-Correlation-Id` e `X-Elapsed-Ms` continuam aparecendo no 500.

### 3. Correlation Id no log

- **MDC (Spring)** é por thread. O `MDC.remove` no `finally` é obrigatório, porque o Tomcat reaproveita threads.
- **`BeginScope` (ASP.NET)** usa `AsyncLocal` e flui pelo `await`. Mas, quando a exceção chega no `IExceptionHandler`, o scope do middleware já foi descartado, então o handler reabre o scope lendo `HttpContext.Items`.

## Pontos fortes de cada lado

**Spring Boot 4**
- O `ResponseEntityExceptionHandler` já converte cerca de 20 exceções do Spring MVC em `ProblemDetail`. Sobrescrevendo `handleExceptionInternal`, todas ganham `correlationId` num ponto só.
- Exceções de interceptor e de controller caem no mesmo Advice.
- Separar Filter (servlet) e Interceptor (handler) permite escolher o nível certo: o Interceptor já sabe qual método do controller vai rodar.

**ASP.NET Core 10**
- A ordem de registro é a ordem de execução, tudo visível no `Program.cs`.
- `Response.OnStarting` resolve headers tardios sem bufferizar.
- O ProblemDetails já sai com `traceId`, e o `UseExceptionHandler` cobre o pipeline inteiro.

## Performance

Mesmo script k6 nos dois repos (`perf/load.js`): setup cria 50 produtos e depois roda 50 VUs por 30s em `GET /api/products/{id}` e `GET /api/pipeline/trace`. Cada app tem 2 CPUs e 1 GB.

> O objetivo é medir o **custo do pipeline**, não fazer um benchmark definitivo entre as stacks.

| Stack | req/s | p50 | p95 | p99 |
|---|---|---|---|---|
| Spring Boot 4 | 20.727 | 0,49 ms | 4,58 ms | 44,27 ms |
| ASP.NET Core 10 | 45.743 | 0,89 ms | 1,97 ms | 3,74 ms |

Medido em 02/12/2026, mediana das rodadas 2 a 5 de cada stack (a 1ª é warmup), em containers, um de cada vez. Apple M5 (10 núcleos, 16 GB), macOS 27.2.1, Docker 29.9.3 (VM com ~8 GB). Spring Boot 4.1.2 / Java 25, ASP.NET Core 10.0.15, MongoDB 8.3.17, k6 2.4.0. Zero falhas nas duas. Summaries completos da 5ª rodada em [perf/results](perf/results/).

### Lendo os números

- **Mediana (p50):** o Spring foi mais rápido na requisição típica (0,49 ms vs 0,89 ms).
- **Throughput e cauda:** o ASP.NET sustentou 2,2x mais requisições por segundo, e o p99 ficou em 3,7 ms contra 44 ms.
- **Os dois rodaram com a configuração padrão**, de propósito: o post é sobre pipeline, não sobre tuning.

Hipóteses para a cauda do Java, ainda **não comprovadas** (ficam para um post futuro):
- Em container com 1 GB, a JVM usa por padrão ~25% da memória como heap máxima (~256 MB), o que pode aumentar a frequência de GC.
- O Tomcat usa um pool de até 200 threads de plataforma disputando 2 CPUs; virtual threads (`spring.threads.virtual.enabled=true`) mudam esse modelo.
- O `ContentCachingResponseWrapper` do filtro de timing bufferiza todo corpo de resposta em memória (mais alocação por requisição).
- 30 segundos de carga é pouco para o JIT da JVM atingir o pico, mesmo com warmup.

## Bônus: Swagger / OpenAPI

Os dois repos expõem a UI em `/swagger` e o documento em `/openapi/v1.json`, com o botão **Authorize** para a API key.

| | Spring Boot 4 | ASP.NET Core 10 |
|---|---|---|
| Quem gera o documento | `springdoc-openapi`, biblioteca da comunidade, fora do BOM do Boot (versão fixada à mão) | `Microsoft.AspNetCore.OpenApi`, nativo desde o .NET 9 (o template deixou de trazer o Swashbuckle) |
| UI | vem no mesmo starter | pacote à parte (`Swashbuckle.AspNetCore.SwaggerUI`) |
| Customização | anotações (`@SecurityRequirement`, `@Schema`) e um bean `OpenAPI` | transformers de documento, operação e schema |

- **Nos dois**, o POST e o DELETE saíam documentados como 200: o gerador não vê o status que o método devolve em runtime. Foi preciso anotar 201 e 204.
- **No .NET**, `new OpenApiSecuritySchemeReference("ApiKey")` sem passar o documento compila e gera `"security": [{}]`, um requisito vazio, sem nenhum erro.
- **No Spring**, o slice `@WebMvcTest` não carrega o springdoc, então o teste do documento usa `@SpringBootTest`.

## Como reproduzir

```bash
# na raiz deste repositório
docker compose up --build
# Swagger: http://localhost:8081/swagger (Java) e http://localhost:8082/swagger (.NET)
docker compose --profile perf run --rm k6-java
docker compose --profile perf run --rm k6-net
```
