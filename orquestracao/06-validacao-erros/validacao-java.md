# validacao-java: pontos para validar no primeiro build (lkd-validacao-erros-6-java)

Escrito SEM Maven Central e SEM Docker Hub: nenhum teste rodou e nenhum container subiu.

**O que foi checado aqui**
- **Compilação com checagem de tipos contra o código-fonte real** (novidade em relação aos posts 4 e 5): `javac -proc:none -sourcepath` apontando para
  os clones nas tags exatas (Spring Framework 7.1.1, Boot 4.2.1, Spring Data MongoDB 5.2.1/Commons 4.2.1, driver 5.13.0, swagger-core 3.0.0) e, em
  versões próximas, Jakarta Validation/Servlet, JUnit, AssertJ, Mockito, Hamcrest e JsonPath. **Zero erros em `src/main` e `src/test`.** Conferido
  que a técnica pega erro: dois nomes de método trocados de propósito foram acusados. Vale repetir nos próximos posts.
- Lógica do `BigDecimalDigitsValidator` e a regex do SKU executadas num `main` avulso.
- XML, YAML, `bash -n` (inclusive cada `run:` do CI), links e âncoras do README. `smoke.sh` e `load.js` iguais à spec, byte a byte.

**O que não deu para validar:** resolução das dependências no Maven, os testes, a imagem, o Mongo real (índice, 11000, escala do decimal) e o k6.

## Erros da spec achados no código-fonte

1. **`@Digits` NÃO ignora zeros à direita em `BigDecimal`.** O `DigitsValidatorForNumber` (Hibernate Validator 9.1.6) só chama `stripTrailingZeros()`
   quando o número **não** é `BigDecimal`. Com o `@Digits` puro, o caso 6 (`199.900` nos testes, `10.500` no smoke) daria 400. Correção:
   `BigDecimalDigitsValidator implements ConstraintValidator<Digits, BigDecimal>`, registrado em `META-INF/services`.
2. **O Spring 7.1 não preenche mais o `instance`** (pegadinha Java 4). Até o 7.0 os *processors* de resposta preenchiam; no 7.1.0 e no 7.1.1 ninguém
   chama `setInstance` (o Javadoc de `ErrorResponseException` ficou desatualizado). O `createResponseEntity` põe em todos, com `getRequestURI()`.
3. **O `type` padrão não é mais `about:blank`**: desde o 7.0 nasce `null` e é omitido do JSON. Mesmo sentido pela RFC, texto diferente.
4. **`|[A-Z0-9-]{3,20}` no OpenAPI**: sai literal. Lá a regex não é ancorada, então a alternativa vazia casa com qualquer texto: o `pattern` do Java não
   valida nada num cliente gerado (o do .NET, `^[A-Z0-9-]{3,20}$`, valida). Resolvido antes do 1º push com uma regex de
   mesmo comportamento no servidor e documento correto: `^$|^[A-Z0-9-]{3,20}$` (DTO, `OpenApiTest` e README).

## Incertezas (da mais para a menos provável de quebrar)

1. **ServiceLoader do Hibernate Validator** (item 1 acima). Lido: `ServiceLoaderBasedConstraintMappingContributor` soma aos validadores existentes e a
   resolução escolhe o tipo mais específico. Sinal de falha: `BigDecimalDigitsValidatorTest.accepts[199.900]` e o caso 6. Plano B: bean
   `ValidationConfigurationCustomizer` do Boot com `HibernateValidatorConfiguration.createConstraintMapping().constraintDefinition(Digits.class).validatedBy(...)`.
2. **`AbstractApplicationTest` com `@MockitoBean SkuIndexInitializer`**: o `@SpringBootTest` executa os `ApplicationRunner`, e o mock evita a conexão. Se o
   contexto demorar 30 s e cair por *server selection timeout*, o mock não entrou. Plano B: `@TestBean`, ou `@ConditionalOnProperty` no initializer.
3. **`OpenApiTest`**: `price.exclusiveMinimum == 0` (OpenAPI 3.1, padrão do springdoc 3.3.0) e `application/problem+json` nos erros. Plano B: conferir o JSON
   que o passo "Resposta real de cada erro" do CI imprime e ajustar o assert.
4. **`SpringDefaultProblemDetailTest`** (MockMvc *standalone*): depende de o MockMvc detectar Jackson e Bean Validation sozinho. Plano B: `setValidator(...)`,
   ou remover o teste e o link na pegadinha 1 do README.
5. **`AppPropertiesTest` com a propriedade ausente**: assume validação do record mesmo sem nenhum valor. Plano B: manter só o caso `app.api-key=`.
6. **Índice com SKUs repetidos**: o driver troca o erro 11000 por `com.mongodb.DuplicateKeyException`, e o Spring Data a traduz. O teste usa
   `MongoCommandException` (o outro caminho do tradutor, mesmo resultado). Só um volume com duplicatas prova o WARN: conferir no compose central.
7. **429 do Maven Central** no `docker build`: re-run do job.

## Divergências conscientes da spec (lado Java)

- **`BigDecimalDigitsValidator`** (peça nova): sem ele o contrato não fecha.
- **`InvalidApiKeyException` também estende `ErrorResponseException`**: o 401 usa a mesma peça do 404 e do 409. Sobra UM `@ExceptionHandler` no projeto
  (`Exception.class`), e um teste trava isso.
- **O 500 passa pelo `handleExceptionInternal`**: assim o `createResponseEntity` é de fato o gancho único.
- **Exceções de domínio no pacote `domain`** (não `service`): o repository lança a `DuplicateSkuException`.
- **Fake em memória guarda cópias**: sem isso, um PUT recusado com 409 pareceria gravado.
- **`GET /api/errors/boom` e o 415** documentados no OpenAPI, além do que a spec pede.
- **CI**: `docker-smoke` com `if: !cancelled()` (como no post 5) e um passo extra que imprime a resposta real dos erros e o schema `ProductRequest`.
- **Sem `.run/`**: nenhum arquivo é gerado pelo Maven; a classe `*Application` roda direto na IDE.
- **O índice nasce depois de o servidor aceitar requisições** (`ApplicationRunner`, como manda a spec). Se o `IHostedService` do .NET cria antes, a janela
  difere; não afeta smoke nem k6.

## Pontos de PARIDADE para conferir com o .NET

**Textos**
- Mensagens da peça 1, iguais à spec. `Invalid JSON` / `The request body is not valid JSON for this endpoint.`
- 401 `Unauthorized`: `Missing X-Api-Key header.` (ausente ou em branco) / `Invalid X-Api-Key header.`
- 404 e 409 iguais à spec; a extensão `sku` fica na raiz do JSON. 500: `Internal Server Error` / `An unexpected error occurred.`
- `detail` livre no Java: 405 `Method 'PATCH' is not supported.`; 415 `Content-Type 'text/plain' is not supported.`; 404 de rota
  `No static resource api/nada.`; `limit=abc` com title `Bad Request` e `Failed to convert 'limit' with value: 'abc'`, sem `errors`.

**Headers**
- 405: `Allow` com GET, PUT e DELETE (a ordem não é garantida). 415: o Java devolve também um header `Accept` com os tipos aceitos.
- `X-Correlation-Id` em toda resposta, igual ao `correlationId` do corpo. Nenhum lado manda `WWW-Authenticate` no 401.

**Borda**
| Entrada | Java |
|---|---|
| Corpo literal `null` | 400 `Invalid JSON` |
| `PATCH` sem chave | 405 (o interceptor não roda) |
| `POST` sem chave com `text/plain` | 401 (antes do 415) |
| PUT com id inexistente e SKU de outro produto | 404 (antes do 409) |
| PUT com id inexistente e corpo inválido | 400 (antes do 404) |
| `?limit=` (vazio) | vale o padrão 20 → 200 |
| `price: 199.900` | 201, gravado e devolvido como `199.900` |
| `price` enorme (ex.: `1e30`) | 400 de validação (dígitos). O `decimal` do .NET deve estourar e dar `Invalid JSON` |
| `stock: 1.5` / `name: 123` | aceitos (coerção do Jackson: `1` / `"123"`). STJ: `Invalid JSON` |
| `price: "10.50"` (texto numérico) | aceito nos dois (STJ no modo Web) |
| `price: ""` | vira `null` → `price is required`. STJ: `Invalid JSON` |
| `sku: "KB-001\n"` | 400. No FluentValidation o `$` aceita `\n` no fim e o valor passaria: usar `\z` na regex do FV |
| `name` só com NBSP (U+00A0) | aceito (`isBlank` não conta NBSP como espaço). O .NET recusa |

**OpenAPI**: 400/401/404/409 em `application/problem+json`. O schema Java é o `ProblemDetail`, sem `errors` (o `ValidationProblemDetails` do .NET documenta o
campo). `maxLength`, `pattern`, `exclusiveMinimum` e `minimum`/`maximum` saem das anotações; `@Digits` não vai para o documento.

## O que quebrou no CI (preenchido pelo orquestrador)

**Nada.** Verde no 1º ciclo, com 65 testes e o smoke completo.

- **`feat/validacao-erros`**: https://github.com/LeaoSomogyi/lkd-validacao-erros-6-java/actions/runs/50796219166
- **`main`**: https://github.com/LeaoSomogyi/lkd-validacao-erros-6-java/actions/runs/50796621205

Confirmado pelo CI (incertezas que NÃO quebraram):
- O `BigDecimalDigitsValidator` é achado pelo ServiceLoader do Hibernate Validator (14 testes) e o caso 6 passou no Mongo real.
- `@MockitoBean SkuIndexInitializer` evitou a conexão com o Mongo nos testes.
- `springdoc` 3.3.0: `maxLength: 100`, `exclusiveMinimum: 0` e o `pattern` do `sku` no schema `ProductRequest`.
- Índice `sku_unique` criado; G1 confirmado no log (heap máximo de 768 MiB, 2 CPUs).

Mudança do orquestrador antes do 1º push: a regex do `sku` passou de `|[A-Z0-9-]{3,20}` para `^$|^[A-Z0-9-]{3,20}$` (item 4 dos erros da spec,
acima). Mesmo comportamento no servidor, documento OpenAPI correto.

**Não validado no CI:** o WARN de SKUs repetidos (volume antigo do compose central), a interoperabilidade Java ↔ .NET no mesmo Mongo e o k6.
