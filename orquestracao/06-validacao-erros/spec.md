# Spec compartilhada — Post #6: Validação e tratamento de erros (Bean Validation x DataAnnotations e FluentValidation)

Série: "ASP.NET Core vs Spring Boot" (LinkedIn) do Leão Somogyi (GitHub: LeaoSomogyi).
Objetivo: NÃO dizer qual é melhor, e sim mostrar os pontos fortes de cada stack. Os dois repos implementam
EXATAMENTE o mesmo contrato HTTP e o mesmo comportamento observável. Onde a stack se comporta diferente
**de propósito** (é o conteúdo do post), a spec diz isso explicitamente.

Repos:
- `lkd-validacao-erros-6-java` → Java 25, **Spring Boot 4.2.x** (Spring MVC, NÃO WebFlux), Maven, **Bean Validation** (Hibernate Validator do BOM do Boot)
- `lkd-validacao-erros-6-net` → .NET 10, ASP.NET Core MVC com Controllers (SEM Minimal API), **DataAnnotations** (padrão) **e FluentValidation** (`App:Validation:Engine=FluentValidation`)

Escrita em 20/12/2026, no chat, antes da produção de segunda (21/12, 8h38). Publicação prevista: **terça, 22/12/2026**.
A rotina reaproveita este arquivo: só confere versões e complementa o que faltar, preservando o que está aqui.

> **Input do Leão (20/12/2026):** no .NET, mostrar **os dois**: DataAnnotations **e** FluentValidation. Ele aprovou o
> resumo do post (Bean Validation x DataAnnotations/FluentValidation; `@ControllerAdvice` x exception handler;
> ProblemDetails RFC 9457 com a lista de campos; SKU duplicado → 409 e produto inexistente → 404 sem try/catch no
> controller; o 400 pronto do `[ApiController]` x o formato montado à mão no Spring).

Base de código: partir dos repos do **post #4** (`../lkd-mapeamento-4-<stack>`, módulo único, já com as lições dos posts
1 a 4) e REMOVER tudo que é de mapeamento (mappers, shapes, cards, PATCH, showcase, diagnostics). Do **post #5** trazer
só o G1 fixo no container Java (com o log de coletores no startup) e as versões. Nada de multi-módulo, SBOM ou lock file.

## Versões (pin; a rotina confere na web no dia e atualiza se houver patch novo)

| Item | Versão | Observação |
|---|---|---|
| Spring Boot (parent) | **4.2.1** | patch de 17/12/2026 (Spring Framework 7.1.1); a 4.2.0 foi validada no post 5 |
| spring-boot-starter-validation | gerenciado pelo Boot | Hibernate Validator 9.x (Jakarta Validation 3.1) |
| springdoc-openapi-starter-webmvc-ui | **3.3.0** | de 12/12/2026; corrige o limite exclusivo do `@DecimalMin` no schema (#3457), que este post usa. Plano B: 3.2.1 |
| .NET SDK / runtime | 10.0.x (runtime **10.0.16**) | validado no post 5 |
| Microsoft.AspNetCore.OpenApi / Mvc.Testing | **10.0.16** | |
| MongoDB.Driver | **3.14.2** | plano B: 3.14.1 (validado no post 5) |
| Swashbuckle.AspNetCore.SwaggerUI | **11.0.1** | só a UI |
| **FluentValidation** | **12.2.0** | núcleo, mantido; alvo net8.0+ |
| **FluentValidation.DependencyInjectionExtensions** | **12.2.0** | `AddValidatorsFromAssemblyContaining<T>()` |
| ~~FluentValidation.AspNetCore~~ | **NÃO usar** (11.3.1, depreciado) | a validação automática no pipeline do MVC não é mais recomendada pelos mantenedores (pipeline síncrono, difícil de manter, esconde onde o validador roda). Ver "peça 2". README cita |
| xunit / runner / Test.Sdk | 2.9.3 / 3.1.4 / 17.14.1 | iguais aos posts anteriores |
| GitHub Actions | `checkout@v5`, `setup-java@v5`, `setup-dotnet@v5` | |

## O tema em uma frase
As duas stacks validam a entrada com **anotações** (Bean Validation x DataAnnotations) e devolvem erros no mesmo
padrão (**ProblemDetails, RFC 9457**), mas cada uma deixa um pedaço diferente para você escrever: o **.NET** entrega
o 400 com a lista de campos pronto e pede código para mapear as **suas** exceções; o **Spring** deixa a **exceção
carregar o próprio erro** e pede código para montar a lista de campos. O **FluentValidation** mostra a terceira via:
regras em código, fora do DTO, que você liga no pipeline à mão.

As peças (cada uma visível num endpoint, num teste ou no CI):
1. **Validação declarativa** do corpo e de parâmetros: Bean Validation x DataAnnotations, mesmas regras, mesmas mensagens.
2. **Validação fluente** no .NET (FluentValidation), com o MESMO contrato byte a byte, ligada por configuração.
3. **O formato do 400** (`errors` por campo): pronto no .NET, à mão no Spring.
4. **Exceção que já sabe o próprio erro** (404, 409): pronta no Spring (`ErrorResponseException`), à mão no .NET (`IExceptionHandler`).
5. **Regra de negócio sem try/catch no controller:** SKU duplicado (índice único no Mongo) → **409**; produto inexistente → **404**.
6. **Erros do próprio framework** também em ProblemDetails: JSON inválido (400), 401, 404 de rota, 405, 415 e 500.
7. **Quem responde primeiro, 401 ou 400?** Neste post as duas stacks passam a dar **401** (ver "Diferença da série alinhada").

### Item obrigatório da série: "o que um lado tem pronto e o outro precisa codar à mão" (nos DOIS sentidos)

| Recurso | Tem pronto | No outro lado, à mão | Onde fica observável |
|---|---|---|---|
| **400 com a lista de campos inválidos** (`errors: {campo: [mensagens]}`) | **.NET**: `[ApiController]` + `ModelStateInvalidFilter` devolvem `ValidationProblemDetails` sozinhos. Neste repo a `InvalidModelStateResponseFactory` é customizada só para separar o "JSON inválido", pôr o `detail` da série e ordenar as chaves | **Spring**: com ProblemDetails ligado, `MethodArgumentNotValidException` vira 400 com `detail: "Invalid request content."` e **sem** os campos. O `ApiExceptionHandler` sobrescreve `handleMethodArgumentNotValid` (corpo) e `handleHandlerMethodValidationException` (parâmetros, ex.: `limit`) e monta o `errors` a partir dos `FieldError`/`ParameterValidationResult` | smoke + testes: os mesmos casos de validação dão o MESMO `errors` nos dois |
| **Exceção que carrega o próprio ProblemDetails** (status, title, detail, extensões) | **Spring**: `ProductNotFoundException` e `DuplicateSkuException` estendem `ErrorResponseException`; o `ResponseEntityExceptionHandler` renderiza sem nenhum `@ExceptionHandler` para elas. Bônus: title/detail podem vir do `MessageSource` (`problemDetail.title.<classe>`), citar | **.NET**: `GlobalExceptionHandler : IExceptionHandler` com um `switch` por tipo de exceção, escrito à mão. O mais perto de "pronto" é o `ExceptionHandlerOptions.StatusCodeSelector` (.NET 9+), que só escolhe o **status**: title, detail e extensões continuam à mão. README mostra os dois | 404 e 409 iguais nos dois (smoke) + teste que prova que o Java NÃO tem handler para essas exceções (ver Testes) |
| **Validação automática do FluentValidation no MVC** | (DataAnnotations e Bean Validation entram no pipeline sozinhas) | **.NET**: `FluentValidationActionFilter` (~30 linhas): acha o `IValidator<T>` de cada argumento, valida **assíncrono**, joga os erros no `ModelState` e devolve o MESMO 400 da `InvalidModelStateResponseFactory`. É exatamente o que o pacote depreciado fazia | `.NET`: o smoke roda duas vezes no CI (um por motor) e os testes de validação são `[Theory]` sobre os dois motores |

README: **"O que o .NET não tem pronto (e tudo bem)"** no repo -net (exceção com ProblemDetails próprio; a ligação do
FluentValidation) e **"O que o Spring não tem pronto (e tudo bem)"** no repo -java (o `errors` por campo), cada um
citando a seção do irmão em uma linha. O artigo destaca a tabela.

### Diferença da série ALINHADA neste post: 401 antes de 400
Do post 1 ao 5, `POST` sem chave + corpo inválido dava **401 no Java e 400 no .NET** (diferença mantida de propósito).
Como este post é sobre erros, ela vira conteúdo e é **alinhada para 401 nos dois**:
- **Java (já era assim):** o `ApiKeyInterceptor.preHandle` roda antes da leitura do corpo e da validação.
- **.NET (muda):** a checagem da chave sai do action filter e vira **authorization filter** (`[RequireApiKey]` implementando
  `IAsyncAuthorizationFilter`, ou `TypeFilterAttribute` para ele). Filtros de autorização rodam ANTES do model binding;
  o `ModelStateInvalidFilter` do `[ApiController]` é um action filter (ordem -2000) e roda depois.
- README (as duas): seção curta **"Quem responde primeiro?"** com a ordem real: Java `Filter` → `DispatcherServlet` →
  `HandlerMapping` (405) → `HandlerInterceptor` (401) → leitura do corpo (400 JSON inválido / 415) → `@Valid` (400) → controller →
  `@ExceptionHandler`/`ErrorResponseException` (404/409/500). .NET: middlewares (`UseExceptionHandler`, `UseStatusCodePages`) →
  roteamento (404/405) → authorization filters (401) → model binding (400 JSON inválido / 415) → validação (400) → action → `IExceptionHandler`.

## Domínio (reutilizado em toda a série)
Catálogo de produtos. Banco `lkd`, coleção `products`, documento IDÊNTICO ao dos posts anteriores:
`{ _id: ObjectId, name: string, sku: string, price: decimal128, stock: int32, createdAt: date (UTC, ms) }`, sem `_class`.
JSON: `{"id","name","sku","price":199.90,"stock","createdAt":"...Z"}` (escala do decimal preservada).
Correlation id, `/health`, Swagger: iguais ao post #4. Sem PATCH (o `PATCH` vira o exemplo de 405).

**Novo neste post: índice único em `sku`.** Nome **`sku_unique`**, `{ sku: 1 }`, `unique: true`, sem outras opções.
Criado no startup pelos DOIS apps, com a MESMA definição (os dois apontam para o mesmo banco no compose central: nome ou
opções diferentes dão `IndexOptionsConflict`/`IndexKeySpecsConflict` e um dos apps cai).
- Java: `ApplicationRunner` com `mongoTemplate.indexOps(Product.class).createIndex(new Index().on("sku", Sort.Direction.ASC).unique().named("sku_unique"))`.
  NÃO usar `@Indexed` nem `spring.data.mongodb.auto-index-creation` (isso é tema do post #7; citar).
- .NET: `IHostedService` (ou bloco antes do `app.Run()`) com `Indexes.CreateOneAsync(new CreateIndexModel<Product>(Builders<Product>.IndexKeys.Ascending(p => p.Sku), new CreateIndexOptions { Name = "sku_unique", Unique = true }))`.
- **Se a criação falhar por SKUs repetidos** (código 11000, `E11000` na mensagem; acontece no volume do compose CENTRAL, onde os
  smokes dos posts 1 a 5 gravaram `KB-KEEP` várias vezes): logar **WARN** em pt-BR dizendo que o 409 não vai funcionar e que
  `docker compose down -v` resolve, e **continuar subindo**. Qualquer outro erro derruba o startup. Teste unitário do
  classificador "é duplicidade?" nos dois.

## Arquitetura
```
ProductController ─> ProductService ─> ProductRepository ─> MongoDB (índice único sku_unique)
        │                                    └─ traduz "chave duplicada" do driver em DuplicateSkuException
        └─ erros: ApiExceptionHandler (Java, @RestControllerAdvice extends ResponseEntityExceptionHandler)
                  GlobalExceptionHandler + InvalidModelStateResponseFactory + UseStatusCodePages (.NET)
ValidationController (GET /api/validation) · ErrorsController (GET /api/errors/boom)
```
- **Nenhum try/catch em controller.** A única tradução de exceção fica no **repository** (infraestrutura → domínio):
  - Java: o Spring Data já traduz o `MongoWriteException` do driver em `org.springframework.dao.DuplicateKeyException`
    (pronto, via `PersistenceExceptionTranslator`); o repository captura essa e lança `DuplicateSkuException(sku)`.
  - .NET: o repository captura `MongoWriteException` com `ex.WriteError.Category == ServerErrorCategory.DuplicateKey` e lança
    `DuplicateSkuException(sku)`. A checagem da categoria é à mão (README cita como "pequeno pronto do Spring Data").
  - **Por que não checar antes (`existsBySku`)?** Corrida: duas requisições passam na checagem e uma grava duplicado.
    O índice é a fonte da verdade; a exceção traduzida é o caminho. README explica em 3 linhas (e diz que um
    `MustAsync` do FluentValidation consultando o banco tem o mesmo problema).

## Endpoints

| Método | Rota | Auth | Resposta |
|---|---|---|---|
| GET | /health | não | 200 `{"status":"UP","stack":"spring-boot-4"}` / `"aspnetcore-10"` |
| GET | /api/validation | não | 200 `{"engine":"bean-validation"}` (Java) / `"data-annotations"` ou `"fluent-validation"` (.NET) |
| GET | /api/products?limit=N | não | 200 lista (ordem `_id` asc, até `limit`) / 400 (limit fora de [1, 100]) |
| GET | /api/products/{id} | não | 200 / 404 |
| POST | /api/products | X-Api-Key | 201 + Location / 400 / 401 / 409 / 415 |
| PUT | /api/products/{id} | X-Api-Key | 200 / 400 / 401 / 404 / 409 |
| DELETE | /api/products/{id} | X-Api-Key | 204 / 401 / 404 |
| GET | /api/errors/boom | não | 500 genérico (exceção não tratada de propósito) |

`limit`: opcional, padrão **20**; fora de [1, 100] → **400 de validação** (`errors.limit`), NÃO ajusta (diferente dos posts
anteriores, que ajustavam: aqui o objetivo é mostrar a validação de parâmetro). Não numérico (`limit=abc`) → 400 com
`correlationId`, corpo livre (Java: `MethodArgumentTypeMismatchException`; .NET: erro de binding no `ModelState`). README cita.

### Peça 1 — Regras de validação (IGUAIS nas três implementações)
Request de POST e PUT: `ProductRequest { name, sku, price, stock }` (todos anuláveis no DTO, senão "obrigatório" não funciona
para número no .NET e no Java com primitivo).

| Campo | Regra | Mensagem EXATA | Avaliada quando |
|---|---|---|---|
| name | obrigatório (`null`, `""` ou só espaços) | `name is required` | sempre |
| name | até 100 caracteres | `name must have at most 100 characters` | name não nulo |
| sku | obrigatório (`null`, `""` ou só espaços) | `sku is required` | sempre |
| sku | formato `[A-Z0-9-]{3,20}` | `sku must be 3 to 20 characters: A-Z, 0-9 or '-'` | sku não nulo e não vazio (`""` dá só a primeira; `"   "` dá as duas) |
| price | obrigatório | `price is required` | sempre |
| price | maior que 0 | `price must be greater than 0` | price não nulo |
| price | até 6 dígitos inteiros e 2 decimais (zeros à direita ignorados: `199.900` passa) | `price must have at most 6 integer digits and 2 decimals` | price não nulo |
| stock | obrigatório | `stock is required` | sempre |
| stock | entre 0 e 100000 | `stock must be between 0 and 100000` | stock não nulo |
| limit (query) | entre 1 e 100 | `limit must be between 1 and 100` | sempre que vier |

Como cada lado expressa (é conteúdo do post, comentar no código):
- **Java (Bean Validation, no `record ProductRequest`):** `@NotBlank` + `@Size(max = 100)`; `@NotBlank` + `@Pattern(regexp = "|[A-Z0-9-]{3,20}")`
  (o `|` aceita vazio, para `""` dar só a mensagem de obrigatório, igual ao `[RegularExpression]` do .NET, que ignora string vazia);
  `@NotNull` + `@DecimalMin(value = "0", inclusive = false)` + **`@Digits(integer = 6, fraction = 2)`** (pronto; o validador
  ignora zeros à direita); `@NotNull` + `@Min(0)` + `@Max(100000)` com a mesma mensagem. Controller: `@Valid @RequestBody` e
  `@RequestParam(defaultValue = "20") @Min(1) @Max(100) int limit` (validação de método **embutida** do Spring 6.1+:
  NÃO colocar `@Validated` na classe do controller, senão quem valida é o AOP e a exceção vira `ConstraintViolationException`).
- **.NET (DataAnnotations, no `record`/classe `ProductRequest`):** `[Required]` + `[MaxLength(100)]`; `[Required]` +
  `[RegularExpression("^[A-Z0-9-]{3,20}$")]`; `[Required]` + `[Range(0d, double.MaxValue, MinimumIsExclusive = true)]` (.NET 8+) +
  **`[DecimalDigits(6, 2)]` escrito à mão** (não existe atributo pronto equivalente ao `@Digits`; ~20 linhas, ignora zeros à direita);
  `[Required]` + `[Range(0, 100000)]`. Action: `[FromQuery, Range(1, 100)] int limit = 20`. Todas com `ErrorMessage` exato.
  Chaves camelCase: `SystemTextJsonValidationMetadataProvider` (lição do post 1).
- **.NET (FluentValidation, `ProductRequestValidator : AbstractValidator<ProductRequest>`):** `NotEmpty()` + `MaximumLength(100)`;
  `NotEmpty()` + `Matches("^[A-Z0-9-]{3,20}$").When(x => !string.IsNullOrEmpty(x.Sku))`; `NotNull()` + `GreaterThan(0)` +
  **`PrecisionScale(8, 2, ignoreTrailingZeros: true)`** (pronto no FV); `NotNull()` + `InclusiveBetween(0, 100000)`. Todas com
  `WithMessage` exato. Nomes das chaves em camelCase (`ValidatorOptions.Global.PropertyNameResolver` ou conversão no filtro).
  O `limit` continua com `[Range]` (o FV não valida parâmetro primitivo).

Casos de referência (IGUAIS nos testes dos dois repos e no smoke). `errors` comparado como conjunto:
| # | Corpo | `errors` esperado |
|---|---|---|
| 1 | `{"name":"","sku":"","price":0,"stock":-1}` | name: required; sku: required; price: greater than 0; stock: between |
| 2 | `{}` | name, sku, price, stock: os quatro "is required" |
| 3 | `{"name":"<101 vezes a>","sku":"kb 1","price":1234567.891,"stock":100001}` | name: at most 100; sku: formato; price: digits; stock: between |
| 4 | `{"name":"   ","sku":"   ","price":-1,"stock":0}` | name: required; sku: **required E formato**; price: greater than 0 |
| 5 | `{"name":"Teclado","sku":"KB-001","price":0.001,"stock":0}` | price: digits (só ela) |
| 6 | `{"name":"Teclado","sku":"KB-001","price":199.900,"stock":0}` | válido (201) |

### Peça 2 — FluentValidation no .NET (motor escolhido por configuração)
- `App:Validation:Engine`: `DataAnnotations` (padrão) | `FluentValidation`. Valor desconhecido → o app NÃO sobe (options
  validadas no startup, `ValidateOnStart`). Env no compose: `App__Validation__Engine: ${VALIDATION_ENGINE:-DataAnnotations}`.
- `GET /api/validation` devolve `data-annotations` ou `fluent-validation`; o smoke confere com `EXPECTED_ENGINE`.
- **Modo FluentValidation:**
  - `AddValidatorsFromAssemblyContaining<ProductRequestValidator>()`.
  - `FluentValidationActionFilter` (global, `IAsyncActionFilter`, order padrão: roda DEPOIS do `ModelStateInvalidFilter`, então JSON
    inválido já saiu como 400 antes): para cada argumento da action, resolve `IValidator<T>`; se existir, `ValidateAsync`; erros vão para o
    `ModelState` com a chave camelCase; se inválido, `context.Result = apiBehaviorOptions.Value.InvalidModelStateResponseFactory(context)`
    (a MESMA fábrica do modo DataAnnotations → resposta idêntica).
  - Os atributos DataAnnotations continuam no DTO (o OpenAPI lê deles), então é preciso **desligar** a validação deles nesse modo
    sem desligar o `[Range]` do `limit`: um `IValidationMetadataProvider` (`SkipDataAnnotationsForFluentTypes`) marca
    `ValidateChildren = false` nos tipos que têm `IValidator<T>` registrado. Teste: no modo FV, o caso 4 NÃO pode vir com mensagens
    duplicadas. Plano B (se o provider não bastar): `ModelValidatorProviders.Clear()` no modo FV + validar o `limit` dentro do filtro.
- README -net: seção **"DataAnnotations ou FluentValidation?"**: atributos no DTO x regras numa classe separada (testável, regras
  condicionais, async, mensagens localizadas prontas); o FV não aparece no OpenAPI sozinho (aqui o schema continua vindo dos atributos,
  que precisariam ficar em sincronia à mão se o FV fosse a única fonte); por que o `FluentValidation.AspNetCore` foi depreciado e o
  que existe hoje (validação manual no controller/serviço, ou um filtro como o deste repo; citar o `SharpGrip.FluentValidation.AutoValidation`
  como opção da comunidade); e a novidade do .NET 10: `AddValidation()` nativo, mas **só para Minimal API** (a série usa Controllers).
- README -java: parágrafo **"E o FluentValidation do Java?"**: o equivalente programático é a interface `org.springframework.validation.Validator`
  (ligada com `@InitBinder`/`binder.addValidators`), pouco usada desde que o Bean Validation virou padrão; não implementar, só citar.

### Peça 3 — O 400 de validação (formato único nos dois lados)
```json
{
  "type": "https://tools.ietf.org/html/rfc9110#section-15.5.1",
  "title": "One or more validation errors occurred.",
  "status": 400,
  "detail": "See the 'errors' field for details.",
  "instance": "/api/products",
  "errors": { "name": ["name is required"], "price": ["price must be greater than 0"] },
  "correlationId": "..."
}
```
- `errors`: chaves em ordem alfabética, mensagens de cada chave em ordem alfabética (ordinal), nos DOIS lados (o Bean Validation devolve as
  violações sem ordem garantida; no .NET a fábrica reordena). `instance` = caminho sem query string.
- Diferença conhecida mantida: o .NET inclui `traceId` (padrão do `ProblemDetailsFactory`). Não remover; README cita.
- **Java (à mão):** `ApiExceptionHandler extends ResponseEntityExceptionHandler` sobrescreve `handleMethodArgumentNotValid` (usa
  `getBindingResult().getFieldErrors()`, campo = nome do componente do record, que já é camelCase) e
  `handleHandlerMethodValidationException` (usa `getParameterValidationResults()`, chave = nome do parâmetro, exige `-parameters`,
  que o parent do Boot liga). `TreeMap` + listas ordenadas.
- **.NET (pronto, só ajustado):** `ApiBehaviorOptions.InvalidModelStateResponseFactory` customizada para: (1) se alguma chave do `ModelState`
  for `""`, `$` ou começar com `$.`/`$[`, responder o 400 **Invalid JSON** (abaixo); (2) senão, `ProblemDetailsFactory.CreateValidationProblemDetails`,
  `detail` da série, `errors` reordenado. Pegadinha: com corpo quebrado o MVC também acrescenta `"request": ["The request field is required."]`;
  a regra (1) vem antes e ignora isso.

### Peça 4 — Exceções de domínio (404 e 409)
| Exceção | Status | title | detail | Extensões |
|---|---|---|---|---|
| `ProductNotFoundException(id)` | 404 | `Product not found` | `Product '<id>' was not found.` | — |
| `DuplicateSkuException(sku)` | 409 | `SKU already exists` | `A product with SKU '<sku>' already exists.` | `"sku": "<sku>"` |

- Id que não é ObjectId → 404 igual (série).
- PUT que troca o SKU para um que já existe em OUTRO produto → 409. PUT que mantém o próprio SKU → 200 (não é conflito).
- **Java (pronto):** as duas estendem `ErrorResponseException` (`super(HttpStatus.CONFLICT, problemDetail, null)` com title, detail e
  `setProperty("sku", sku)`); NÃO existe `@ExceptionHandler` para elas. O `ResponseEntityExceptionHandler.handleErrorResponseException`
  renderiza; o `createResponseEntity` sobrescrito (único lugar) põe `type` rfc9110 por status e `correlationId`.
- **.NET (à mão):** `GlobalExceptionHandler : IExceptionHandler` com `switch` (`ProductNotFoundException` → 404, `DuplicateSkuException` → 409 com
  extensão `sku`, `_` → 500 genérico), escrevendo com `IProblemDetailsService.TryWriteAsync`. Comentário citando o `StatusCodeSelector` (.NET 9+).

### Peça 5 — Os demais erros, todos em ProblemDetails
| Situação | Status | title | Java (como) | .NET (como) |
|---|---|---|---|---|
| sem `X-Api-Key` / chave errada | 401 | `Unauthorized` (detail `Missing X-Api-Key header.` / `Invalid X-Api-Key header.`) | `ApiKeyInterceptor` | authorization filter (peça 7) |
| JSON quebrado, tipo errado (`"price":"abc"`) ou corpo vazio | 400 | `Invalid JSON` (detail `The request body is not valid JSON for this endpoint.`, sem `errors`) | override de `handleHttpMessageNotReadable` | regra (1) da fábrica |
| `Content-Type: text/plain` no POST (com chave) | 415 | `Unsupported Media Type` | pronto (`HttpMediaTypeNotSupportedException`) | pronto (`[ApiController]` + client error mapping) |
| `PATCH /api/products/{id}` | 405 | `Method Not Allowed` + header `Allow` com `GET` | pronto (`HttpRequestMethodNotSupportedException`) | `UseStatusCodePages()` + `AddProblemDetails()` (sem isso o 405 do roteamento sai com corpo VAZIO) |
| rota inexistente (`GET /api/nada`) | 404 | `Not Found` | pronto (`NoResourceFoundException`) | `UseStatusCodePages()` |
| exceção não tratada (`GET /api/errors/boom`) | 500 | `Internal Server Error` (detail `An unexpected error occurred.`) | `@ExceptionHandler(Exception.class)` | `GlobalExceptionHandler` |

Regras comuns a TODO erro: `Content-Type: application/problem+json`; `type` = `https://tools.ietf.org/html/rfc9110#section-15.5.x` /
`15.6.1` (400 15.5.1, 401 15.5.2, 404 15.5.5, 405 15.5.6, 409 15.5.10, 415 15.5.16, 500 15.6.1; o Spring usa `about:blank` por padrão:
trocar no `createResponseEntity`); `title`, `status`, `detail` (o `detail` de 405/415/404-de-rota é livre, cada stack tem o seu),
`instance` (caminho), `correlationId` (o mesmo do header `X-Correlation-Id`). Sem stack trace no corpo; o log do 500 tem a stack e o correlation id.
- **.NET, um gancho só:** `AddProblemDetails(o => o.CustomizeProblemDetails = ctx => { instance; correlationId })` vale para o
  `ProblemDetailsFactory` (400 do MVC), para o `UseStatusCodePages` e para o `IProblemDetailsService` do handler.
- **Java, um gancho só:** override de `createResponseEntity` no `ApiExceptionHandler` (todo ProblemDetail passa por ali).
- Ordem no .NET: `app.UseExceptionHandler(); app.UseStatusCodePages();` antes do correlation id? NÃO: o correlation id vem primeiro (como na
  série) para o handler e as status code pages já acharem o id. Conferir com teste no 405 e no 500.

### Peça 6 — `GET /api/errors/boom`
Lança `IllegalStateException` / `InvalidOperationException` com a mensagem `boom: falha proposital para mostrar o 500`. O teste e o
smoke conferem que a mensagem NÃO aparece no corpo.

## Configuração
- Java: `app.api-key` (env `APP_API_KEY`) em `@ConfigurationProperties("app") @Validated record AppProperties(@NotBlank String apiKey)`
  → chave em branco = app não sobe (pronto). `spring.mvc.problemdetails.enabled=true`.
- .NET: `AppOptions { [Required] ApiKey; ValidationOptions Validation { Engine } }` com `ValidateDataAnnotations().ValidateOnStart()` (pronto também).
- Os dois têm "validação de configuração no startup" pronta: linha na tabela lado a lado, sem peça própria. Teste nos dois: chave vazia → falha ao subir.

## Swagger / OpenAPI
Padrão `_padrao/swagger.md` (copiar do post #4). Documentar em cada operação os 400/401/404/409 com o schema de ProblemDetails
(Java `@ApiResponse`; .NET `[ProducesResponseType(typeof(ValidationProblemDetails), 400)]` etc.).
**Conteúdo do post:** o springdoc lê as anotações do Bean Validation e o `Microsoft.AspNetCore.OpenApi` lê os DataAnnotations: o schema
`ProductRequest` sai com `maxLength: 100` em `name`, `pattern` em `sku`, mínimo exclusivo em `price`. O smoke confere o `maxLength`. O FluentValidation
não chega ao documento (README).

## Docker, compose, logs
Igual ao post #4: envs `MONGODB_URI`/`APP_API_KEY` e `ConnectionStrings__MongoDb`/`Mongo__Database`/`App__ApiKey`; porta 8080 interna,
8081 Java, 8082 .NET; `cpus: "2"`, `mem_limit: 1g`; `mongo:8`; k6 no profile `perf`. Compose/projeto = nome do repo; imagem `<repo>:local`;
containers `lkd-validacao-java-*`/`lkd-validacao-net-*`.
- Java: G1 fixo (`ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75.0 -XX:+UseG1GC"`), log de heap e coletores no startup, conferido no CI.
- .NET: `App__Validation__Engine: ${VALIDATION_ENGINE:-DataAnnotations}` no compose do repo.
- **Compose CENTRAL (etapa 6 da rotina):** acrescentar ao serviço `net` do `docker-compose.yml` do repo central
  `App__Validation__Engine: ${NET_VALIDATION_ENGINE:-DataAnnotations}` (inofensivo para os outros posts) e um comentário no topo
  mostrando `NET_VALIDATION_ENGINE=FluentValidation docker compose up -d --force-recreate net` antes de rodar o `k6-net` de novo.

## CI (`.github/workflows/ci.yml`)
Copiar do post #4 e trocar só o necessário (no .NET: `Lkd.ValidacaoErros.sln`). Gatilhos iguais (push em `main`, `feat/**`, `ci/**`; PR; dispatch).
1. `build-test`: Java `mvn -B -ntp verify`; .NET `restore` → `build` → `test`.
2. `docker-smoke`: sobe `mongo app` com `--wait`, roda `scripts/smoke.sh` na porta do lado, imprime os índices da coleção
   (`db.products.getIndexes()`, tem de aparecer `sku_unique`), 3 documentos, logs do app, `down -v`.
   **.NET:** roda o smoke DUAS vezes: `EXPECTED_ENGINE=data-annotations` e, depois de `VALIDATION_ENGINE=FluentValidation docker compose up -d --wait --force-recreate app`,
   `EXPECTED_ENGINE=fluent-validation`. Java: `EXPECTED_ENGINE=bean-validation`.
   Java: conferir no log os coletores do G1 (como no post #5).

## scripts/smoke.sh — IDÊNTICO nos dois repos (byte a byte)
```bash
#!/usr/bin/env bash
# Smoke test do contrato HTTP — IDÊNTICO nos repos -java e -net.
# Uso: BASE_URL=http://localhost:8081 ./scripts/smoke.sh
# Opcional: EXPECTED_ENGINE=bean-validation | data-annotations | fluent-validation
set -euo pipefail
BASE_URL="${BASE_URL:-http://localhost:8080}"
API_KEY="${API_KEY:-lkd-demo-key}"
RUN="${RUN:-$(date +%s)}"   # SKUs únicos por execução (o índice sku_unique recusa repetidos)
fail() { echo "❌ $1"; exit 1; }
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
problem() { # problem <status> <title>: o ProblemDetails padrão da série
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
invalid() { # invalid <corpo> <errors esperado>
  code=$(send POST /api/products "$1")
  [ "$code" = 400 ] || fail "POST $1 devolveu $code (esperado 400): $(cat "$body")"
  problem 400 "One or more validation errors occurred."
  jq -e '.detail == "See the '"'"'errors'"'"' field for details."' "$body" >/dev/null || fail "detail do 400 inesperado: $(cat "$body")"
  errors "$2"
}

# --- Motor de validação ------------------------------------------------------------------
code=$(get /api/validation)
[ "$code" = 200 ] || fail "/api/validation devolveu $code"
engine=$(jq -r .engine "$body")
if [ -n "${EXPECTED_ENGINE:-}" ]; then
  [ "$engine" = "$EXPECTED_ENGINE" ] || fail "motor $engine, esperado $EXPECTED_ENGINE"
fi
ok "motor de validação: $engine"

# --- Peça 7: 401 antes de 400 (nos dois) ----------------------------------------------------
code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -X POST -H "$ct" --data-binary '{"name":""}' "$BASE_URL/api/products")
[ "$code" = 401 ] || fail "POST sem chave e corpo inválido devolveu $code (esperado 401)"
problem 401 "Unauthorized"
ok "sem chave + corpo inválido -> 401"

# --- Peças 1 a 3: validação (mesmas regras, mesmas mensagens) --------------------------------
REQ='["name is required"]'
invalid '{"name":"","sku":"","price":0,"stock":-1}' \
  '{"name":["name is required"],"sku":["sku is required"],"price":["price must be greater than 0"],"stock":["stock must be between 0 and 100000"]}'
ok "caso 1 (vazios e negativos)"
invalid '{}' '{"name":["name is required"],"sku":["sku is required"],"price":["price is required"],"stock":["stock is required"]}'
ok "caso 2 (corpo vazio {})"
long=$(printf 'a%.0s' $(seq 1 101))
invalid "{\"name\":\"$long\",\"sku\":\"kb 1\",\"price\":1234567.891,\"stock\":100001}" \
  '{"name":["name must have at most 100 characters"],"sku":["sku must be 3 to 20 characters: A-Z, 0-9 or '"'"'-'"'"'"],"price":["price must have at most 6 integer digits and 2 decimals"],"stock":["stock must be between 0 and 100000"]}'
ok "caso 3 (tamanho, formato, dígitos, faixa)"
invalid '{"name":"   ","sku":"   ","price":-1,"stock":0}' \
  "{\"name\":$REQ,\"sku\":[\"sku is required\",\"sku must be 3 to 20 characters: A-Z, 0-9 or '-'\"],\"price\":[\"price must be greater than 0\"]}"
ok "caso 4 (só espaços: sku com duas mensagens, sem duplicar)"
invalid '{"name":"Teclado","sku":"KB-001","price":0.001,"stock":0}' '{"price":["price must have at most 6 integer digits and 2 decimals"]}'
ok "caso 5 (três casas decimais)"

code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -H 'X-Correlation-Id: smoke-123' "$BASE_URL/api/products?limit=0")
[ "$code" = 400 ] || fail "limit=0 devolveu $code (esperado 400)"
problem 400 "One or more validation errors occurred."
errors '{"limit":["limit must be between 1 and 100"]}'
grep -qi '^x-correlation-id: smoke-123' "$hdr" || fail "correlation id não voltou no header"
jq -e '.correlationId == "smoke-123"' "$body" >/dev/null || fail "correlationId do corpo difere do header: $(cat "$body")"
code=$(get "/api/products?limit=101")
[ "$code" = 400 ] || fail "limit=101 devolveu $code (esperado 400)"
errors '{"limit":["limit must be between 1 and 100"]}'
ok "limit fora da faixa -> 400 com errors.limit (correlation id no header e no corpo)"

# --- Peça 5: erros do framework ------------------------------------------------------------------
for bad in '{"name":' '{"name":"Teclado","sku":"KB-001","price":"abc","stock":1}' ''; do
  code=$(send POST /api/products "$bad")
  [ "$code" = 400 ] || fail "POST com corpo '$bad' devolveu $code (esperado 400)"
  problem 400 "Invalid JSON"
  jq -e '.errors == null' "$body" >/dev/null || fail "Invalid JSON não deveria ter errors: $(cat "$body")"
done
ok "JSON quebrado, tipo errado e corpo vazio -> 400 Invalid JSON"

code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -X POST -H 'Content-Type: text/plain' -H "X-Api-Key: $API_KEY" --data-binary 'oi' "$BASE_URL/api/products")
[ "$code" = 415 ] || fail "POST text/plain devolveu $code (esperado 415)"
problem 415 "Unsupported Media Type"
ok "text/plain -> 415"

code=$(get /api/nada)
[ "$code" = 404 ] || fail "rota inexistente devolveu $code"
problem 404 "Not Found"
ok "rota inexistente -> 404 ProblemDetails"

code=$(get /api/errors/boom)
[ "$code" = 500 ] || fail "boom devolveu $code"
problem 500 "Internal Server Error"
jq -e '.detail == "An unexpected error occurred."' "$body" >/dev/null || fail "detail do 500 inesperado: $(cat "$body")"
if grep -q 'falha proposital' "$body"; then fail "mensagem da exceção vazou no 500"; fi
ok "exceção não tratada -> 500 sem vazar a mensagem"

# --- CRUD + peça 4: 404 e 409 sem try/catch no controller --------------------------------------
sku_a="SMOKE-$RUN"; sku_b="SMOKEB-$RUN"
code=$(send POST /api/products "{\"name\":\"Teclado\",\"sku\":\"$sku_a\",\"price\":199.90,\"stock\":10}")
[ "$code" = 201 ] || fail "POST válido devolveu $code: $(cat "$body")"
grep -qi '^location:' "$hdr" || fail "201 sem header Location"
id_a=$(jq -r .id "$body")
grep -q '"price":199.90' "$body" || fail "escala do decimal perdida (esperado 199.90): $(cat "$body")"
ok "POST -> 201 (id $id_a)"

code=$(send POST /api/products "{\"name\":\"Mouse\",\"sku\":\"$sku_b\",\"price\":10.500,\"stock\":0}")
[ "$code" = 201 ] || fail "POST com zero à direita (caso 6) devolveu $code: $(cat "$body")"
id_b=$(jq -r .id "$body")
ok "caso 6 (10.500 passa: zeros à direita não contam)"

code=$(send POST /api/products "{\"name\":\"Outro\",\"sku\":\"$sku_a\",\"price\":5,\"stock\":1}")
[ "$code" = 409 ] || fail "SKU duplicado devolveu $code (esperado 409): $(cat "$body")"
problem 409 "SKU already exists"
jq -e --arg s "$sku_a" '.sku == $s and .detail == "A product with SKU '"'"'\($s)'"'"' already exists."' "$body" >/dev/null || fail "409 inesperado: $(cat "$body")"
ok "SKU duplicado -> 409 com a extensão sku"

code=$(send PUT "/api/products/$id_b" "{\"name\":\"Mouse\",\"sku\":\"$sku_a\",\"price\":10.50,\"stock\":0}")
[ "$code" = 409 ] || fail "PUT para SKU de outro produto devolveu $code (esperado 409)"
problem 409 "SKU already exists"
code=$(send PUT "/api/products/$id_a" "{\"name\":\"Teclado 2\",\"sku\":\"$sku_a\",\"price\":149.90,\"stock\":5}")
[ "$code" = 200 ] || fail "PUT mantendo o próprio SKU devolveu $code: $(cat "$body")"
jq -e '.name == "Teclado 2" and .stock == 5' "$body" >/dev/null || fail "PUT inesperado: $(cat "$body")"
invalid_put=$(send PUT "/api/products/$id_a" '{"name":"Teclado","sku":"x","price":1,"stock":1}')
[ "$invalid_put" = 400 ] || fail "PUT inválido devolveu $invalid_put (esperado 400)"
errors "{\"sku\":[\"sku must be 3 to 20 characters: A-Z, 0-9 or '-'\"]}"
ok "PUT -> 409 no SKU de outro, 200 no próprio, 400 inválido"

code=$(get "/api/products/$id_a")
[ "$code" = 200 ] || fail "GET por id devolveu $code"
jq -e '.name == "Teclado 2" and (.createdAt | endswith("Z"))' "$body" >/dev/null || fail "GET com formato inesperado: $(cat "$body")"
code=$(get "/api/products?limit=2")
[ "$code" = 200 ] || fail "lista devolveu $code"
jq -e 'type == "array" and length >= 1 and length <= 2' "$body" >/dev/null || fail "lista inesperada: $(head -c 300 "$body")"
ok "GET por id e lista com limit"

code=$(get "/api/products/000000000000000000000000")
[ "$code" = 404 ] || fail "GET inexistente devolveu $code"
problem 404 "Product not found"
jq -e '.detail == "Product '"'"'000000000000000000000000'"'"' was not found."' "$body" >/dev/null || fail "404 inesperado: $(cat "$body")"
code=$(get "/api/products/nao-e-objectid")
[ "$code" = 404 ] || fail "id inválido devolveu $code (esperado 404)"
problem 404 "Product not found"
ok "GET inexistente e id inválido -> 404"

code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -X PATCH -H "$ct" -H "X-Api-Key: $API_KEY" --data-binary '{}' "$BASE_URL/api/products/$id_a")
[ "$code" = 405 ] || fail "PATCH devolveu $code (esperado 405)"
problem 405 "Method Not Allowed"
grep -qi '^allow:.*GET' "$hdr" || fail "405 sem header Allow com GET"
ok "PATCH -> 405 ProblemDetails com Allow"

for id in "$id_a" "$id_b"; do
  code=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -H "X-Api-Key: $API_KEY" "$BASE_URL/api/products/$id")
  [ "$code" = 204 ] || fail "DELETE devolveu $code"
done
code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -X DELETE -H "X-Api-Key: $API_KEY" "$BASE_URL/api/products/$id_a")
[ "$code" = 404 ] || fail "DELETE repetido devolveu $code (esperado 404)"
problem 404 "Product not found"
ok "DELETE -> 204, repetido -> 404"

# Deixa um produto gravado para o CI mostrar o documento real no Mongo
code=$(send POST /api/products "{\"name\":\"Teclado mecânico\",\"sku\":\"KEEP-$RUN\",\"price\":199.90,\"stock\":10}")
[ "$code" = 201 ] || fail "POST do produto mantido devolveu $code: $(cat "$body")"
ok "produto KEEP-$RUN mantido para inspeção"

# --- Swagger ----------------------------------------------------------------------------------
code=$(get "/openapi/v1.json")
[ "$code" = 200 ] || fail "openapi devolveu $code"
jq -e '.paths["/api/products"] and .paths["/api/products/{id}"] and .paths["/api/validation"] and .components.securitySchemes.ApiKey' "$body" >/dev/null || fail "openapi sem as rotas ou sem esquema ApiKey"
jq -e '.components.schemas.ProductRequest.properties.name.maxLength == 100 and (.components.schemas.ProductRequest.properties.sku.pattern | length > 0)' "$body" >/dev/null \
  || fail "as regras de validação não chegaram ao schema ProductRequest: $(jq -c '.components.schemas.ProductRequest' "$body")"
ok "openapi (com maxLength e pattern vindos das anotações)"

code=$(curl -s -L -o /dev/null -w '%{http_code}' "$BASE_URL/swagger")
[ "$code" = 200 ] || fail "swagger ui devolveu $code"
ok "swagger ui"

echo "🎉 smoke test OK em $BASE_URL ($engine)"
```

## perf/load.js — IDÊNTICO nos dois repos (byte a byte)
```javascript
// k6 - quanto custa errar? Validação, 404 e 409 comparados com o caminho feliz
// -----------------------------------------------------------------------------
// Script IDÊNTICO nos repos lkd-validacao-erros-6-java e lkd-validacao-erros-6-net.
// Só muda o ambiente (variáveis):
//   BASE_URL    URL do app            (default http://localhost:8080)
//   API_KEY     chave para o setup    (default lkd-demo-key)
//   STACK       nome da stack         (default: o "stack" devolvido por /health)
//   RESULTS_DIR pasta do summary JSON (default perf/results)
// O arquivo final leva o motor de validação (GET /api/validation):
//   summary-spring-boot-4-bean-validation.json, summary-aspnetcore-10-data-annotations.json,
//   summary-aspnetcore-10-fluent-validation.json
//
// Um cenário (30s, 50 VUs). Cada iteração faz as 5 chamadas, sempre na mesma ordem:
//   get-ok     GET de um produto que existe (200)            -> linha de base
//   invalid    POST com 4 campos inválidos (400)             -> validação + ProblemDetails com errors
//   not-found  GET de um id que não existe (404)             -> exceção de domínio até o tratamento central
//   duplicate  POST com SKU que já existe (409)              -> ida ao Mongo + índice único + tradução da exceção
//   malformed  POST com JSON quebrado (400 Invalid JSON)     -> erro do framework antes do controller
// As respostas 4xx acima são ESPERADAS e não contam como falha (setResponseCallback).
// NÃO é benchmark definitivo.
// -----------------------------------------------------------------------------
import http from 'k6/http';
import { check, sleep } from 'k6';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const API_KEY = __ENV.API_KEY || 'lkd-demo-key';
const RESULTS_DIR = (__ENV.RESULTS_DIR || 'perf/results').replace(/\/$/, '');
const PRODUCTS = 50;
const MISSING_ID = '000000000000000000000000';
const WRITE = { 'Content-Type': 'application/json', 'X-Api-Key': API_KEY };
const INVALID = JSON.stringify({ name: '', sku: 'kb 1', price: 0.001, stock: -1 });
const MALFORMED = '{"name":"Teclado","sku":';

http.setResponseCallback(http.expectedStatuses(200, 201, 400, 404, 409));

export const options = {
  setupTimeout: '120s',
  scenarios: {
    app: {
      executor: 'constant-vus',
      exec: 'app',
      vus: 50,
      duration: '30s',
      gracefulStop: '5s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_reqs{scenario:app}': ['count>0'],
    'http_req_duration{scenario:app}': ['p(95)<500'],
    'http_req_duration{endpoint:get-ok}': ['p(95)<500'],
    'http_req_duration{endpoint:invalid}': ['p(95)<500'],
    'http_req_duration{endpoint:not-found}': ['p(95)<500'],
    'http_req_duration{endpoint:duplicate}': ['p(95)<500'],
    'http_req_duration{endpoint:malformed}': ['p(95)<500'],
  },
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)'],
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
  const validation = http.get(`${BASE_URL}/api/validation`, { tags: { endpoint: 'setup' } });
  if (validation.status !== 200) {
    throw new Error(`Falha ao ler o motor de validação (${validation.status})`);
  }

  const ids = [];
  const skus = [];
  const runId = Date.now();
  for (let i = 0; i < PRODUCTS; i++) {
    const sku = `K6-${runId}-${i}`;
    const payload = JSON.stringify({
      name: `Produto k6 ${i}`,
      sku,
      price: Number((10 + i * 1.5).toFixed(2)),
      stock: 100 + i,
    });
    const res = http.post(`${BASE_URL}/api/products`, payload, { headers: WRITE, tags: { endpoint: 'setup' } });
    if (res.status !== 201) {
      throw new Error(`Falha ao criar produto (${res.status}): ${res.body}`);
    }
    ids.push(res.json('id'));
    skus.push(sku);
  }
  return { ids, skus, stack, engine: validation.json('engine') || 'unknown' };
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function app(data) {
  const ok = http.get(`${BASE_URL}/api/products/${pick(data.ids)}`, {
    tags: { endpoint: 'get-ok', name: 'GET /api/products/{id}' },
  });
  check(ok, { 'get 200': (r) => r.status === 200 });

  const invalid = http.post(`${BASE_URL}/api/products`, INVALID, {
    headers: WRITE,
    tags: { endpoint: 'invalid', name: 'POST /api/products (400 validação)' },
  });
  check(invalid, {
    'invalid 400 com 4 campos': (r) => r.status === 400 && Object.keys(r.json('errors') || {}).length === 4,
  });

  const missing = http.get(`${BASE_URL}/api/products/${MISSING_ID}`, {
    tags: { endpoint: 'not-found', name: 'GET /api/products/{id} (404)' },
  });
  check(missing, { 'not found 404': (r) => r.status === 404 });

  const duplicate = http.post(
    `${BASE_URL}/api/products`,
    JSON.stringify({ name: 'Duplicado', sku: pick(data.skus), price: 10.5, stock: 1 }),
    { headers: WRITE, tags: { endpoint: 'duplicate', name: 'POST /api/products (409)' } },
  );
  check(duplicate, { 'duplicate 409': (r) => r.status === 409 });

  const malformed = http.post(`${BASE_URL}/api/products`, MALFORMED, {
    headers: WRITE,
    tags: { endpoint: 'malformed', name: 'POST /api/products (400 JSON)' },
  });
  check(malformed, { 'malformed 400': (r) => r.status === 400 && r.json('title') === 'Invalid JSON' });
}

export function handleSummary(data) {
  const setup = data.setup_data || {};
  const stack = __ENV.STACK || setup.stack || 'unknown';
  const engine = setup.engine || 'unknown';
  return {
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
    [`${RESULTS_DIR}/summary-${stack}-${engine}.json`]: JSON.stringify(data, null, 2),
  };
}
```
No .NET, o k6 roda **duas vezes** (um por motor, `docker compose up -d --force-recreate app` entre elas, com `VALIDATION_ENGINE`).
Na validação local, renomear para `summary-<stack>-<engine>-run<N>.json`, como nos posts anteriores. O artigo compara Java x .NET
(DataAnnotations) e, à parte, DataAnnotations x FluentValidation no mesmo app.

## Testes (sem Mongo real; repository em memória como no post #4, que lança `DuplicateSkuException` para SKU repetido)
Nos DOIS (mesmos nomes de caso, para o artigo):
- Os 6 casos de referência da peça 1 (Java parametrizado; .NET `[Theory]` com `MemberData` × **os dois motores**), comparando `errors` como conjunto
  e title/detail/type/status/instance/correlationId.
- `limit` 0, 101, ausente (20) e `abc` (400).
- 401 antes de 400 (sem chave + corpo inválido); chave errada → `Invalid X-Api-Key header.`.
- JSON quebrado, tipo errado e corpo vazio → `Invalid JSON` sem `errors`; 415; 405 com `Allow`; 404 de rota; 500 sem vazar a mensagem.
- 404 e 409 (POST e PUT), PUT que mantém o próprio SKU → 200.
- Classificador "é duplicidade?" (Java: `DuplicateKeyException`; .NET: `ServerErrorCategory.DuplicateKey`; se `WriteError` não tiver construtor
  público, testar o classificador por uma função que recebe a categoria e deixar o caminho real para o smoke no Docker).
- Startup com chave em branco falha (Java `@ConfigurationProperties` + `@Validated`; .NET `ValidateOnStart`).
Só no Java:
- `ErrorResponseExceptionsNeedNoHandlerTest`: por reflexão, nenhum método `@ExceptionHandler` do `ApiExceptionHandler` lista
  `ProductNotFoundException` ou `DuplicateSkuException` (prova a peça 4 no código, não só no README).
Só no .NET:
- Modo FluentValidation: caso 4 sem mensagem duplicada (prova que os DataAnnotations do DTO ficaram de fora) e o `[Range]` do `limit` ainda vale.
- `App:Validation:Engine=Xpto` → o app não sobe.
- `GlobalExceptionHandler`: cada tipo cai no status certo (unitário).

## README (CAPRICHADO, pt-BR)
Estrutura dos posts anteriores: badges + links do irmão e do central; o que demonstra; arquitetura (Mermaid das camadas + **Mermaid
`sequenceDiagram` "por onde passa um erro"**, do request até o ProblemDetails, marcando onde nasce cada status: 401, 400, 415, 404, 405, 409, 500);
como rodar (curls de TODOS os casos de erro da tabela + Swagger; no .NET, como trocar o motor); tour "peça → arquivo";
**"Quem responde primeiro?"**; **"Anatomia de um ProblemDetails"** (cada campo, de onde vem em cada stack, RFC 9457 x 7807);
pegadinhas; lado a lado; pronto x à mão; testes; performance ("Resultados" com `_(preenchido após a validação local)_`; no Java, a
linha do G1 com link para `posts/04-mapeamento` do central); estrutura de pastas; licença MIT.
Repo -net: seção "DataAnnotations ou FluentValidation?" (peça 2). Repo -java: "E o FluentValidation do Java?".

Tabela lado a lado (mínimo): `@Valid` ↔ `[ApiController]` (validação automática); `@NotBlank`/`@Size`/`@Pattern`/`@DecimalMin`/`@Digits`/`@Min`/`@Max` ↔
`[Required]`/`[MaxLength]`/`[RegularExpression]`/`[Range(MinimumIsExclusive)]`/(à mão)/`[Range]` ↔ FluentValidation `NotEmpty`/`MaximumLength`/`Matches`/
`GreaterThan`/`PrecisionScale`/`InclusiveBetween`; `BindingResult`/`FieldError` ↔ `ModelState`/`ModelError` ↔ `ValidationResult`/`ValidationFailure`;
`MethodArgumentNotValidException` ↔ `ModelStateInvalidFilter` + `InvalidModelStateResponseFactory`; `HandlerMethodValidationException` (parâmetros) ↔ o mesmo
`ModelState`; `@RestControllerAdvice` + `@ExceptionHandler` ↔ `IExceptionHandler` + `UseExceptionHandler`; `ResponseEntityExceptionHandler` ↔ `AddProblemDetails` +
`UseStatusCodePages` + client error mapping; `ErrorResponseException` ↔ (à mão; `StatusCodeSelector` só para o status); `ProblemDetail` ↔ `ProblemDetails`/
`ValidationProblemDetails`; `spring.mvc.problemdetails.enabled` ↔ `AddProblemDetails()`; `MessageSource` (`problemDetail.title.*`, `ValidationMessages.properties`) ↔
`IStringLocalizer` + `AddDataAnnotationsLocalization` (e o `LanguageManager` do FV); `@ConfigurationProperties` + `@Validated` ↔ `ValidateDataAnnotations().ValidateOnStart()`;
`DuplicateKeyException` (traduzida pelo Spring Data) ↔ `MongoWriteException` + `ServerErrorCategory.DuplicateKey`; `HandlerInterceptor` ↔ authorization filter.

## Pegadinhas esperadas
Java:
1. Sem override, o 400 de validação sai com `detail: "Invalid request content."` e sem campos: é a peça 3, não um bug.
2. `@Validated` na classe do controller troca a validação embutida do Spring 6.1+ pelo AOP: `ConstraintViolationException` → 500 se ninguém tratar.
3. `@Pattern` valida `""` (só `null` passa): daí o `|` na regex para alinhar com o .NET. Conferir o caso 4 (`"   "` dá as duas mensagens).
4. Framework exceptions têm `type: about:blank` por padrão; o `createResponseEntity` troca. O `instance` é preenchido pelo Spring (conferir no 405 e no 415).
5. `ErrorResponseException`: title e detail podem ser sobrescritos pelo `MessageSource` se existir chave `problemDetail.*` com o nome da classe; não criar
   `messages.properties` com essas chaves por engano.
6. O interceptor da chave NÃO roda no 405 (o `HandlerMapping` falha antes): o PATCH com ou sem chave dá 405. O smoke manda com chave.
7. `HttpMessageNotReadableException` cobre JSON quebrado, tipo errado e corpo ausente: os três viram `Invalid JSON`.
8. Lições anteriores: `@MockitoBean`, `@ApiResponse` 201/204, springdoc fixo, 429 do Maven Central no `docker build` (re-run do job), G1 no container.
.NET:
1. Propriedade numérica não anulável (`decimal Price`) nunca falha no `[Required]`: o JSON sem o campo vira 0. Usar `decimal?`/`int?`.
2. Corpo quebrado gera também `"request": ["The request field is required."]`; a fábrica precisa olhar as chaves `$`/`""` antes.
3. Sem `UseStatusCodePages()`, o 405 e o 404 de rota saem com corpo vazio. Com ele, conferir que NÃO sobrescreve respostas que já têm corpo.
4. `CustomizeProblemDetails` vale para o `ProblemDetailsFactory` do MVC, para as status code pages e para o `IProblemDetailsService`: um lugar só para
   `instance` e `correlationId`; não duplicar no handler.
5. Ordem dos filtros: a chave como authorization filter (antes do binding). Se ficar como action filter, o 401 volta a perder para o 400.
6. FluentValidation: sem o `SkipDataAnnotationsForFluentTypes`, o modo FV devolve as mensagens dos atributos E as do FV (duplicadas).
7. `[RegularExpression]` aceita `""` e o `[Required]` recusa `"   "`; o FV `NotEmpty` recusa os dois: o `When` do `Matches` alinha.
8. `MaxLength` x `StringLength`: os dois funcionam; o OpenAPI do .NET 10 emite `maxLength` para ambos (conferir no smoke).
9. Lições anteriores: `OpenApiSecuritySchemeReference` com `context.Document`, `[ProducesResponseType]`, `ToListAsync` do driver x .NET 10, `traceId` no ProblemDetails.
Ambos:
1. Índice `sku_unique` com definição idêntica nos dois apps (nome e opções). No compose central, volume antigo com SKUs repetidos → WARN, não crash.
2. O k6 conta 4xx como falha por padrão: `http.setResponseCallback(http.expectedStatuses(...))` no `load.js`.

## Qualidade
Código em inglês; comentários e README em pt-BR; comentários explicam o porquê e apontam o equivalente na outra stack. Nada fica por preencher
além dos resultados de performance. Nenhum número inventado no README: só os que saírem do CI ou do k6, com a origem.

## Complementos da rotina (21/12/2026, produção)
- **Versões conferidas:** Spring Boot 4.2.1, springdoc 3.3.0 e MongoDB.Driver 3.14.2 são patches novos em relação ao rascunho; .NET 10.0.16,
  FluentValidation 12.2.0 e Swashbuckle.SwaggerUI 11.0.1 continuam os mais recentes (tags do GitHub; .NET pelo post de servicing de 08/12/2026).
- **Primeiro push dos repos:** a `main` recebe um commit mínimo (LICENSE + README curto) antes da `feat/validacao-erros`, senão o GitHub
  marca a branch de feature como padrão (lição do post #4).
- **Correções desta spec, achadas no código-fonte durante a implementação** (o texto acima foi preservado; vale o que está aqui):
  - `@Digits` NÃO ignora zeros à direita em `BigDecimal` (Hibernate Validator 9.1): o Java tem um `BigDecimalDigitsValidator` próprio, registrado
    em `META-INF/services`, sem trocar a anotação do DTO.
  - A regex do `sku` no Java é `^$|^[A-Z0-9-]{3,20}$`, e não `|[A-Z0-9-]{3,20}`: no OpenAPI a regex não é ancorada, e a alternativa vazia casaria com tudo.
  - Spring Framework 7: o `type` padrão é nulo (some do JSON), não `about:blank`; e no 7.1 o `instance` deixou de ser preenchido sozinho.
  - FluentValidation: o `When` vale para a cadeia inteira por padrão. No `sku` precisa de `ApplyConditionTo.CurrentValidator`, senão desliga o `NotEmpty`.
  - `Matches("^...$")` aceita `"KB-001\n"` (o `$` do .NET admite quebra de linha final): no validator é `\z`.
  - `SkipDataAnnotationsForFluentTypes` usa o `SuppressChildValidationMetadataProvider`, que já vem no MVC.
- **Ambiente sem Maven Central nem NuGet:** nada compila localmente; dúvidas de API se resolvem lendo o código-fonte nas tags exatas.

## Fontes (consultadas em 20/12/2026; a rotina confere as versões de novo)
- Respostas de erro no Spring MVC (`ResponseEntityExceptionHandler`, `ErrorResponseException`, códigos `problemDetail.*`): https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-ann-rest-exceptions.html
- Validação de método embutida (Spring 6.1+): https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-validation.html
- FluentValidation 12.2.0: https://www.nuget.org/packages/FluentValidation
- Depreciação do FluentValidation.AspNetCore e validação automática: https://github.com/FluentValidation/FluentValidation/issues/1960
- SharpGrip.FluentValidation.AutoValidation (comunidade): https://github.com/SharpGrip/FluentValidation.AutoValidation
- .NET 10.0.16 (servicing de dezembro de 2026): https://devblogs.microsoft.com/dotnet/dotnet-and-dotnet-framework-december-2026-servicing-updates/
- Spring Boot 4.2.1: https://github.com/spring-projects/spring-boot/releases/tag/v4.2.1 · springdoc 3.3.0: https://github.com/springdoc/springdoc-openapi/blob/v3.3.0/CHANGELOG.md
- Versões do Spring Boot, springdoc, .NET 10.0.16 e MongoDB.Driver: as fontes da spec do post #5 (`orquestracao/05-build-dependencias/spec.md`)
