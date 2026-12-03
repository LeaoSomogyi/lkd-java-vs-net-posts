# Spec compartilhada — Post #1: Pipeline de Middlewares

Série: "ASP.NET Core vs Spring Boot" (LinkedIn) do Leão Somogyi (GitHub: LeaoSomogyi).
Objetivo: NÃO dizer qual é melhor, e sim mostrar os pontos fortes de cada stack. Os dois repos implementam
EXATAMENTE o mesmo contrato HTTP e o mesmo comportamento, para que a comparação seja justa.

Repos:
- `lkd-middlewares-1-java` → Java 25, Spring Boot 4.1.2 (Spring MVC, NÃO WebFlux), Maven
- `lkd-middlewares-1-net` → .NET 10 (net10.0), ASP.NET Core MVC com Controllers (SEM Minimal API)

## Domínio (reutilizado em toda a série)
Catálogo de produtos. Documento MongoDB, banco `lkd`, coleção `products` (MESMA base para os dois apps —
um produto criado pelo Java deve ser lido pelo .NET e vice-versa).

Formato do documento no Mongo (nomes exatos dos campos):
```
{ _id: ObjectId, name: string, sku: string, price: decimal128, stock: int32, createdAt: date (UTC) }
```
- Java: `@Document("products")`, `@Id String id`, `BigDecimal price` com `@Field(targetType = FieldType.DECIMAL128)`, `Instant createdAt`.
- .NET: `[BsonId][BsonRepresentation(BsonType.ObjectId)] string Id`, `[BsonRepresentation(BsonType.Decimal128)] decimal Price`, `DateTime CreatedAt` (UTC). Use `[BsonElement("name")]` etc. (camelCase) OU registre `CamelCaseElementNameConvention` — o importante é o Mongo ficar idêntico. `[BsonIgnoreExtraElements]` para tolerar o `_class` que o Spring Data grava (no Java, configure para NÃO gravar `_class`, via `MappingMongoConverter.setTypeMapper(new DefaultMongoTypeMapper(null))`).

JSON da API (camelCase, igual nos dois):
```
{ "id": "665f...", "name": "Teclado", "sku": "KB-001", "price": 199.90, "stock": 10, "createdAt": "2026-12-03T01:00:00Z" }
```

## Arquitetura (MVC + Repository, igual nos dois)
```
Controller -> Service -> Repository (interface) -> implementação MongoDB
           DTOs de request/response separados da entidade (mapeamento manual, simples — mapeadores são tema de outro post)
```
Java: pacotes `controller`, `service`, `repository`, `domain`, `dto`, `pipeline` (filters/interceptors/advice), `config`.
.NET: pastas `Controllers`, `Services`, `Repositories`, `Domain`, `Dtos`, `Pipeline`, `Configuration`. Repository com driver oficial `MongoDB.Driver` (pin 3.5.0), registrado como Singleton (IMongoClient) + Scoped (repository/service).
Java: use `MongoRepository` do Spring Data atrás da interface `ProductRepository` OU implemente com `MongoTemplate` — escolha `MongoRepository` (idiomático) e documente.

## Endpoints
| Método | Rota | Auth | Resposta |
|---|---|---|---|
| GET | /api/products | não | 200 lista |
| GET | /api/products/{id} | não | 200 / 404 ProblemDetails |
| POST | /api/products | X-Api-Key | 201 + Location / 400 ProblemDetails |
| PUT | /api/products/{id} | X-Api-Key | 200 / 404 |
| DELETE | /api/products/{id} | X-Api-Key | 204 / 404 |
| GET | /api/pipeline/trace | não | 200 — ver abaixo |
| GET | /api/pipeline/boom | não | lança exceção não tratada → 500 ProblemDetails |
| GET | /health | não | 200 `{"status":"UP"}` (Java: pode usar actuator em /actuator/health, mas exponha TAMBÉM /health simples via controller para paridade) |

Validação de entrada: name obrigatório, sku obrigatório, price > 0, stock >= 0 → 400 ProblemDetails com `errors`.
Java: Bean Validation (`spring-boot-starter-validation`). .NET: DataAnnotations + `[ApiController]`.
Id inválido (não ObjectId) → 404.

## Swagger / OpenAPI
Padrão da série: `orquestracao/_padrao/swagger.md` (UI em `/swagger`, JSON em `/openapi/v1.json`, esquema ApiKey). _Adicionado depois da primeira versão do post #1._

## O PIPELINE (o coração do post) — 4 peças, mesma ordem lógica
1. **Correlation Id** — lê `X-Correlation-Id`; se ausente gera UUID; devolve no header de resposta; coloca no contexto de log.
   - Java: `OncePerRequestFilter` com `@Order(Ordered.HIGHEST_PRECEDENCE)`, MDC (`MDC.put("correlationId", ...)` e limpa no finally). Pattern de log com `%X{correlationId}`.
   - .NET: middleware convencional (classe com `InvokeAsync(HttpContext)`), `logger.BeginScope`, header via `context.Response.OnStarting` ou setado antes do `next`. Habilite `IncludeScopes` no console logger.
2. **Request logging / timing** — mede tempo e loga `METHOD PATH -> STATUS em X ms`, e adiciona header `X-Elapsed-Ms` na resposta.
   - Java: segundo `OncePerRequestFilter` (ordem logo após o 1). Para conseguir header após o controller, use `ContentCachingResponseWrapper` OU defina o header no `HandlerInterceptor.postHandle`... ESCOLHA: filter com `ContentCachingResponseWrapper`, setar header e depois `copyBodyToResponse()`. Documente esse detalhe (diferença real entre as stacks!).
   - .NET: middleware com `Stopwatch` + `Response.OnStarting` para setar header. Documente o `OnStarting`.
3. **API Key em métodos de escrita** (POST/PUT/DELETE em /api/products) — header `X-Api-Key`, valor vindo da config (`app.api-key` / `App:ApiKey`, default `lkd-demo-key`). Ausente/errado → 401 ProblemDetails.
   - Java: `HandlerInterceptor` (preHandle) registrado via `WebMvcConfigurer.addInterceptors` com path pattern.
   - .NET: Action filter (`IAsyncActionFilter` / atributo `[RequireApiKey]` via `ServiceFilter` ou `TypeFilterAttribute`) aplicado nas actions de escrita. Mostra o paralelo Interceptor ↔ Filter MVC.
4. **Tratamento global de exceções → ProblemDetails (RFC 9457)**
   - Java: `@RestControllerAdvice` estendendo `ResponseEntityExceptionHandler`, `ProblemDetail`; `spring.mvc.problemdetails.enabled=true`. `ProductNotFoundException` → 404.
   - .NET: `AddProblemDetails()` + implementação de `IExceptionHandler` (`AddExceptionHandler<GlobalExceptionHandler>()`, `app.UseExceptionHandler()`), `ProductNotFoundException` → 404.
   - Ambos: incluir `correlationId` como extension no ProblemDetails, `type`, `title`, `status`, `detail`, `instance`. Não vazar stack trace.

### /api/pipeline/trace
Cada peça do pipeline registra sua passagem num objeto por-request (Java: `request.setAttribute("pipeline.trace", List<String>)`; .NET: `HttpContext.Items["pipeline.trace"]`). O endpoint retorna:
```
{ "correlationId": "...", "stack": "spring-boot-4" | "aspnetcore-10", "steps": ["CorrelationIdFilter", "RequestTimingFilter", "DispatcherServlet", "ApiKeyInterceptor(skipped: GET)", "PipelineController.trace"] }
```
(.NET: ["CorrelationIdMiddleware","RequestTimingMiddleware","Routing","ApiKeyFilter(skipped)","PipelineController.Trace"] — use nomes reais das classes.)
Isso deixa VISÍVEL a ordem de execução de cada stack. Bônus: header de resposta não precisa.

## Ordem de registro (.NET Program.cs) — deixar comentado e didático
```
app.UseExceptionHandler();
app.UseMiddleware<CorrelationIdMiddleware>();
app.UseMiddleware<RequestTimingMiddleware>();
app.UseRouting();
app.MapControllers();
```
(Discuta no README por que a ordem importa; ExceptionHandler primeiro para pegar tudo.)
Java: explique ordem de Filters (`@Order`) → DispatcherServlet → Interceptors → Controller → `@RestControllerAdvice`.

## Configuração
- Mongo: env `MONGODB_URI` (default `mongodb://localhost:27017/lkd`). Java: `spring.mongodb.uri=${MONGODB_URI:...}` — ATENÇÃO Spring Boot 4 renomeou propriedades de `spring.data.mongodb.*` para `spring.mongodb.*` (uri/host/database). Use `spring.mongodb.uri` e também defina `spring.data.mongodb.auto-index-creation=false` se necessário. .NET: `ConnectionStrings:MongoDb` sobrescrito por env `ConnectionStrings__MongoDb`; database name `lkd` em `Mongo:Database`.
- Porta interna 8080 nos dois containers. Externas: Java 8081, .NET 8082.

## Docker
- Java: multi-stage `maven:3.9-eclipse-temurin-25` → `eclipse-temurin:25-jre`; `mvn -B -DskipTests package`; usuário não-root.
- .NET: multi-stage `mcr.microsoft.com/dotnet/sdk:10.0` → `mcr.microsoft.com/dotnet/aspnet:10.0`; `dotnet publish -c Release -o /app`; `USER app` (imagem já tem). `ASPNETCORE_HTTP_PORTS=8080`.
- `docker-compose.yml` em cada repo: serviço `mongo` (`mongo:8`, healthcheck `mongosh --quiet --eval "db.adminCommand('ping')"`, volume nomeado), app com `depends_on: condition: service_healthy`, e serviço `k6` (`grafana/k6`) no `profiles: ["perf"]` montando `./perf`.
- `.dockerignore` adequado.

## Testes
- Java: JUnit 5 + MockMvc testando: correlation id gerado/propagado, 401 sem api key no POST, ProblemDetails no 404/500, ordem do trace. Mock do service/repository (`@MockitoBean` — no Boot 4 `@MockBean` foi removido). Sem Mongo real nos testes (use `@WebMvcTest` — atenção: no Boot 4 o pacote é `org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest` e requer dependência `spring-boot-starter-webmvc-test`; confirme seu conhecimento e, na dúvida, prefira `@SpringBootTest` + `@AutoConfigureMockMvc` com exclusão do autoconfig de Mongo e repository mockado. Documente a escolha).
- .NET: projeto `tests/Lkd.Middlewares.Tests` com xUnit + `Microsoft.AspNetCore.Mvc.Testing` (`WebApplicationFactory<Program>`), substituindo o repository por fake in-memory. `public partial class Program {}` no fim do Program.cs.
- O build do Docker NÃO roda testes (para não depender de nada); README explica `mvn test` / `dotnet test`.

## Performance (k6)
`perf/load.js` IDÊNTICO nos dois (só muda BASE_URL via env): setup cria 50 produtos (com api key), depois cenário `constant-vus` 50 VUs por 30s fazendo GET /api/products/{id} aleatório + GET /api/pipeline/trace. thresholds p95. `summaryTrendStats` com avg, p(50), p(95), p(99). Exporta `handleSummary` gerando `perf/results/summary-<stack>.json` + stdout.
README explica como rodar: `docker compose --profile perf run --rm k6`.
Deixe claro: o objetivo é medir o CUSTO DO PIPELINE, não fazer benchmark definitivo; rodar com e sem warmup, mesma máquina, limites de CPU/mem iguais no compose (`cpus: "2"`, `mem_limit: 1g` no app).

## README (CAPRICHADO — o Leão pediu explicitamente). Em PORTUGUÊS (pt-BR). Seções:
1. Título + badges (Java 25 / Spring Boot 4.1 ou .NET 10) + 1 parágrafo: parte da série, link pro repo irmão `https://github.com/LeaoSomogyi/lkd-middlewares-1-net|java` e pro central `https://github.com/LeaoSomogyi/lkd-java-vs-net-posts`.
2. O que este repo demonstra (bullets).
3. Arquitetura — diagrama Mermaid (camadas) + diagrama Mermaid `sequenceDiagram` do pipeline de uma requisição POST.
4. Como rodar (pré-requisitos: só Docker) — `docker compose up --build`, curls de exemplo de TODOS os endpoints (incluindo sem api key → 401, boom → 500, trace).
5. Tour pelo código — tabela "peça do pipeline → arquivo → o que faz" com links relativos.
6. Ordem de execução e pegadinhas (ex.: header depois do commit da resposta; Filter vs Interceptor vs Advice / Middleware vs Filter vs ExceptionHandler).
7. Lado a lado com a outra stack — tabela de equivalências Java ↔ .NET.
8. Testes — como rodar.
9. Performance — como rodar o k6 e como interpretar; seção "Resultados" com placeholder `_(preenchido após a validação local)_`.
10. Estrutura de pastas (tree).
11. Licença MIT (crie arquivo LICENSE, copyright 2026 Leão Somogyi).
Também `.gitignore` adequado.

## Qualidade
Você NÃO consegue compilar (sem acesso a Maven Central/NuGet/Docker neste ambiente). Então:
- Escreva código conservador, APIs que você tem certeza que existem nas versões alvo; evite features exóticas.
- Revise cada arquivo duas vezes: imports, namespaces, nomes de pacotes, assinaturas.
- Ao final, faça uma auto-revisão listando qualquer ponto de incerteza (ex.: nome de propriedade/pacote no Boot 4) num arquivo `NOTES-validacao.md` NA RAIZ DO SEU WORKSPACE (fora do repo, ex. `/home/claude/lkd/NOTES-<stack>.md`), para o Leão checar no primeiro build.
- Nada de `git init` — eu (orquestrador) cuido do git.
