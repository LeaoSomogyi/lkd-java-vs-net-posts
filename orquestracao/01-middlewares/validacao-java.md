# NOTES-java: pontos para validar no primeiro build (lkd-middlewares-1-java)

O código foi escrito SEM acesso ao Maven Central (sem compilar e sem rodar testes). Fiz uma checagem de
sintaxe com `javac` (JDK 21 local, sem classpath): os únicos erros foram símbolos de dependências ausentes.
Abaixo, o que conferir, do mais para o menos provável de quebrar.

## Para rodar primeiro
```bash
docker run --rm -v "$PWD":/workspace -w /workspace maven:3.9-eclipse-temurin-25 mvn -B test
docker compose up --build
```

## Incertezas (Boot 4 / Spring 7 / Jackson 3)

1. **Serialização do `ProblemDetail` com Jackson 3.** As extensões (`correlationId`, `errors`) dependem do
   mixin do Spring (`@JsonAnyGetter` em `properties`) para aparecerem na raiz do JSON. Se aparecerem
   aninhadas em `"properties": {...}`, os testes `$.correlationId` quebram. Os testes cobrem esse caso.
2. **`Instant` em ISO-8601.** Parti do princípio de que, no Jackson 3, `WRITE_DATES_AS_TIMESTAMPS` é `false`
   por padrão (no 3.x a feature foi para `DateTimeFeature`). Não configurei nada para não arriscar uma chave
   de propriedade inválida. O teste `getReturnsTheExpectedJsonShape` verifica `"2026-12-03T01:00:00Z"`. Se
   vier número, adicione `spring.jackson.datatype.datetime.write-dates-as-timestamps: false` (a chave
   `spring.jackson.datatype.datetime.*` existe na doc do Boot 4.0).
3. **`@WebMvcTest` e `@Configuration`.** `WebConfig` é `@Configuration implements WebMvcConfigurer`. Por
   segurança, os testes também fazem `@Import(WebConfig.class)`. Se ele já entrar pelo scan, o import é
   redundante, mas não quebra. `MongoConfig` usa `ObjectProvider<MappingMongoConverter>` e não falha se for
   carregado num slice sem Mongo.
4. **Pacote do `@WebMvcTest`**: `org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest`, confirmado
   na doc do Boot 4.0 (appendix "test slices"). Vem do `spring-boot-starter-webmvc-test`.
5. **`spring.mongodb.uri`**: confirmado na doc do Boot 4.0 (default `mongodb://localhost/test`).
   `spring.mvc.problemdetails.enabled` também confirmado. `spring.data.mongodb.auto-index-creation` não
   confirmei no Boot 4, mas propriedade desconhecida não derruba o app (e o default já é false).
6. **Assinaturas do `ResponseEntityExceptionHandler`** (`handleExceptionInternal`,
   `handleMethodArgumentNotValid`): confirmadas no javadoc do Spring Framework 7.1. Sobrescrevi sem
   `@Nullable` (o Java aceita, só não carrega a anotação JSpecify).
7. **`MappingMongoConverter.setTypeMapper(new DefaultMongoTypeMapper(null))`**: API clássica, deve existir
   no Spring Data MongoDB 5.x. Conferir no Mongo se o `_class` realmente não aparece.
8. **`BigDecimal` em `decimal128`**: `@Field(targetType = FieldType.DECIMAL128)`. Conferir no `mongosh`
   que `price` sai como `NumberDecimal("199.90")`.
9. **Mockito + JDK 25**: deixei `-XX:+EnableDynamicAgentLoading` no surefire (evita o warning da JEP 451).
   Se o Mockito/ByteBuddy gerenciado pelo Boot 4.1.2 não suportar Java 25, os testes falham na criação do mock.
10. **Dockerfile**: `RUN --mount=type=cache` exige BuildKit (padrão no Docker atual). `groupadd`/`useradd`
    existem na `eclipse-temurin:25-jre` (base Ubuntu). O jar sai como `target/app.jar` (`<finalName>app</finalName>`).
11. **k6**: `handleSummary` usa `textSummary` do jslib (`https://jslib.k6.io/k6-summary/0.1.0/index.js`),
    então o container do k6 precisa de internet. O nome do arquivo usa `STACK` (env do compose) com
    fallback para `data.setup_data.stack`. Não tenho certeza de que `setup_data` vem no objeto do summary,
    por isso o env é o caminho principal. O compose roda o k6 como `root` para conseguir gravar em
    `./perf/results` (bind mount).

## Pontos de PARIDADE para o orquestrador conferir com o repo .NET

- **`load.js`**: precisa ser byte a byte igual nos dois repos. Este usa `BASE_URL`, `API_KEY`, `STACK`,
  `RESULTS_DIR`, tags `endpoint: get-product | trace | setup` e espera `/health` no setup.
- **`type` dos ProblemDetails**: usei as mesmas URIs que o ASP.NET Core gera por padrão
  (`https://tools.ietf.org/html/rfc9110#section-15.5.1` para 400, `15.5.2` para 401, `15.5.5` para 404,
  `15.6.1` para 500).
- **Títulos/detalhes**: 404 `"Product not found"` / `"Product '<id>' was not found."`. 401
  `"Unauthorized"` / `"Missing X-Api-Key header."` ou `"Invalid X-Api-Key header."`. 500
  `"Internal Server Error"` / `"An unexpected error occurred. Use the correlationId to find the details in the logs."`.
  400 `"One or more validation errors occurred."` / `"See the 'errors' field for details."`.
- **`errors`**: chaves em camelCase (`name`, `sku`, `price`, `stock`), valores = lista de mensagens em
  inglês: `"name is required"`, `"sku is required"`, `"price is required"`,
  `"price must be greater than 0"`, `"stock is required"`, `"stock must be greater than or equal to 0"`.
  No .NET o default seria `"Name"` / `"The Name field is required."`, então é preciso alinhar lá.
- **`X-Elapsed-Ms`**: string com 2 casas decimais e ponto (`Locale.ROOT`), ex. `12.48`.
- **Correlation id**: valores fora de `^[A-Za-z0-9._-]{1,64}$` são descartados e um UUID novo é gerado
  (anti log injection). Alinhar no .NET ou remover daqui.
- **Labels do trace**: `ApiKeyInterceptor(skipped: GET)`, `ApiKeyInterceptor(ok)`,
  `ApiKeyInterceptor(rejected)`. O passo `"DispatcherServlet"` é anotado por um interceptor de
  instrumentação (`DispatcherServletTraceInterceptor`, order 0), registrado antes do `ApiKeyInterceptor`.
  Ambos usam `/api/**`, porque com `/api/products/**` o ApiKeyInterceptor não apareceria no trace do
  `/api/pipeline/trace`.
- **Diferença de comportamento real, boa para o post**: POST **sem chave e com corpo inválido** devolve
  **401** no Java (o interceptor roda antes do binding/@Valid). No .NET, com `[ApiController]`, o
  `ModelStateInvalidFilter` (order -2000) roda antes de um action filter de ordem padrão e devolve **400**.
  Decidir se vale manter a diferença (eu manteria e explicaria no post) ou alinhar (no .NET, um
  `IAsyncAuthorizationFilter` ou um action filter com `Order` < -2000).
- **`createdAt`**: truncado para milissegundos na criação. JSON em ISO-8601 UTC (`...Z`).
- **ID inválido** (não ObjectId) dá 404 em GET/PUT/DELETE.
- **PATCH** também exige API key no Java (não há endpoint PATCH: o Spring responde 405 já no HandlerMapping, antes dos interceptors).
