# validacao-net: post #6, validação e tratamento de erros (lkd-validacao-erros-6-net)

Escrito SEM .NET SDK, NuGet ou Docker Hub: **nada foi compilado, testado nem executado aqui**. Build, testes, Docker e
smoke rodam no GitHub Actions.

Validado localmente: C# por parser de sintaxe (tree-sitter, 51 arquivos; não confere tipos), XML docs, `.csproj`/`.props`,
JSON e YAML por parser, `bash -n` no `smoke.sh` e em cada `run:` do CI, links e âncoras do README. `smoke.sh` e `load.js`:
`cmp` ok com o scratchpad.

**Compensação:** li o código-fonte do aspnetcore e do runtime (`v10.0.16`), do FluentValidation (`12.2.0`) e do driver (`v3.14.2`).

## Conferido no código-fonte (não é mais incerteza)

- **Chaves do ModelState**: `SystemTextJsonInputFormatter` usa o `JsonException.Path` (`$`, `$.price`) e, sem path, `""`. Corpo
  vazio e o literal `null` usam `""`. O `SystemTextJsonValidationMetadataProvider` não mexe nisso (só dá nome às propriedades
  validadas). O `"request"` extra vem do `[Required]` implícito do parâmetro (`ParameterBinder`).
- **415 x 401 x 400**: sem `[Consumes]`, o 415 nasce no binding e sai pelo `UnsupportedContentTypeFilter`, action filter de ordem
  -3000. O 400 sai no `ModelStateInvalidFilter` (-2000). O authorization filter ganha dos dois: sem chave + `text/plain` = 401.
- **ProblemDetails do 415**: `ClientErrorResultFilter` -> `ProblemDetailsFactory`, com o title e o type certos e o `CustomizeProblemDetails`.
- **Titles e types padrão** (`ProblemDetailsDefaults`): 400, 401, 404, 405, 409 e 415 batem com a spec (rfc9110). O do 500 é
  "An error occurred while processing your request.": o nosso handler fixa "Internal Server Error". Constantes de `type` removidas.
- **`UseStatusCodePages`** não toca em resposta iniciada, com `Content-Type` ou com `Content-Length`. O `Allow` do 405 é preservado.
- **`ValidateChildren = false`** desliga as propriedades: `VisitComplexType` não chama `VisitChildren`, e os metadados do parâmetro usam
  o tipo do parâmetro. O MVC já traz isso pronto e público: `SuppressChildValidationMetadataProvider(Type)`.
- **`PrecisionScale(8, 2, true)`** confere inteiros (8 - 2) e decimais em separado: equivale ao 6 + 2 da spec, inclusive em
  `1234567.8`. Teste com 12 valores nos dois validadores.
- **`[Range(0d, double.MaxValue, MinimumIsExclusive = true)]`** em `decimal?`: converte para `double`. No OpenAPI vira
  `exclusiveMinimum: 0`, sem `maximum` (o limite não cabe em `decimal`).
- **Regex e `\n` final**: `[RegularExpression]` exige que o trecho casado cubra o texto todo; o `Matches` do FluentValidation usa
  `IsMatch` e aceitaria `"KB-001\n"`. No validator, `\z`. No atributo ficou `$`, porque vai para o `pattern` do OpenAPI.
- **Record posicional**: `[property: Required]` faz o MVC lançar `InvalidOperationException`. O DTO é uma classe com `init`.
- **Índice com dados repetidos**: `MongoCommandException` com `Code` 11000. Gravação duplicada: `MongoWriteException` com categoria `DuplicateKey`.

## Incertezas (da mais para a menos provável de quebrar)

1. **Compilação**: só a sintaxe foi conferida. Pontos menos usuais: atributos com construtor primário herdando de
   `TypeFilterAttribute`/`ProducesResponseTypeAttribute`; a sobrecarga de `GreaterThan(0m)` em `decimal?`; raw strings interpoladas nos testes.
2. **`OpenApiTests.Operations_document_their_errors`**: exige um único media type por erro e `$ref` para `ProblemDetails`/`ValidationProblemDetails`.
   Plano B: afrouxar o teste do `$ref`; o smoke não confere isso.
3. **`OpenApiTests.Limit_parameter_carries_range_and_default`**: `int? limit = 20` com `default`, `minimum` e `maximum`. Plano B: tirar o `default` do teste.
4. **`Domain_error_is_problem_json_even_when_the_client_does_not_accept_json`**: depende do `AdditionalMetadata` levar a escrita ao writer do
   MVC. Plano B: remover essa linha do handler e o teste (o smoke usa `Accept: */*` e passa dos dois jeitos).
5. **`StartupTests.App_does_not_start_with_invalid_configuration`**: aceita qualquer exceção de propósito (corrida entre o host caindo e o
   `WebApplicationFactory`). O texto do erro é conferido em `Startup_validation_explains_what_is_wrong`, sem host.
6. **Corpo vazio no TestServer**: se ele não informar "sem corpo", o erro vem do System.Text.Json em vez do formatter. Os dois dão `Invalid JSON`.
7. **Troca de motor no CI** (`--force-recreate app` com `--wait`): o `app` não tem healthcheck; quem espera o `/health` é o smoke.

## Divergências conscientes da spec

- **`Matches().When()`**: o trecho da spec, numa cadeia só, tem um bug. O `When` vale para a cadeia inteira por padrão e desligaria o
  `NotEmpty`: sku `""` passaria. Usado `ApplyConditionTo.CurrentValidator`, com teste.
- **`SkipDataAnnotationsForFluentTypes`** é um método que registra o provider pronto do MVC, e não um `IValidationMetadataProvider` próprio.
- **`int? limit = 20`** em vez de `int`: `?limit=` vazio dá 200 com 20 itens, como o `defaultValue` do Spring. Com `int` seria 400.
- **Motor lido das options** (`IConfigureOptions<MvcOptions>`), não da configuração crua. `Xpto` falha no bind; `7` falha no `Validate`.
- **`AdditionalMetadata` no `GlobalExceptionHandler`**: sem isso, com `Accept: application/xml` o middleware responderia um erro genérico, sem title, detail e `sku`.
- **`instance`** com `Path.ToUriComponent()` (codificado), para ficar igual ao `getRequestURI()` do Java.
- **CorrelationId é o 1º middleware** (nos posts anteriores era o 2º). O handler não reabre mais o logging scope.
- **`traceId`** continua, como a spec pede.
- Casos extras nos testes: sku com `\n`, 7 inteiros + 1 decimal, preço negativo com 3 decimais (duas mensagens), `[]`, `null` e `stock: 1.5`.
- CI: passo extra que falha se o `sku_unique` não existir.

## Paridade com o Java (o orquestrador confere)

- `errors`: chaves e mensagens em ordem alfabética ordinal; todas as regras rodam. `-0.001` dá as duas mensagens de `price`.
- `GET /api/products?limit=` -> 200 com 20. `limit=abc` -> 400; no .NET com `errors.limit` e o title de validação (corpo livre).
- `Invalid JSON` (sem `errors`) para: JSON quebrado, tipo errado, corpo vazio, `null` e `[]`.
- Sem chave: 401 antes de 400 e de 415. PATCH: 405 com ou sem chave. PUT inválido de id inexistente: 400.
- `detail` ausente no 404 de rota, no 405 e no 415 do .NET.
- Name e sku são gravados como vieram, sem `trim`.
- Índice: `{ sku: 1 }`, `sku_unique`, `unique: true`, sem outras opções.
- **Bordas que vêm do parser e podem divergir** (fora do smoke; o lado .NET sai do comportamento do System.Text.Json, o lado Java precisa ser conferido):
  `"stock": 1.5` (.NET: Invalid JSON); `"name": 123` (.NET: Invalid JSON); `"price": ""` (.NET: Invalid JSON); `price` que não cabe em
  `decimal` (.NET: Invalid JSON; um `BigDecimal` chegaria à validação); chave em outra caixa, `"NAME"` (.NET aceita).
- 404 de rota e 405 com `Accept: application/xml`: no .NET saem em `text/plain`.

## O que quebrou no CI (preenchido pelo orquestrador)

**Nada.** Verde no 1º ciclo, com 119 testes e o smoke completo.

- **`feat/validacao-erros`**: https://github.com/LeaoSomogyi/lkd-validacao-erros-6-net/actions/runs/50796225737
- **`main`**: https://github.com/LeaoSomogyi/lkd-validacao-erros-6-net/actions/runs/50796628042

Confirmado pelo CI (incertezas que NÃO quebraram):
- Compilou de primeira, inclusive os atributos com construtor primário; os testes do OpenAPI e o do `Accept: application/xml` passaram.
- Smoke completo nos DOIS motores (`data-annotations` e `fluent-validation`), com a mesma imagem e só a variável trocada.
- Índice `sku_unique` criado e, na troca de motor, recriado sem conflito.

Mudança do orquestrador antes do 1º push: `docker-smoke` roda mesmo com o `build-test` vermelho, como no Java.

**Não validado no CI:** o WARN de SKUs repetidos (volume antigo do compose central), a interoperabilidade Java ↔ .NET no mesmo Mongo e o k6.
