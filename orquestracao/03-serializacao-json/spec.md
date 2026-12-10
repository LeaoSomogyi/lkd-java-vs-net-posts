# Spec compartilhada — Post #3: Serialização JSON (Jackson 3 x System.Text.Json)

Série: "ASP.NET Core vs Spring Boot" (LinkedIn) do Leão Somogyi (GitHub: LeaoSomogyi).
Objetivo: NÃO dizer qual é melhor, e sim mostrar os pontos fortes de cada stack. Os dois repos implementam
EXATAMENTE o mesmo contrato HTTP e o mesmo comportamento observável, para que a comparação seja justa.
Onde a stack se comporta diferente **de propósito** (é o conteúdo do post), a spec diz isso explicitamente.

Repos:
- `lkd-serializacao-json-3-java` → Java 25, **Spring Boot 4.2.0** (Spring Framework 7.1, Spring MVC, NÃO WebFlux), Maven, **Jackson 3** (o que o Boot gerencia)
- `lkd-serializacao-json-3-net` → .NET 10 (net10.0), ASP.NET Core MVC com Controllers (SEM Minimal API), **System.Text.Json** (o nativo; SEM Newtonsoft)

Escrita em 10/12/2026 (publicação prevista: sexta, 11/12/2026). Versões conferidas na web nesse dia (fontes no fim).

## Versões (pin)

| Item | Versão | Observação |
|---|---|---|
| Spring Boot (parent) | **4.2.0** (GA 19/11/2026) | ainda a mais recente da linha 4.2 (a doc lista só `4.2.1-SNAPSHOT`); Framework 7.1 |
| Jackson | **3.1.x gerenciado pelo Boot** (não fixar no `pom.xml`) | grupo `tools.jackson.*`; anotações continuam em `com.fasterxml.jackson.annotation` (jackson-annotations 2.21). 3.1 é a linha LTS (3.1.0 de 23/02/2026) |
| springdoc-openapi-starter-webmvc-ui | **3.2.1** | validada nos posts 1 e 2 contra o Boot 4.2. Fora do BOM: fixar no `pom.xml` |
| .NET SDK / runtime | 10.0.x (`actions/setup-dotnet` com `10.0.x`; imagens `sdk:10.0`/`aspnet:10.0`) | existe a atualização de 08/12/2026; as tags flutuantes já pegam |
| MongoDB.Driver | **3.14.1** | validada no post 2 |
| Microsoft.AspNetCore.OpenApi | **10.0.15** | validada no post 2 (ficar na linha 10.x) |
| Swashbuckle.AspNetCore.SwaggerUI | **11.0.1** | só a UI |
| Microsoft.AspNetCore.Mvc.Testing | **10.0.15** | alinhado ao OpenApi |
| xunit / runner / Test.Sdk | 2.9.3 / 3.1.4 / 17.14.1 | iguais aos posts 1 e 2 |

## O tema em uma frase
Os dois serializadores nativos chegam ao **mesmo JSON**, mas com filosofias diferentes: o **Jackson 3** é um
canivete suíço guiado por **anotações e módulos** (views, mix-ins, polimorfismo, tudo declarativo) e o Spring Boot
expõe boa parte disso em **propriedades** do `application.yml`; o **System.Text.Json** é **enxuto, rápido e seguro
por padrão** (escapa tudo que não é ASCII, enum vira número, ignora campo desconhecido), e o que falta você liga
em `JsonSerializerOptions` ou escreve com **contract customization** (`IJsonTypeInfoResolver`). Do lado .NET, o
MVC ainda faz **streaming de `IAsyncEnumerable<T>`** sem uma linha a mais.

O post mostra 5 peças, cada uma com um endpoint que deixa o comportamento VISÍVEL:
1. **Defaults e configuração global**: o MESMO JSON (acentos, enum como string, `null` omitido, datas, decimal,
   mapa, aninhado) com configuração diferente em cada lado. Endpoint determinístico `/api/json/showcase`.
2. **Polimorfismo**: `@JsonTypeInfo`/`@JsonSubTypes` ↔ `[JsonPolymorphic]`/`[JsonDerivedType]`, com discriminador
   **fora de ordem** no request (`AllowOutOfOrderMetadataProperties` no .NET). `POST /api/json/shipping/quote`.
3. **Entrada estrita**: propriedade desconhecida e **propriedade duplicada** viram 400 (novidade do .NET 10:
   `AllowDuplicateProperties = false`; Jackson: `STRICT_DUPLICATE_DETECTION`). ProblemDetails com `reason`.
4. **JSON Views + mix-in** (pronto no Spring/Jackson, à mão no .NET): `GET /api/products/summary` e o `supplier` do showcase.
5. **Streaming de array JSON a partir do cursor do Mongo** (pronto no .NET, à mão no Spring): `GET /api/products/stream`.

### Item obrigatório da série: "o que um lado tem pronto e o outro precisa codar à mão" (nos DOIS sentidos)
| Recurso | Tem pronto | No outro lado, à mão | Onde fica observável |
|---|---|---|---|
| **JSON Views** (o mesmo DTO, recortes diferentes por endpoint) | **Spring/Jackson**: `@JsonView(Views.Summary.class)` no DTO e no método do controller (o Spring MVC aplica a view no conversor) | **.NET**: atributo próprio `[JsonView(typeof(...))]` nas propriedades + modifier de `IJsonTypeInfoResolver` que remove as propriedades fora da view + action filter `[ProducesJsonView(typeof(...))]` que troca o `ObjectResult` por um `JsonResult` com `JsonSerializerOptions` daquela view (**cacheadas**, uma por view) | peça 4: `GET /api/products/summary` → só `id`, `name`, `price` |
| **Mix-in** (anotar uma classe que não é sua) | **Spring Boot/Jackson**: `@JacksonMixin(VendorInfo.class)` numa classe abstrata com `@JsonProperty("name")`/`@JsonIgnore` (o Boot 4 detecta no scan e registra no `JsonMapper`) | **.NET**: modifier no `DefaultJsonTypeInfoResolver` (`WithAddedModifier`) que renomeia `LegalName` → `name` e remove `InternalCode` só para `VendorInfo` | peça 1: `supplier` do showcase = `{"name":"ACME Periféricos Ltda","country":"BR"}` |
| **Streaming de array JSON** direto do cursor do banco | **.NET**: a action devolve `IAsyncEnumerable<ProductResponse>`; o `SystemTextJsonOutputFormatter` escreve o array à medida que o cursor anda e o `await foreach` descarta o cursor | **Spring MVC**: `StreamingResponseBody` + `JsonGenerator` do Jackson escrevendo `[`, cada item e `]`, com `try-with-resources` no `Stream<Product>` do `MongoTemplate.stream(...)` (que segura um cursor aberto) | peça 5: `GET /api/products/stream?limit=N` (mesmo corpo nos dois) |

README: **"O que o .NET não tem pronto (e tudo bem)"** (JSON Views e mix-in) no repo -net e **"O que o Spring não tem
pronto (e tudo bem)"** (streaming de `IAsyncEnumerable`) no repo -java, cada repo citando também a seção do irmão
em uma linha. O artigo do post destaca a tabela acima.

## Domínio (reutilizado em toda a série)
Catálogo de produtos. Banco `lkd`, coleção `products`, documento IDÊNTICO ao dos posts 1 e 2:
```
{ _id: ObjectId, name: string, sku: string, price: decimal128, stock: int32, createdAt: date (UTC) }
```
- Java: `@Document("products")`, `@Id String id`, `BigDecimal price` com `@Field(targetType = FieldType.DECIMAL128)`, `Instant createdAt`; sem `_class` (`MappingMongoConverter.setTypeMapper(new DefaultMongoTypeMapper(null))`).
- .NET: `[BsonId][BsonRepresentation(BsonType.ObjectId)] string Id`, `[BsonRepresentation(BsonType.Decimal128)] decimal Price`, `DateTime CreatedAt` (UTC), camelCase, `[BsonIgnoreExtraElements]`.
- `createdAt` truncado em milissegundos na criação. JSON: `"createdAt": "2026-12-11T12:00:00.123Z"` (sempre terminando em `Z`).
- **Escala do decimal preservada**: `price` enviado como `199.90` volta como `199.90` (não `199.9`) nos GETs. Jackson
  escreve `BigDecimal` com a escala original; `decimal` do .NET também guarda a escala; o Decimal128 do Mongo
  guarda o expoente. O smoke confere o texto cru `"price":199.90`. Se algum lado perder a escala, documentar no
  validacao-*.md (é conteúdo) e ajustar.

JSON do produto (camelCase, igual nos dois; `ProductResponse`):
```
{ "id": "665f...", "name": "Teclado", "sku": "KB-001", "price": 199.90, "stock": 10, "createdAt": "..." }
```

## Arquitetura (MVC + Repository)
```
ProductController ─> ProductService ─> ProductRepository (interface do domínio) ─> MongoProductRepository
JsonController    ─> ShowcaseService (dados fixos, sem Mongo) / ShippingService
```
- Java: pacote base `br.com.leaosomogyi.lkd.serializacaojson`; pacotes `controller`, `service`, `repository`, `domain`,
  `dto`, `json` (views, mix-in, configuração do `JsonMapper`), `shipping` (tipos polimórficos), `vendor` (a classe
  "de terceiro" `VendorInfo`, SEM anotações Jackson), `web` (api key, correlation id, advice), `config`.
- .NET: namespace raiz `Lkd.SerializacaoJson.Api`; pastas `Controllers`, `Services`, `Repositories`, `Domain`, `Dtos`,
  `Json` (views, modifiers, options), `Shipping`, `Vendor` (`VendorInfo` SEM atributos de JSON), `Web`, `Configuration`.
  Solution `Lkd.SerializacaoJson.sln`, testes em `tests/Lkd.SerializacaoJson.Tests`.
- Java: `ProductRepository` é interface do domínio (como no post 2) implementada por `MongoProductRepository` com
  **`MongoTemplate`** (precisa de `stream(...)` com `limit`). .NET: `IProductRepository` + `MongoProductRepository`.
- `IMongoClient` singleton, repository e services scoped (.NET); singletons no Spring.

Interface do repository (mesmas operações nos dois):

| Operação | Java | .NET |
|---|---|---|
| listar | `List<Product> findAll()` | `Task<IReadOnlyList<Product>> GetAllAsync(ct)` |
| por id | `Optional<Product> findById(String id)` | `Task<Product?> GetByIdAsync(string id, ct)` |
| inserir | `Product insert(Product p)` | `Task<Product> AddAsync(Product p, ct)` |
| atualizar | `boolean update(Product p)` | `Task<bool> UpdateAsync(Product p, ct)` |
| apagar | `boolean deleteById(String id)` | `Task<bool> DeleteAsync(string id, ct)` |
| **stream** | `Stream<Product> stream(int limit)` (ordenado por `_id` asc; quem chama FECHA o stream) | `IAsyncEnumerable<Product> StreamAsync(int limit, [EnumeratorCancellation] ct)` (ordenado por `_id` asc) |

Id inválido (não ObjectId) → tratado como inexistente (404), sem exceção.

**.NET, `StreamAsync`:** escrever o iterador à mão com o cursor do driver (evita a ambiguidade
`System.Linq.AsyncEnumerable` x driver do .NET 10, lição do post 1):
```csharp
using var cursor = await _collection.Find(FilterDefinition<Product>.Empty)
    .SortBy(p => p.Id).Limit(limit).ToCursorAsync(ct);
while (await cursor.MoveNextAsync(ct))
    foreach (var p in cursor.Current) yield return p;
```

## Endpoints

| Método | Rota | Auth | Resposta |
|---|---|---|---|
| GET | /health | não | 200 `{"status":"UP","stack":"spring-boot-4"}` / `"aspnetcore-10"` |
| GET | /api/products | não | 200 lista (`ProductResponse[]`) |
| GET | /api/products/summary?limit=N | não | 200 lista com a **view Summary** (`[{id,name,price}]`) — peça 4 |
| GET | /api/products/stream?limit=N | não | 200 lista completa (`ProductResponse[]`) escrita em **streaming** — peça 5 |
| GET | /api/products/{id} | não | 200 / 404 ProblemDetails |
| POST | /api/products | X-Api-Key | 201 + Location / 400 / 401 |
| PUT | /api/products/{id} | X-Api-Key | 200 / 400 / 404 / 401 |
| DELETE | /api/products/{id} | X-Api-Key | 204 / 404 / 401 |
| GET | /api/json/showcase | não | 200 objeto fixo — peça 1 |
| POST | /api/json/shipping/quote | não | 200 cotação / 400 "Invalid JSON" — peça 2 |

- `limit` (summary e stream): opcional, padrão 100, **limitado ao intervalo [1, 1000]** (valor fora do intervalo é
  ajustado, não dá erro; não numérico → 400 de validação padrão de cada stack, não testado). Ordem por `_id` asc.
- As rotas literais `summary` e `stream` têm prioridade sobre `{id}` nas duas stacks (conferir com teste).

### CRUD, validação, API key, correlation id e ProblemDetails (igual aos posts 1 e 2, versão enxuta)
- Validação: name obrigatório, sku obrigatório, price > 0, stock >= 0 → 400 ProblemDetails com `errors`
  em camelCase. Mensagens EXATAS: `"name is required"`, `"sku is required"`, `"price is required"`,
  `"price must be greater than 0"`, `"stock is required"`, `"stock must be greater than or equal to 0"`.
  Title `"One or more validation errors occurred."`, detail `"See the 'errors' field for details."`.
  .NET: `SystemTextJsonValidationMetadataProvider` para as chaves camelCase.
- API key: header `X-Api-Key`, config `app.api-key` / `App:ApiKey` (default `lkd-demo-key`), comparação em tempo
  constante. Java: `HandlerInterceptor` em `/api/products/**` só em POST/PUT/DELETE. .NET: action filter + `[RequireApiKey]`
  nas actions de escrita (copiar do post 2). 401: title `"Unauthorized"`, detail `"Missing X-Api-Key header."` /
  `"Invalid X-Api-Key header."`.
- Correlation id (copiar do post 1, versão simples): lê `X-Correlation-Id`; se ausente ou fora de `^[A-Za-z0-9._-]{1,64}$`,
  gera UUID/GUID. Volta no header `X-Correlation-Id` de TODA resposta e na extension `correlationId` de todo ProblemDetails.
  Java: `OncePerRequestFilter` + MDC. .NET: middleware + `BeginScope` + `HttpContext.Items`/`TraceIdentifier`.
- 404: title `"Product not found"`, detail `"Product '<id>' was not found."`.
- 500 genérico: title `"Internal Server Error"`, detail `"An unexpected error occurred."` (sem stack trace).
- `type` rfc9110 (15.5.1 para 400, 15.5.2 para 401, 15.5.5 para 404, 15.6.1 para 500), `title`, `status`, `detail`, `instance`, `correlationId`.
- **Diferença intencional mantida dos posts anteriores:** POST sem chave + corpo inválido → Java 401, .NET 400. Não "consertar". O smoke não cobre.

### Configuração global do serializador (vale para TODA a API, nos dois lados)
| Comportamento | Java (Jackson 3 + Boot 4) | .NET (STJ, `AddControllers().AddJsonOptions(...)`) |
|---|---|---|
| camelCase | padrão (nomes dos campos/componentes já são camelCase) | padrão do `JsonSerializerDefaults.Web` |
| `null` omitido na saída | `spring.jackson.default-property-inclusion: non_null` (se a propriedade não existir no Boot 4, `JsonMapperBuilderCustomizer` com `changeDefaultPropertyInclusion`) | `DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull` |
| enum como string `UPPER_SNAKE` | padrão do Jackson (nome da constante: `LOW_STOCK`) | `Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.SnakeCaseUpper))` com o enum C# em PascalCase (`LowStock`) — **sem isso sai `1`** |
| acentos sem escape (`mecânico`, não `mecânico`) | padrão do Jackson (UTF-8 cru) | `Encoder = JavaScriptEncoder.Create(UnicodeRanges.All)` (o padrão do STJ escapa tudo fora do ASCII; mesmo assim ele continua escapando `<`, `>`, `&`, `'`, `+`: citar no README; NÃO usar `UnsafeRelaxedJsonEscaping` e explicar por quê) |
| datas | `Instant` → ISO-8601 UTC com `Z`; `LocalDate` → `"2026-12-11"` (padrão do Jackson 3: `WRITE_DATES_AS_TIMESTAMPS` desligado, java.time embutido, sem módulo JSR-310) | `DateTime` UTC → `...Z`; `DateOnly` → `"2026-12-11"` (nativo desde o .NET 7) |
| propriedade desconhecida no request | **erro** (peça 3): `spring.jackson.deserialization.fail-on-unknown-properties: true` (no Jackson 3 vem DESLIGADO por padrão — correção pós-CI: a premissa "o Boot desliga, o Jackson puro liga" era do Jackson 2) | **erro**: `UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow` |
| propriedade duplicada no request | **erro** (peça 3): `StreamReadFeature.STRICT_DUPLICATE_DETECTION` (via `JsonMapperBuilderCustomizer` ou propriedade do Boot, se existir) | **erro**: `AllowDuplicateProperties = false` (**novo no .NET 10**) |
| discriminador fora de ordem | aceito por padrão (o Jackson bufferiza) | `AllowOutOfOrderMetadataProperties = true` (.NET 9+) |
| mix-in / views | `@JacksonMixin`, `@JsonView` (peça 4) | modifiers à mão (peça 4) |

- Java: prefira **propriedades do `application.yml`** quando existirem (é conteúdo: "no Spring, metade disso é YAML"),
  e uma `@Configuration` `JsonConfig` com **um** `JsonMapperBuilderCustomizer` (pacote
  `org.springframework.boot.jackson.autoconfigure` no Boot 4; conferir) para o resto. Comentar cada linha.
- .NET: tudo num extension method `Configuration/JsonConfiguration.cs` (`AddLkdJson(this IMvcBuilder)`), comentado
  linha a linha, chamado como `builder.Services.AddControllers().AddLkdJson();`. Citar no README o preset
  `JsonSerializerOptions.Strict` do .NET 10 (`AllowDuplicateProperties=false`, `UnmappedMemberHandling=Disallow`,
  `PropertyNameCaseInsensitive=false`, `RespectNullableAnnotations=true`, `RespectRequiredConstructorParameters=true`)
  e por que NÃO dá para atribuí-lo direto ao MVC (é uma instância congelada; copiam-se as opções que interessam).
  NÃO ligar `RespectNullableAnnotations` (mudaria o 400 de validação do `name: null` para "Invalid JSON"); só citar.
- `PropertyNameCaseInsensitive`: o `JsonSerializerDefaults.Web` do .NET aceita `"NAME"` no request; o Jackson não.
  NÃO alinhar (diferença real, vai para "Pegadinhas"); o smoke não cobre.

### Peça 1 — Defaults: `GET /api/json/showcase` (determinístico, sem Mongo)
Resposta (o smoke compara com este JSON exato por igualdade semântica do `jq`, e confere trechos no texto cru):
```json
{
  "id": "665f1c2e8a1b2c3d4e5f6a7b",
  "name": "Teclado mecânico",
  "sku": "KB-001",
  "price": 199.90,
  "availability": "LOW_STOCK",
  "createdAt": "2026-12-11T12:00:00.123Z",
  "releaseDate": "2026-12-11",
  "tags": ["periférico", "usb-c"],
  "dimensions": { "widthCm": 44.5, "heightCm": 3.8, "depthCm": 13.2 },
  "attributes": { "layout": "ABNT2", "switch": "brown" },
  "shipping": [
    { "type": "express", "days": 1, "fee": 29.90 },
    { "type": "pickup", "storeCode": "SP-01" }
  ],
  "supplier": { "name": "ACME Periféricos Ltda", "country": "BR" }
}
```
DTO `ShowcaseResponse` (record nos dois lados), nesta ordem de declaração:
`id` (String), `name`, `sku`, `price` (BigDecimal `new BigDecimal("199.90")` / decimal `199.90m`),
`discountPrice` (BigDecimal/`decimal?`, **sempre null → omitido**), `availability` (enum `Availability`:
`IN_STOCK`, `LOW_STOCK`, `OUT_OF_STOCK` / `InStock`, `LowStock`, `OutOfStock`), `createdAt` (Instant / DateTime UTC),
`releaseDate` (LocalDate / DateOnly), `tags` (List<String>), `dimensions` (record `Dimensions(double widthCm, double heightCm, double depthCm)`),
`attributes` (Map<String,String> — Java `LinkedHashMap` para ordem estável / .NET `Dictionary<string,string>`),
`shipping` (`List<ShippingOption>`, polimórfico, peça 2), `supplier` (`VendorInfo`, mix-in, peça 4).
- `VendorInfo` ("classe de terceiro", pacote/pasta `vendor`, SEM anotação de JSON): `legalName = "ACME Periféricos Ltda"`,
  `country = "BR"`, `internalCode = "ACME-7781"`. Java: classe final com construtor e getters `getLegalName()`,
  `getCountry()`, `getInternalCode()`. .NET: classe com `LegalName`, `Country`, `InternalCode` (get/init).
  Comentário: "finja que esta classe veio num .jar/.nupkg que você não pode alterar".
- Checagens do smoke no texto cru: `"name":"Teclado mecânico"` (sem escape), `"availability":"LOW_STOCK"`, ausência
  de `discountPrice`, ausência de `legalName`/`internalCode`, e `{"type":"express"` (discriminador como PRIMEIRA
  propriedade do objeto). Ambos devem servir JSON compacto (sem indentação) — é o padrão nas duas stacks.

### Peça 2 — Polimorfismo: `ShippingOption` e `POST /api/json/shipping/quote`
| | Java | .NET |
|---|---|---|
| Base | `sealed interface ShippingOption permits ExpressShipping, PickupShipping` com `@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, include = JsonTypeInfo.As.PROPERTY, property = "type")` e `@JsonSubTypes({@Type(value = ExpressShipping.class, name = "express"), @Type(value = PickupShipping.class, name = "pickup")})` | `[JsonPolymorphic(TypeDiscriminatorPropertyName = "type")]` + `[JsonDerivedType(typeof(ExpressShipping), "express")]` + `[JsonDerivedType(typeof(PickupShipping), "pickup")]` num `abstract record ShippingOption` |
| Subtipos | `record ExpressShipping(int days, BigDecimal fee)`, `record PickupShipping(String storeCode)` | `sealed record ExpressShipping(int Days, decimal Fee)`, `sealed record PickupShipping(string StoreCode)` |

Request: um `ShippingOption`. Resposta 200:
```json
{ "option": { "type": "express", "days": 2, "fee": 19.9 }, "summary": "express: 2 dia(s), frete 19.90" }
```
- `option`: o objeto lido, re-serializado (o campo é declarado com o tipo BASE para o discriminador sair).
- `summary`: express → `"express: <days> dia(s), frete <fee com 2 casas, ponto>"` (Java `fee.setScale(2, RoundingMode.HALF_UP).toPlainString()`,
  .NET `fee.ToString("0.00", CultureInfo.InvariantCulture)`); pickup → `"pickup: loja <storeCode>"`.
  Java: `switch` com pattern matching no sealed interface; .NET: `switch` expression por tipo.
- Discriminador **fora de ordem** (`{"days":2,"fee":19.9,"type":"express"}`) → 200 nos dois.
- Discriminador **desconhecido** (`"type":"drone"`) ou **ausente** → 400 "Invalid JSON" com `reason: "unknown-type"` (peça 3).
  **Pegadinha .NET:** sem discriminador, o STJ tenta instanciar a base abstrata e lança `NotSupportedException`
  (não `JsonException`), que o input formatter NÃO converte em erro de model state → viraria 500. Trate (ex.: no
  `IExceptionHandler`, `NotSupportedException` vinda da desserialização → 400 `unknown-type`) e cubra com teste.
- **Pegadinha .NET 10:** um subtipo com propriedade chamada `Type` conflita com o discriminador e o .NET 10 lança
  `InvalidOperationException` no primeiro uso (validação nova de nomes de metadados). Só README (não reproduzir no código).
  Jackson equivalente: `As.EXISTING_PROPERTY`. Só README.

### Peça 3 — Entrada estrita: 400 "Invalid JSON"
Vale para QUALQUER corpo JSON (POST/PUT de produtos e o quote). Resposta 400 ProblemDetails:
```json
{ "type": "https://tools.ietf.org/html/rfc9110#section-15.5.1", "title": "Invalid JSON", "status": 400,
  "detail": "The request body is not valid JSON for this endpoint.", "instance": "/api/products",
  "reason": "unknown-property", "property": "color", "correlationId": "..." }
```
- `reason` (obrigatório, valores fixos): `unknown-property` | `duplicate-property` | `unknown-type` | `malformed`.
- `property` (melhor esforço): nome da propriedade em `unknown-property`/`duplicate-property` quando der para extrair;
  ausente caso contrário. O smoke NÃO confere `property`; os testes conferem onde for confiável (documente onde não for).
- Precedência: corpo que é JSON válido mas viola o contrato → `unknown-property`/`duplicate-property`/`unknown-type`;
  JSON quebrado (`{"name":`) → `malformed`. Erros de **validação** (Bean Validation / DataAnnotations) continuam
  com o 400 de validação da série (title `"One or more validation errors occurred."`), não com este.
- Java: sobrescrever `handleHttpMessageNotReadable` no `@RestControllerAdvice` (que estende
  `ResponseEntityExceptionHandler`) e percorrer a cadeia de causas: `tools.jackson.databind.exc.UnrecognizedPropertyException`
  → `unknown-property` (`getPropertyName()`); `tools.jackson.databind.exc.InvalidTypeIdException` → `unknown-type`;
  `tools.jackson.core.exc.StreamReadException` cuja mensagem fala de duplicada (`Duplicate`) → `duplicate-property`
  (extrair o nome entre aspas por regex, se der); qualquer outra → `malformed`. Pacotes do Jackson 3: CONFIRA.
- .NET: `ConfigureApiBehaviorOptions(o => o.InvalidModelStateResponseFactory = ...)`: se algum erro do `ModelState`
  veio do input formatter (chave começando com `$`, ou o erro de "field is required" do parâmetro do corpo junto
  com um erro de JSON), classificar pela mensagem da exceção do STJ (`AllowInputFormatterExceptionMessages` é
  `true` por padrão): "could not be mapped" → `unknown-property`; "Duplicate"/"duplicate" → `duplicate-property`;
  "type discriminator" → `unknown-type`; resto → `malformed`. Senão, o 400 de validação normal. Isolar a
  classificação numa classe `Json/JsonErrorClassifier.cs` com testes unitários das mensagens reais (gere as mensagens
  nos testes chamando `JsonSerializer.Deserialize` com as mesmas options, não copie texto fixo).
  É conteúdo: "no Spring a exceção tem tipo; no .NET o erro chega como texto no ModelState".

### Peça 4 — JSON Views e mix-in (o lado "pronto" é o Spring)
**Views** — classes marcadoras `Views.Summary` e `Views.Detail extends Summary` (Java: interfaces aninhadas em
`json/Views.java`; .NET: `Json/Views.cs` com `public static class Views { public sealed class Summary; public sealed class Detail : Summary }`
ou interfaces). No `ProductResponse`: `id`, `name`, `price` em `Summary`; `sku`, `stock`, `createdAt` em `Detail`.
- `GET /api/products/summary?limit=N` → `[{"id":"...","name":"Teclado","price":199.90}]` (só essas 3 chaves).
- `GET /api/products`, `/api/products/{id}`, `/api/products/stream` → objeto completo (nenhuma view ativa = tudo).
- Java: `@JsonView(Views.Summary.class)` no método do controller; componentes do record `ProductResponse` anotados.
  Deixar explícito `spring.jackson.mapper.default-view-inclusion: false` (ou o equivalente no customizer) e
  comentar: com `true`, propriedades SEM `@JsonView` entram em qualquer view.
- .NET (à mão): `[JsonView(typeof(Views.Summary))]` (atributo da aplicação, `AttributeTargets.Property`) nas propriedades
  do `ProductResponse`; `[ProducesJsonView(typeof(Views.Summary))]` (action filter `IAsyncResultFilter` ou
  `IResultFilter`) troca o `ObjectResult` por `new JsonResult(value, optionsDaView)`. `optionsDaView` = cópia das
  opções do MVC (`IOptions<JsonOptions>`) com `TypeInfoResolver = baseResolver.WithAddedModifier(modifier)`, onde o
  modifier remove de `JsonTypeInfo.Properties` as propriedades cujo `[JsonView]` não é atribuível à view pedida
  (propriedade sem atributo: SEMPRE excluída da view, igual ao `default-view-inclusion: false`). As opções ficam num
  cache por tipo de view (`ConcurrentDictionary<Type, JsonSerializerOptions>`): criar `JsonSerializerOptions` por
  requisição joga fora o cache de metadados do STJ (pegadinha de performance — comentário + README).
- OpenAPI: o springdoc entende `@JsonView` (gera schema da view); no .NET o documento mostra o `ProductResponse`
  inteiro (aceitável, documentar).

**Mix-in** (`supplier` do showcase):
- Java: `json/VendorInfoMixin.java`, `@JacksonMixin(VendorInfo.class) abstract class VendorInfoMixin { @JsonProperty("name") abstract String getLegalName(); @JsonIgnore abstract String getInternalCode(); }`.
  Plano B se `@JacksonMixin` não existir/não for detectado: `builder.addMixIn(VendorInfo.class, VendorInfoMixin.class)` no customizer, e documentar.
- .NET: `Json/VendorInfoContract.cs` com `static void Apply(JsonTypeInfo ti)`: se `ti.Type == typeof(VendorInfo)`, renomeia
  a propriedade `LegalName` para `"name"` e remove `InternalCode`. Registrado com
  `o.JsonSerializerOptions.TypeInfoResolver = (o.JsonSerializerOptions.TypeInfoResolver ?? new DefaultJsonTypeInfoResolver()).WithAddedModifier(VendorInfoContract.Apply)`.
  O resolver das views parte DESTE resolver (o mix-in continua valendo dentro de uma view).

### Peça 5 — Streaming: `GET /api/products/stream?limit=N` (o lado "pronto" é o .NET)
Mesmo corpo de `GET /api/products` (objetos completos, ordenados por `_id`, até `limit`), mas escrito item a item.
- .NET (pronto): `public IAsyncEnumerable<ProductResponse> Stream([FromQuery] int? limit, CancellationToken ct)` que
  faz `await foreach` no `StreamAsync` do repository e `yield return` do DTO (iterador à mão; nada de `Select` async).
  Comentário: o `SystemTextJsonOutputFormatter` serializa `IAsyncEnumerable<T>` sem bufferizar a lista inteira (desde o .NET 6)
  e o `await foreach` descarta o cursor do Mongo no fim ou se o cliente cair (`CancellationToken`).
- Java (à mão): `ResponseEntity<StreamingResponseBody>` com `Content-Type: application/json`; dentro:
  `try (Stream<Product> products = repository.stream(limit); JsonGenerator g = jsonMapper.createGenerator(out)) { g.writeStartArray(); products.forEach(p -> g.writePOJO(ProductResponse.from(p))); g.writeEndArray(); }`
  (injetar o `JsonMapper` do Boot para herdar a configuração global; conferir as assinaturas no Jackson 3).
  `MongoTemplate.stream(new Query().with(Sort.by("_id")).limit(limit), Product.class)` devolve um `Stream` que
  segura um cursor: **sem o try-with-resources o cursor vaza** (comentário + README). Comentar também que o
  `StreamingResponseBody` roda numa thread do executor async do MVC (MDC/correlation id não vão junto; erro depois
  do primeiro byte não vira ProblemDetails, nos dois lados).
  Por que não devolver `Stream<ProductResponse>` direto do controller: o Jackson até serializa, mas ninguém fecha o
  stream (cursor aberto) — explicar no README.
- Testes: Java com MockMvc (`asyncDispatch` para o `StreamingResponseBody`); .NET com `WebApplicationFactory`
  e o repository em memória (que também implementa `StreamAsync`).

## Swagger / OpenAPI
Padrão da série: `orquestracao/_padrao/swagger.md` (UI em `/swagger`, JSON em `/openapi/v1.json`, esquema `ApiKey`
só nas operações de escrita, exemplos `Teclado`/`KB-001`/`199.90`/`10`). Lições dos posts 1 e 2 que JÁ devem vir aplicadas:
- Java: `@ApiResponse(responseCode = "201", useReturnTypeSchema = true)` no POST, `@ApiResponse(responseCode = "204")`
  no DELETE, `springdoc.default-produces-media-type: application/json`. Testes de OpenAPI com `@SpringBootTest` +
  `@AutoConfigureMockMvc` (o slice `@WebMvcTest` não carrega o springdoc). O `/stream` (que devolve
  `StreamingResponseBody`) precisa de `@ApiResponse(content = @Content(array = @ArraySchema(schema = @Schema(implementation = ProductResponse.class))))`.
- .NET: copiar `Configuration/OpenApiExtensions.cs` do post 2 (requisito de segurança com `context.Document`, schema
  transformer de números, `[ProducesResponseType]` 201/204, só `application/json`, `Examples` em vez de `Example`).
- Polimorfismo no documento: springdoc gera `oneOf` + `discriminator` a partir do `@JsonSubTypes`; o
  `Microsoft.AspNetCore.OpenApi` gera a partir do `[JsonPolymorphic]`. O smoke só exige que `/api/json/shipping/quote` exista no documento.

## Configuração
- Mongo: Java `spring.mongodb.uri=${MONGODB_URI:mongodb://localhost:27017/lkd}` (Boot 4: `spring.mongodb.*`).
  .NET: `ConnectionStrings:MongoDb` (env `ConnectionStrings__MongoDb`), `Mongo:Database=lkd`.
- API key: Java `app.api-key=${APP_API_KEY:lkd-demo-key}`; .NET `App:ApiKey` (env `App__ApiKey`).
- Porta interna 8080 nos dois containers. Externas: Java 8081, .NET 8082.
- Logs com o correlation id (Java `%X{correlationId}`; .NET `BeginScope` + `IncludeScopes`).

## Docker
Igual ao post 2 (copiar e trocar nomes): multi-stage, usuário não-root, `.dockerignore`, compose com `mongo:8` +
healthcheck + volume, app com `cpus: "2"` e `mem_limit: 1g`, serviço `k6` (`grafana/k6:latest`) no profile `perf`,
`user: root`, envs `BASE_URL=http://app:8080`, `API_KEY`, `STACK` (`spring-boot-4` | `aspnetcore-10`), `RESULTS_DIR=/perf/results`,
volume `./perf:/perf`. Nome do projeto compose = nome do repo. Imagem `lkd-serializacao-json-3-<stack>:local`.
Containers `lkd-json-java-mongo`/`lkd-json-java-app` e `lkd-json-net-mongo`/`lkd-json-net-app` (se o repo de referência nomear containers).
O Docker build NÃO roda testes.

## CI (`.github/workflows/ci.yml`)
Copiar do post 2 (`../lkd-injecao-dependencia-2-<stack>/.github/workflows/ci.yml`) e trocar só o necessário (no .NET:
`Lkd.SerializacaoJson.sln`). Jobs `build-test` e `docker-smoke` (sobe `mongo app` com `--wait`, roda `scripts/smoke.sh`
na porta do lado, imprime 3 documentos do Mongo, logs do app, `down -v`). Gatilhos: push em `main`, `feat/**`, `ci/**`,
PR e `workflow_dispatch`. **Novidade:** o smoke deixa UM produto gravado (o de `sku` `KB-KEEP`) para o passo
"Documento gravado no Mongo" mostrar o formato real (lição do post 2, que imprimia `[]`).

## scripts/smoke.sh — IDÊNTICO nos dois repos (byte a byte; copiar exatamente este conteúdo)
```bash
#!/usr/bin/env bash
# Smoke test do contrato HTTP — IDÊNTICO nos repos -java e -net.
# Uso: BASE_URL=http://localhost:8081 ./scripts/smoke.sh
set -euo pipefail
BASE_URL="${BASE_URL:-http://localhost:8080}"
API_KEY="${API_KEY:-lkd-demo-key}"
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

# --- Peça 1: defaults e configuração global (showcase determinístico) ----------
expected='{"id":"665f1c2e8a1b2c3d4e5f6a7b","name":"Teclado mecânico","sku":"KB-001","price":199.90,"availability":"LOW_STOCK","createdAt":"2026-12-11T12:00:00.123Z","releaseDate":"2026-12-11","tags":["periférico","usb-c"],"dimensions":{"widthCm":44.5,"heightCm":3.8,"depthCm":13.2},"attributes":{"layout":"ABNT2","switch":"brown"},"shipping":[{"type":"express","days":1,"fee":29.90},{"type":"pickup","storeCode":"SP-01"}],"supplier":{"name":"ACME Periféricos Ltda","country":"BR"}}'
code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -H 'X-Correlation-Id: smoke-123' "$BASE_URL/api/json/showcase")
[ "$code" = 200 ] || fail "showcase devolveu $code"
grep -qi '^content-type: application/json' "$hdr" || fail "showcase sem Content-Type application/json"
grep -qi '^x-correlation-id: smoke-123' "$hdr" || fail "correlation id não voltou no header"
jq -e --argjson exp "$expected" '. == $exp' "$body" >/dev/null || fail "showcase diferente do contrato: $(cat "$body")"
grep -q '"name":"Teclado mecânico"' "$body" || fail "acentos escapados no showcase: $(cat "$body")"
grep -q '"availability":"LOW_STOCK"' "$body" || fail "enum não saiu como string: $(cat "$body")"
grep -q 'discountPrice' "$body" && fail "campo null não foi omitido (discountPrice): $(cat "$body")"
grep -q 'legalName\|internalCode' "$body" && fail "mix-in não aplicado no supplier: $(cat "$body")"
grep -q '{"type":"express"' "$body" || fail "discriminador não é a primeira propriedade: $(cat "$body")"
ok "showcase igual ao contrato (acentos, enum, null omitido, datas, mix-in, polimorfismo)"

# --- Peça 2: polimorfismo ----------------------------------------------------------
quote() { curl -s -o "$body" -w '%{http_code}' -X POST -H "$ct" -d "$1" "$BASE_URL/api/json/shipping/quote"; }
code=$(quote '{"type":"express","days":1,"fee":29.90}')
[ "$code" = 200 ] || fail "quote express devolveu $code: $(cat "$body")"
jq -e '.option.type == "express" and .summary == "express: 1 dia(s), frete 29.90"' "$body" >/dev/null || fail "quote express inesperado: $(cat "$body")"
ok "quote express -> $(jq -c . "$body")"

code=$(quote '{"days":2,"fee":19.9,"type":"express"}')
[ "$code" = 200 ] || fail "quote com discriminador fora de ordem devolveu $code: $(cat "$body")"
jq -e '.summary == "express: 2 dia(s), frete 19.90"' "$body" >/dev/null || fail "quote fora de ordem inesperado: $(cat "$body")"
grep -q '"option":{"type":"express"' "$body" || fail "discriminador não saiu primeiro na resposta: $(cat "$body")"
ok "discriminador fora de ordem aceito"

code=$(quote '{"type":"pickup","storeCode":"SP-01"}')
[ "$code" = 200 ] || fail "quote pickup devolveu $code: $(cat "$body")"
jq -e '.option.type == "pickup" and .summary == "pickup: loja SP-01"' "$body" >/dev/null || fail "quote pickup inesperado: $(cat "$body")"
ok "quote pickup"

code=$(quote '{"type":"drone","days":1}')
[ "$code" = 400 ] || fail "tipo desconhecido devolveu $code (esperado 400): $(cat "$body")"
jq -e '.title == "Invalid JSON" and .reason == "unknown-type" and (.correlationId | length > 0)' "$body" >/dev/null || fail "400 de tipo desconhecido inesperado: $(cat "$body")"
ok "tipo desconhecido -> 400 unknown-type"

# --- CRUD + API key + validação ------------------------------------------------------
payload='{"name":"Teclado","sku":"KB-001","price":199.90,"stock":10}'
code=$(curl -s -o "$body" -w '%{http_code}' -X POST -H "$ct" -d "$payload" "$BASE_URL/api/products")
[ "$code" = 401 ] || fail "POST sem api key devolveu $code (esperado 401)"
ok "POST sem api key -> 401"

code=$(curl -s -o "$body" -w '%{http_code}' -X POST -H "$ct" -H "X-Api-Key: $API_KEY" -d '{"name":"","sku":"","price":0,"stock":-1}' "$BASE_URL/api/products")
[ "$code" = 400 ] || fail "POST inválido devolveu $code (esperado 400)"
jq -e '.errors.name and .errors.price and .errors.stock' "$body" >/dev/null || fail "400 sem errors camelCase: $(cat "$body")"
ok "POST inválido -> 400 com errors"

# --- Peça 3: entrada estrita ---------------------------------------------------------
post() { curl -s -o "$body" -w '%{http_code}' -X POST -H "$ct" -H "X-Api-Key: $API_KEY" -d "$1" "$BASE_URL/api/products"; }
code=$(post '{"name":"Teclado","sku":"KB-001","price":199.90,"stock":10,"color":"preto"}')
[ "$code" = 400 ] || fail "propriedade desconhecida devolveu $code (esperado 400): $(cat "$body")"
jq -e '.title == "Invalid JSON" and .reason == "unknown-property" and (.correlationId | length > 0)' "$body" >/dev/null || fail "400 de propriedade desconhecida inesperado: $(cat "$body")"
ok "propriedade desconhecida -> 400 unknown-property"

code=$(post '{"name":"Teclado","name":"Mouse","sku":"KB-001","price":199.90,"stock":10}')
[ "$code" = 400 ] || fail "propriedade duplicada devolveu $code (esperado 400): $(cat "$body")"
jq -e '.title == "Invalid JSON" and .reason == "duplicate-property"' "$body" >/dev/null || fail "400 de propriedade duplicada inesperado: $(cat "$body")"
ok "propriedade duplicada -> 400 duplicate-property"

code=$(post '{"name":')
[ "$code" = 400 ] || fail "JSON quebrado devolveu $code (esperado 400): $(cat "$body")"
jq -e '.title == "Invalid JSON" and .reason == "malformed"' "$body" >/dev/null || fail "400 de JSON quebrado inesperado: $(cat "$body")"
ok "JSON quebrado -> 400 malformed"

code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -X POST -H "$ct" -H "X-Api-Key: $API_KEY" -d "$payload" "$BASE_URL/api/products")
[ "$code" = 201 ] || fail "POST válido devolveu $code: $(cat "$body")"
grep -qi '^location:' "$hdr" || fail "201 sem header Location"
id=$(jq -r .id "$body")
ok "POST -> 201 (id $id)"

code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/$id")
[ "$code" = 200 ] || fail "GET por id devolveu $code"
jq -e '.name == "Teclado" and .stock == 10 and (.createdAt | endswith("Z"))' "$body" >/dev/null || fail "GET com formato inesperado: $(cat "$body")"
grep -q '"price":199.90' "$body" || fail "escala do decimal perdida (esperado 199.90): $(cat "$body")"
ok "GET por id -> 200 (price 199.90 com a escala preservada)"

code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/000000000000000000000000")
[ "$code" = 404 ] || fail "GET inexistente devolveu $code"
jq -e '.status == 404 and (.correlationId | length > 0)' "$body" >/dev/null || fail "404 não é ProblemDetails: $(cat "$body")"
ok "GET inexistente -> 404"

# --- Peça 4: JSON Views ----------------------------------------------------------------
code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/summary?limit=1000")
[ "$code" = 200 ] || fail "summary devolveu $code"
jq -e --arg id "$id" '[.[] | select(.id == $id)] | length == 1' "$body" >/dev/null || fail "summary sem o produto criado: $(cat "$body")"
jq -e 'all(.[]; keys == ["id","name","price"])' "$body" >/dev/null || fail "summary com campos fora da view: $(cat "$body")"
ok "summary (view) -> só id, name, price"

# --- Peça 5: streaming -------------------------------------------------------------------
code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/stream?limit=1000")
[ "$code" = 200 ] || fail "stream devolveu $code"
jq -e --arg id "$id" '[.[] | select(.id == $id and .stock == 10 and .sku == "KB-001")] | length == 1' "$body" >/dev/null || fail "stream sem o produto completo: $(cat "$body")"
jq -e 'all(.[]; keys == ["createdAt","id","name","price","sku","stock"])' "$body" >/dev/null || fail "stream com formato inesperado: $(cat "$body")"
code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/stream?limit=1")
[ "$code" = 200 ] || fail "stream?limit=1 devolveu $code"
jq -e 'length == 1' "$body" >/dev/null || fail "stream ignorou o limit: $(cat "$body")"
ok "stream -> array completo, limit respeitado"

code=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -H "X-Api-Key: $API_KEY" "$BASE_URL/api/products/$id")
[ "$code" = 204 ] || fail "DELETE devolveu $code"
ok "DELETE -> 204"

# Deixa um produto gravado para o CI mostrar o documento real no Mongo
code=$(post '{"name":"Teclado mecânico","sku":"KB-KEEP","price":199.90,"stock":10}')
[ "$code" = 201 ] || fail "POST do produto mantido devolveu $code: $(cat "$body")"
ok "produto KB-KEEP mantido para inspeção"

# --- Swagger ----------------------------------------------------------------------------
code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/openapi/v1.json")
[ "$code" = 200 ] || fail "openapi devolveu $code"
jq -e '.paths["/api/products"] and .paths["/api/json/shipping/quote"] and .components.securitySchemes.ApiKey' "$body" >/dev/null || fail "openapi sem as rotas ou sem esquema ApiKey"
ok "openapi"

code=$(curl -s -L -o /dev/null -w '%{http_code}' "$BASE_URL/swagger")
[ "$code" = 200 ] || fail "swagger ui devolveu $code"
ok "swagger ui"

echo "🎉 smoke test OK em $BASE_URL"
```
Notas: `jq` compara números como double (`199.90 == 199.9`), por isso a escala é conferida com `grep` no texto
cru. `grep -q ... && fail` não dispara o `set -e` (lista `&&`). `chmod +x` no arquivo (`git update-index --chmod=+x`).

## perf/load.js — IDÊNTICO nos dois repos (byte a byte; copiar exatamente)
O objetivo é medir o **custo da serialização e desserialização** por requisição: um objeto simples (produto por id),
um objeto rico sem banco (showcase: enum, datas, mapa, polimorfismo, mix-in), uma **desserialização polimórfica**
(quote, metade com discriminador fora de ordem) e um **array escrito em streaming** (50 produtos). NÃO é benchmark definitivo.
```javascript
// k6 - custo da serialização JSON por requisição
// -----------------------------------------------------------------------------
// Script IDÊNTICO nos repos lkd-serializacao-json-3-java e lkd-serializacao-json-3-net.
// Só muda o ambiente (variáveis):
//   BASE_URL    URL do app            (default http://localhost:8080)
//   API_KEY     chave para o setup    (default lkd-demo-key)
//   STACK       nome do arquivo final (default: o "stack" devolvido por /health)
//   RESULTS_DIR pasta do summary JSON (default perf/results)
//
// Objetivo: medir o CUSTO DA SERIALIZAÇÃO (objeto simples, objeto rico, leitura
// polimórfica e array em streaming), NÃO fazer um benchmark definitivo.
// -----------------------------------------------------------------------------
import http from 'k6/http';
import { check, sleep } from 'k6';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const API_KEY = __ENV.API_KEY || 'lkd-demo-key';
const RESULTS_DIR = (__ENV.RESULTS_DIR || 'perf/results').replace(/\/$/, '');
const PRODUCTS = 50;
const QUOTES = [
  '{"type":"express","days":1,"fee":29.90}',
  '{"days":3,"fee":9.90,"type":"express"}',
  '{"type":"pickup","storeCode":"SP-01"}',
  '{"storeCode":"RJ-02","type":"pickup"}',
];

export const options = {
  setupTimeout: '120s',
  scenarios: {
    json: {
      executor: 'constant-vus',
      vus: 50,
      duration: '30s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{endpoint:get-product}': ['p(95)<250'],
    'http_req_duration{endpoint:showcase}': ['p(95)<250'],
    'http_req_duration{endpoint:quote}': ['p(95)<250'],
    'http_req_duration{endpoint:stream}': ['p(95)<500'],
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

  const ids = [];
  const runId = Date.now();
  for (let i = 0; i < PRODUCTS; i++) {
    const payload = JSON.stringify({
      name: `Produto k6 ${i}`,
      sku: `K6-${runId}-${i}`,
      price: Number((10 + i * 1.5).toFixed(2)),
      stock: 100 + i,
    });
    const res = http.post(`${BASE_URL}/api/products`, payload, {
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': API_KEY },
      tags: { endpoint: 'setup' },
    });
    if (res.status !== 201) {
      throw new Error(`Falha ao criar produto (${res.status}): ${res.body}`);
    }
    ids.push(res.json('id'));
  }

  return { ids, stack };
}

export default function (data) {
  const id = data.ids[Math.floor(Math.random() * data.ids.length)];
  const quote = QUOTES[Math.floor(Math.random() * QUOTES.length)];

  const product = http.get(`${BASE_URL}/api/products/${id}`, {
    tags: { endpoint: 'get-product', name: 'GET /api/products/{id}' },
  });
  check(product, {
    'product 200': (r) => r.status === 200,
  });

  const showcase = http.get(`${BASE_URL}/api/json/showcase`, {
    tags: { endpoint: 'showcase', name: 'GET /api/json/showcase' },
  });
  check(showcase, {
    'showcase 200': (r) => r.status === 200,
  });

  const quoted = http.post(`${BASE_URL}/api/json/shipping/quote`, quote, {
    headers: { 'Content-Type': 'application/json' },
    tags: { endpoint: 'quote', name: 'POST /api/json/shipping/quote' },
  });
  check(quoted, {
    'quote 200': (r) => r.status === 200,
  });

  const stream = http.get(`${BASE_URL}/api/products/stream?limit=${PRODUCTS}`, {
    tags: { endpoint: 'stream', name: 'GET /api/products/stream' },
  });
  check(stream, {
    'stream 200': (r) => r.status === 200,
    'stream has all products': (r) => r.status === 200 && r.json('#') === PRODUCTS,
  });
}

export function handleSummary(data) {
  const stack = __ENV.STACK || (data.setup_data && data.setup_data.stack) || 'unknown';
  return {
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
    [`${RESULTS_DIR}/summary-${stack}.json`]: JSON.stringify(data, null, 2),
  };
}
```
Criar `perf/results/.gitkeep`. Nota: o k6 roda com o banco zerado (`down -v` entre rodadas), então o
`stream?limit=50` devolve exatamente os 50 produtos do setup.

## Testes
- Java: JUnit 5. `@WebMvcTest` (pacote `org.springframework.boot.webmvc.test.autoconfigure`, starter
  `spring-boot-starter-webmvc-test`) para controllers com `@MockitoBean` do service/repository. **Atenção:** o slice
  `@WebMvcTest` carrega a auto-configuração do Jackson, mas confira se carrega `@JacksonMixin` e o seu
  `JsonMapperBuilderCustomizer` (`@Configuration` comum NÃO entra no slice: use `@Import(JsonConfig.class)`).
  `@SpringBootTest` + `@AutoConfigureMockMvc` sem Mongo (repository de teste em memória com o nome
  `mongoProductRepository`, como no post 2) para: showcase igual ao contrato (comparar com `JSONAssert`/`JsonPath`
  e conferir o texto cru `"name":"Teclado mecânico"`), quote (express, pickup, fora de ordem, tipo desconhecido,
  tipo ausente), entrada estrita (unknown/duplicate/malformed com `reason`), summary (só 3 chaves), stream
  (`asyncDispatch`, limit), escala `199.90` no GET por id, OpenAPI. Mais um teste unitário do `JsonMapper` injetado
  (sem MVC) provando os defaults do Jackson 3 que o post cita (`Instant` como ISO e não timestamp, enum por nome).
  Surefire com `-XX:+EnableDynamicAgentLoading`.
- .NET: xUnit + `WebApplicationFactory<Program>` com o repository Mongo substituído por um fake em memória
  (`InMemoryProductRepository`, com `StreamAsync`). Testes equivalentes aos do Java, mais: testes unitários do
  `JsonErrorClassifier` com mensagens geradas pelo próprio STJ; teste provando que, SEM o `JsonStringEnumConverter`,
  o enum sai como número (`JsonSerializer.Serialize` com options padrão) e, SEM o encoder, o acento sai escapado
  (`â`) — os dois "padrões" que o post cita; teste do cache das options por view (mesma instância em duas
  requisições); teste de que um `IMongoClient` não é necessário para subir a factory.
- Nenhum teste depende de Mongo real (o CI cobre o Mongo no job `docker-smoke`).
- Testes em série no .NET (`DisableTestParallelization`) se houver estado estático.

## README (CAPRICHADO, pt-BR) — mesma estrutura dos posts 1 e 2
1. Título + badges (Java 25 / Spring Boot 4.2 / Jackson 3 ou .NET 10 / ASP.NET Core 10 / System.Text.Json) + parágrafo
   da série, link do repo irmão (`https://github.com/LeaoSomogyi/lkd-serializacao-json-3-net|java`) e do central
   (`https://github.com/LeaoSomogyi/lkd-java-vs-net-posts`).
2. O que este repo demonstra (as 5 peças em bullets).
3. Arquitetura: Mermaid das camadas + Mermaid `sequenceDiagram` do `/api/products/stream` (cursor → serializador → resposta,
   mostrando onde o cursor é fechado).
4. Como rodar (só Docker): `docker compose up --build`, curls de TODOS os endpoints (showcase, quote com os 4 casos,
   POST com propriedade desconhecida/duplicada/JSON quebrado, summary, stream, POST sem api key → 401) e o link do
   Swagger com o passo-a-passo Authorize → `lkd-demo-key` → POST.
5. Tour pelo código: tabela "peça → arquivo → o que faz" com links relativos.
6. **"A configuração inteira do serializador"**: a tabela da seção "Configuração global" acima, do seu lado, com o
   trecho de código/YAML. (É a seção que o artigo mais vai citar.)
7. Pegadinhas (ver lista abaixo, as do seu lado).
8. Lado a lado com a outra stack: tabela de equivalências (`JsonMapper` ↔ `JsonSerializerOptions`; `@JsonProperty` ↔
   `[JsonPropertyName]`; `@JsonIgnore` ↔ `[JsonIgnore]`; `@JsonInclude(NON_NULL)` ↔ `JsonIgnoreCondition.WhenWritingNull`;
   `@JsonTypeInfo`/`@JsonSubTypes` ↔ `[JsonPolymorphic]`/`[JsonDerivedType]`; `ValueSerializer`/`ValueDeserializer`
   (Jackson 3, ex-`JsonSerializer`/`JsonDeserializer`) ↔ `JsonConverter<T>`; `@JacksonComponent` ↔ `Converters.Add`;
   `@JacksonMixin` ↔ modifier de `IJsonTypeInfoResolver`; `@JsonView` ↔ (à mão); `StreamingResponseBody` ↔ `IAsyncEnumerable<T>`;
   `FAIL_ON_UNKNOWN_PROPERTIES` ↔ `UnmappedMemberHandling.Disallow`; `STRICT_DUPLICATE_DETECTION` ↔ `AllowDuplicateProperties=false`;
   `spring.jackson.*` ↔ `AddJsonOptions`; source generator do STJ ↔ (não há equivalente no Jackson; Blackbird/Afterburner
   são outra coisa)).
   Seções "O que o .NET não tem pronto (e tudo bem)" e "O que o Spring não tem pronto (e tudo bem)", conforme o item obrigatório.
9. "O que mudou no Jackson 3" (repo -java: `tools.jackson`, `JsonMapper` imutável via builder, exceções unchecked
   `JacksonException`, java.time embutido, datas ISO por padrão, `@JacksonComponent`/`@JacksonMixin` no Boot 4) e
   "O que mudou no System.Text.Json 9/10" (repo -net: `AllowDuplicateProperties`, `JsonSerializerOptions.Strict`,
   validação de nomes de metadados, `AllowOutOfOrderMetadataProperties`, `RespectNullableAnnotations`). Curtas, com link para a doc.
10. Testes: `mvn verify` / `dotnet test`.
11. Performance: como rodar o k6 e interpretar; seção "Resultados" com `_(preenchido após a validação local)_`.
12. Estrutura de pastas (tree). 13. Licença MIT (LICENSE, © 2026 Leão Somogyi). `.gitignore` adequado.

## Pegadinhas esperadas (incorporam as lições dos posts 1 e 2)
Java:
1. **Jackson 3 mudou de pacote**: `tools.jackson.databind`/`tools.jackson.core` para o core e o databind;
   anotações continuam em `com.fasterxml.jackson.annotation`. Misturar com `com.fasterxml.jackson.databind` (Jackson 2,
   ainda no classpath por alguma lib?) compila e não faz nada. Conferir `mvn dependency:tree` no README.
2. **`FAIL_ON_UNKNOWN_PROPERTIES` vem desligado no Jackson 3** (no Jackson 2 vinha ligado e o Boot desligava; corrigido depois do CI). A API estrita precisa ligar.
3. **`@JsonView` + `default-view-inclusion`**: com `true`, propriedades sem `@JsonView` entram em toda view.
4. **`@WebMvcTest` e configuração do Jackson**: o slice inclui `JacksonAutoConfiguration`, mas sua `@Configuration` só entra com `@Import`.
5. **`Stream` do `MongoTemplate` segura cursor**: sempre `try-with-resources`. `StreamingResponseBody` roda em outra
   thread (MDC vazio; erro depois do primeiro byte não vira ProblemDetails).
6. **Mensagem de duplicada** não tem exceção própria (é `StreamReadException`): a classificação depende do texto. Documentar.
7. `@ApiResponse` 201/204 (lição do post 1); `@MockBean` não existe (use `@MockitoBean`); springdoc 3.2.1 fixo.
8. **Escala do `BigDecimal`**: `199.90` sai `199.90`. Cuidado com `stripTrailingZeros()` e com `WRITE_BIGDECIMAL_AS_PLAIN`.

.NET:
1. **Acentos escapados por padrão** (`â`): `JavaScriptEncoder.Create(UnicodeRanges.All)`; `+`, `<`, `>`, `&`, `'` continuam escapados.
2. **Enum sai como número** sem `JsonStringEnumConverter`.
3. **`JsonSerializerOptions.Strict` é congelado**: não dá para atribuir às options do MVC; copiar as propriedades.
4. **Erro de JSON chega como TEXTO no `ModelState`** (o input formatter converte a `JsonException`): classificação por mensagem.
5. **Sem discriminador → `NotSupportedException`** (base abstrata), que vira 500 se não for tratada.
6. **Options por requisição matam o cache de metadados** do STJ (views): cachear por view.
7. **Modifier vale para o resolver inteiro**: o mix-in de `VendorInfo` precisa estar no resolver base que as views copiam.
8. Lições do post 1/2: `OpenApiSecuritySchemeReference` com `context.Document`, números `["integer","string"]`,
   `[ProducesResponseType]` 201/204, `Examples` em vez de `Example`, modelos em `Microsoft.OpenApi` (2.x), ambiguidade de
   `ToListAsync`/`FirstOrDefaultAsync` com o .NET 10 (chamar a extensão do driver explicitamente).
9. **`PropertyNameCaseInsensitive = true` no `JsonSerializerDefaults.Web`**: `{"NAME":"x"}` é aceito aqui e é
   propriedade desconhecida (400) no Java. Diferença real, documentar e NÃO alinhar.

Paridade (o orquestrador confere):
- `smoke.sh` e `load.js` byte a byte iguais (copiar desta spec).
- Showcase semanticamente igual e com os mesmos trechos crus; `option` do quote com o discriminador primeiro.
- Textos de erro, `type`s, `reason`, `correlationId` em todo ProblemDetails, header `X-Correlation-Id` em toda resposta.
- `/health` com `stack`. Summary com 3 chaves; stream com 6 chaves e o mesmo `limit`.
- Documento no Mongo idêntico ao dos posts 1 e 2 (sem `_class`, `price` Decimal128 com a escala, `stock` int32).

## Qualidade
O ambiente dos agentes NÃO acessa Maven Central nem NuGet: não dá para compilar localmente. O build, os testes, o
Docker e o smoke rodam no GitHub Actions. Então:
- Código conservador, APIs que existem nas versões alvo; revise imports, pacotes e assinaturas duas vezes
  (principalmente os pacotes do Jackson 3 e do Boot 4, e as propriedades do `System.Text.Json` do .NET 9/10).
- Deixe a lista de incertezas em `orquestracao/03-serializacao-json/validacao-<stack>.md` (o orquestrador completa com o que quebrou no CI).
- Nada de `git init`/push: o orquestrador cuida do git.

## Fontes das versões e novidades (consultadas em 10/12/2026)
- Spring Boot 4.2.0 (GA 19/11/2026): https://spring.io/blog/2026/11/19/spring-boot-4-2-0-available-now/ e https://docs.spring.io/spring-boot/4.2/appendix/dependency-versions/ (doc em 4.2.0; 4.2.1 só como SNAPSHOT)
- Jackson 3.1 (LTS, 3.1.0 de 23/02/2026; patch mais recente 3.1.8): https://github.com/FasterXML/jackson/wiki/Jackson-Release-3.1
- Migração para o Jackson 3: https://github.com/FasterXML/jackson/blob/main/jackson3/MIGRATING_TO_JACKSON_3.md
- Jackson 3 no Spring: https://spring.io/blog/2025/10/07/introducing-jackson-3-support-in-spring/
- springdoc 3.x para Boot 4: https://github.com/springdoc/springdoc-openapi (3.2.1 validada nos posts 1 e 2)
- .NET 10: atualizações de 10/11/2026 (10.0.15, https://support.microsoft.com/help/5135241) e de 08/12/2026
- Validação de nomes de propriedade no STJ (.NET 10): https://learn.microsoft.com/dotnet/core/compatibility/serialization/10/property-name-validation
- `JsonSerializerOptions.Strict` e `AllowDuplicateProperties`: https://duendesoftware.com/blog/20260430-harden-your-dotnet-json-deserialization
- MongoDB.Driver 3.14.1: https://www.nuget.org/packages/MongoDB.Driver
