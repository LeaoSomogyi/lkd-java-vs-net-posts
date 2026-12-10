# validacao-net: post #3, serialização JSON (lkd-serializacao-json-3-net)

Escrito SEM .NET SDK e SEM acesso ao NuGet/Docker: nada foi compilado nem testado aqui. Revisei cada arquivo duas vezes.
O build, os testes, o Docker e o smoke rodam no GitHub Actions (`.github/workflows/ci.yml`, solution
`Lkd.SerializacaoJson.sln`). `Directory.Build.props` sem `TreatWarningsAsErrors` (igual aos posts #1 e #2).
`scripts/smoke.sh` e `perf/load.js` extraídos da spec por script (byte a byte), `smoke.sh` com `chmod +x` e `bash -n` ok.

## Incertezas (da mais para a menos provável de quebrar)

1. **Missing discriminator (`{"days":1,"fee":9.90}` no quote).** Premissa: o STJ lança `NotSupportedException`
   (base abstrata), o `SystemTextJsonInputFormatter` NÃO a captura (só `JsonException`, `FormatException`,
   `OverflowException`) e o `BodyModelBinder` a deixa subir (política `MalformedInputExceptions`). O
   `GlobalExceptionHandler` reconhece por `exception.Source == "System.Text.Json"` (ou stack trace com
   `System.Text.Json`) e devolve 400 `unknown-type`. Se o .NET 10 lançar `JsonException` em vez disso, o caminho vira
   o `ModelState` e o classificador (que também reconhece "abstract type"). Se o formatter passar a capturar a
   `NotSupportedException` sem `$` na chave, o `InvalidJsonResponseFactory` também a reconhece pelo tipo. Testes:
   `ShippingQuoteTests.Unknown_or_missing_type_is_400_unknown_type_not_500` e
   `JsonErrorClassifierTests.Missing_discriminator_ends_as_unknown_type`.
2. **Mensagens do STJ usadas na classificação** (`Json/JsonErrorClassifier.cs`): "could not be mapped"
   (unmapped), "Duplicate property '<x>' encountered..." (fonte: post da Duende de 30/04/2026), "Read unrecognized type
   discriminator id '<x>'" (de memória; o classificador procura "type discriminator"). Os testes geram as mensagens
   com o próprio STJ. Se o texto do desconhecido-discriminador for outro, `Unknown_discriminator` e o smoke
   (`tipo desconhecido -> 400 unknown-type`) quebram: ajustar a palavra-chave.
3. **Chave do `ModelState` para erro de JSON começando com `$`** (`$.color`, `$.name`). Premissa: o input formatter usa
   `JsonException.Path`. Há rede de segurança (exceção `JsonException` no `ModelError`), mas com
   `AllowInputFormatterExceptionMessages = true` o `ModelError` guarda só a mensagem (sem exceção): se a chave não
   começar com `$`, o 400 sai como validação. Teste: `StrictInputTests`.
4. **`property` do duplicate**: o nome entre aspas pode vir como `name` (JSON) ou `Name` (CLR). Os testes comparam sem
   diferenciar maiúsculas; o smoke não confere `property`. Se vier `Name`, o 400 sai com `"property":"Name"`
   (divergência cosmética com o Java, que deve dar `name`).
5. **`ConfigureHttpJsonOptions(Apply)`** (opções "HTTP", usadas pelo `Microsoft.AspNetCore.OpenApi` e pelo writer de
   ProblemDetails do `IExceptionHandler`). Premissa: o gerador de OpenAPI usa essas opções; o writer de ProblemDetails
   continua funcionando com o resolver modificado (o `ProblemDetailsJsonContext` entra na cadeia depois). Se algo
   quebrar no documento ou nos 404/500, remover a linha `mvc.Services.ConfigureHttpJsonOptions(...)` de
   `Configuration/JsonConfiguration.cs` (o contrato HTTP dos controllers não depende dela).
6. **`JsonViewModifier` usa `ShouldSerialize = false` em vez de `Properties.RemoveAt`** (divergência consciente da
   spec, que fala em "remover"): `ProductResponse` é record posicional e remover propriedades pode quebrar o casamento
   parâmetro-do-construtor ↔ propriedade na configuração do contrato. O efeito no JSON é o mesmo. O mix-in
   (`VendorInfo`, classe com construtor sem parâmetros) usa `RemoveAt` normalmente.
7. **Polimorfismo com records posicionais + `AllowOutOfOrderMetadataProperties` + `UnmappedMemberHandling.Disallow`**.
   Deve funcionar (.NET 9+ bufferiza o objeto). Testes: `Discriminator_out_of_order_is_accepted_and_written_first` e
   `Unknown_property_in_a_subtype_is_400_unknown_property`.
8. **Escala do decimal ida e volta no Mongo** (`199.90` → Decimal128 → `199.90`). Os testes usam o repository em
   memória; só o smoke (`grep '"price":199.90'` no GET por id) prova o Mongo real. Se o driver perder a escala na
   conversão `Decimal128` → `decimal`, o smoke falha: documentar (é conteúdo) e ajustar.
9. **`IAsyncEnumerable<T>` como retorno de action com `[EnumeratorCancellation]`** no parâmetro (async iterator na
   própria action). Deve compilar (o atributo é permitido) e o MVC trata como `ObjectResult`. `[ProducesResponseType<ProductResponse[]>]`
   garante o schema 200 no OpenAPI.
10. **`JsonNode.DeepEquals`** (`ShowcaseTests`): comparação de objetos sem depender da ordem; os números vêm com o mesmo
    texto dos dois lados.
11. **`Assert.Contains(string, string, StringComparison)` e `Assert.Equal(string, string, ignoreCase: true)`** (xunit 2.9.3).
12. **`JsonSerializerOptions.Strict.WriteIndented = true` lança `InvalidOperationException`** (teste
    `Strict_preset_is_frozen_so_it_cannot_be_the_mvc_options`).

## Decisões de design

- Sem decorator (o post #2 tinha): `AddScoped<IProductRepository, MongoProductRepository>()`; os testes trocam por
  `AddSingleton<IProductRepository, InMemoryProductRepository>()`. Correlation id na versão simples (`HttpContext.Items`),
  sem `RequestContext`. `ValidateScopes`/`ValidateOnBuild` mantidos.
- `/summary` reutiliza `repository.StreamAsync(limit)` (coletado numa lista no service): mesma ordem por `_id` e o mesmo
  `limit` do `/stream`. `GET /api/products` continua sem ordenação explícita (igual aos posts anteriores).
- `limit`: `Math.Clamp(limit ?? 100, 1, 1000)` em `ProductService.ClampLimit`; não numérico → 400 de validação padrão.
- `ProducesJsonView` é um `IAsyncResultFilter` em forma de atributo; pega o cache em `RequestServices`. Só troca
  `ObjectResult` com status 200 (erros passam intocados). O `JsonResult` sai como `application/json; charset=utf-8`.
- Views como classes abstratas aninhadas (`Views.Summary`, `Views.Detail : Summary`).
- O 400 "Invalid JSON" vem do `InvalidModelStateResponseFactory` (via `ProblemDetailsFactory`, que aplica o
  `CustomizeProblemDetails`: `instance` + `correlationId`) e, no caso sem discriminador, do `GlobalExceptionHandler`.
  Os dois incluem `traceId` (padrão do ASP.NET Core; o Java não tem).
- `ShippingService.Summarize`: `ToString("0.00", InvariantCulture)` (arredonda "away from zero" = `HALF_UP`).

## Paridade com o Java (o que o orquestrador deve conferir)

- `smoke.sh` e `load.js`: `cmp` com os do repo Java (aqui vieram da spec por script).
- `/health` → `{"status":"UP","stack":"aspnetcore-10"}`.
- Showcase: mesmo JSON semântico; trechos crus `"name":"Teclado mecânico"`, `"availability":"LOW_STOCK"`,
  `{"type":"express"`, `"price":199.90`, `"fee":29.90`; JSON compacto.
- Quote: `{"option":{"type":...},"summary":"express: N dia(s), frete X.XX" | "pickup: loja <code>"}`; `option` com o
  discriminador primeiro.
- 400 "Invalid JSON": `type` 15.5.1, `title` "Invalid JSON", `detail` "The request body is not valid JSON for this endpoint.",
  `instance`, `reason` (`unknown-property` | `duplicate-property` | `unknown-type` | `malformed`), `property` quando há,
  `correlationId`. Conferir se o Java classifica "tipo errado" (`"price":"caro"`) como `malformed` (aqui: `malformed`).
- Summary com 3 chaves (`id`, `name`, `price`); stream com 6 chaves; `limit` padrão 100, intervalo [1, 1000], `limit=0` → 1.
- Compose: projeto `lkd-serializacao-json-3-net`, imagem `lkd-serializacao-json-3-net:local`, containers
  `lkd-json-net-mongo`/`lkd-json-net-app`, porta 8082, `STACK=aspnetcore-10`.

### Diferenças observáveis (intencionais ou inerentes)

- `{"NAME":"Teclado",...}`: 201 aqui (`PropertyNameCaseInsensitive` do `Web`), 400 `unknown-property` no Java. Não alinhado
  (spec). Coberto por `StrictInputTests.Property_names_are_case_insensitive_here_unlike_jackson`.
- `traceId` no ProblemDetails do .NET.
- POST sem chave + corpo inválido (inclusive JSON estrito inválido) → 400 aqui, 401 no Java (herdada do post #1).
- O OpenAPI do .NET mostra o `ProductResponse` inteiro no `/summary` (o springdoc entende `@JsonView`).
- O escape de `'` no `detail` do 400 de validação ("See the 'errors' field...") é texto JSON equivalente.

## O que quebrou no CI (preenchido pelo orquestrador)

**Nada.** Verde no 1º ciclo (run 48542418464 na `feat/serializacao-json`, 48544881074 na `main`):
build Release, `dotnet test` com 68 testes, Docker Compose + `smoke.sh` verde em `:8082` (todas as 5 peças).

- Nenhuma das incertezas se confirmou: chave `$...` no `ModelState` para os erros do STJ, classificação por
  mensagem (desconhecida, duplicada, discriminador), `ConfigureHttpJsonOptions`, `ShouldSerialize = false` nas views
  e a escala `199.90` ida e volta no Decimal128.
- Incerteza 1 resolvida com evidência do log do smoke: sem discriminador, o STJ lança mesmo
  `NotSupportedException: The JSON payload for polymorphic interface or abstract type '...ShippingOption' must specify a type discriminator.`
  O `GlobalExceptionHandler` converte em 400 `unknown-type` (sem o tratamento seria 500).
- Documento gravado (produto `KB-KEEP`): `price: Decimal128('199.90')`, `stock` int32, `createdAt` ISODate — igual ao do Java.
- Aviso do runner (não quebra): `actions/checkout@v4` e `actions/setup-dotnet@v4` rodando forçados em Node 24.
