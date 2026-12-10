# Post #3 — Serialização JSON (Jackson 3 x System.Text.Json)

| | |
|---|---|
| **Java** | [lkd-serializacao-json-3-java](https://github.com/LeaoSomogyi/lkd-serializacao-json-3-java) — Spring Boot 4.2 / Java 25 / Jackson 3 |
| **.NET** | [lkd-serializacao-json-3-net](https://github.com/LeaoSomogyi/lkd-serializacao-json-3-net) — ASP.NET Core 10 / System.Text.Json |
| **Swagger** | Java: http://localhost:8081/swagger · .NET: http://localhost:8082/swagger (Authorize → `lkd-demo-key`) |
| **Post** | [linkedin.md](linkedin.md) · carrossel: `carrossel.pdf` |
| **Status** | ✅ CI verde (build, testes, Docker, smoke test e Swagger) · ✅ validação local e k6 (10/12/2026) |

## O problema

Os dois serializadores nativos chegam ao **mesmo JSON**, mas por caminhos opostos:

- **Jackson 3 + Spring Boot 4:** um canivete suíço guiado por **anotações** (`@JsonView`, `@JsonTypeInfo`, mix-ins) e por
  **propriedades** do `application.yml`. Boa parte do que a API precisa já é o padrão.
- **System.Text.Json + ASP.NET Core 10:** **enxuto, rápido e conservador por padrão** (escapa acento, enum vira número,
  ignora campo desconhecido). O que falta você liga em `JsonSerializerOptions` ou escreve com *contract customization*
  (`IJsonTypeInfoResolver`).

Para comparar de forma justa, os dois repos expõem um endpoint **determinístico**, o `GET /api/json/showcase`, e o
smoke test (idêntico nos dois) exige o **mesmo JSON** dos dois lados, inclusive trechos do texto cru:

```json
{"id":"665f1c2e8a1b2c3d4e5f6a7b","name":"Teclado mecânico","sku":"KB-001","price":199.90,
 "availability":"LOW_STOCK","createdAt":"2026-12-11T12:00:00.123Z","releaseDate":"2026-12-11",
 "tags":["periférico","usb-c"],"dimensions":{"widthCm":44.5,"heightCm":3.8,"depthCm":13.2},
 "attributes":{"layout":"ABNT2","switch":"brown"},
 "shipping":[{"type":"express","days":1,"fee":29.90},{"type":"pickup","storeCode":"SP-01"}],
 "supplier":{"name":"ACME Periféricos Ltda","country":"BR"}}
```

## As 5 peças lado a lado

| Peça | Spring Boot 4.2 (Jackson 3) | ASP.NET Core 10 (System.Text.Json) |
|---|---|---|
| 1. Defaults e configuração global (`/api/json/showcase`) | quase tudo já é o padrão; o resto em `spring.jackson.*` | um extension method `AddLkdJson()` com 7 opções |
| 2. Polimorfismo (`POST /api/json/shipping/quote`) | `@JsonTypeInfo` + `@JsonSubTypes` num `sealed interface` | `[JsonPolymorphic]` + `[JsonDerivedType]` num `abstract record` + `AllowOutOfOrderMetadataProperties` |
| 3. Entrada estrita (400 `Invalid JSON` com `reason`) | `fail-on-unknown-properties` + `STRICT_DUPLICATE_DETECTION` | `UnmappedMemberHandling.Disallow` + `AllowDuplicateProperties = false` (**novo no .NET 10**) |
| 4. JSON Views + mix-in (`/api/products/summary`, `supplier`) | `@JsonView` e `@JacksonMixin`, prontos | **à mão**: atributo + modifier de resolver + filtro de resultado |
| 5. Streaming de array JSON (`/api/products/stream`) | **à mão**: `StreamingResponseBody` + `JsonGenerator` + `try-with-resources` | devolver `IAsyncEnumerable<T>`, pronto |

## A configuração inteira, dos dois lados

| Comportamento | Jackson 3 + Boot 4 | System.Text.Json (.NET 10) |
|---|---|---|
| acento sem escape (`mecânico`) | padrão | `Encoder = JavaScriptEncoder.Create(UnicodeRanges.All)` (sem isso: `mecânico`) |
| enum como string (`LOW_STOCK`) | padrão (nome da constante) | `JsonStringEnumConverter(JsonNamingPolicy.SnakeCaseUpper)` (sem isso: `1`) |
| `null` omitido | `default-property-inclusion: non_null` | `DefaultIgnoreCondition = WhenWritingNull` |
| datas ISO-8601 (`Instant`/`LocalDate` ↔ `DateTime`/`DateOnly`) | padrão no Jackson 3 (java.time embutido) | padrão |
| escala do decimal (`199.90` continua `199.90`) | padrão (`BigDecimal`) | padrão (`decimal`) |
| campo desconhecido → erro | `deserialization.fail-on-unknown-properties: true` | `UnmappedMemberHandling = Disallow` |
| campo duplicado → erro | `StreamReadFeature.STRICT_DUPLICATE_DETECTION` (customizer) | `AllowDuplicateProperties = false` |
| discriminador fora de ordem | padrão | `AllowOutOfOrderMetadataProperties = true` |

O placar de "linhas de configuração" diz muito sobre as filosofias: no Spring, metade é padrão e metade é YAML; no
.NET, é tudo explícito, num único lugar, em C#.

## O que um lado tem pronto e o outro precisa codar à mão

| Recurso | Tem pronto | No outro lado, à mão | Onde fica observável |
|---|---|---|---|
| **JSON Views** (o mesmo DTO, recortes por endpoint) | **Spring/Jackson:** `@JsonView(Views.Summary.class)` no DTO e no método do controller | **.NET:** atributo `[JsonView]` + modifier que esconde propriedades fora da view + filtro `[ProducesJsonView]` que troca o resultado por um `JsonResult` com opções da view, **cacheadas** (~150 linhas com comentários) | `GET /api/products/summary` → só `id`, `name`, `price` |
| **Mix-in** (anotar uma classe que não é sua) | **Spring Boot/Jackson:** `@JacksonMixin(VendorInfo.class)` | **.NET:** modifier no `DefaultJsonTypeInfoResolver` (`WithAddedModifier`) | `supplier` do showcase: `legalName` vira `name`, `internalCode` some |
| **Streaming de array JSON** direto do cursor do Mongo | **.NET:** a action devolve `IAsyncEnumerable<ProductResponse>` | **Spring:** `StreamingResponseBody` + `JsonGenerator` + `try-with-resources` no `Stream` do `MongoTemplate` | `GET /api/products/stream?limit=N` (mesmo corpo nos dois) |

Nenhum dos dois lados está "faltando" algo. O Jackson nasceu para modelar JSON de qualquer jeito, com anotação; o
System.Text.Json nasceu para ser rápido e seguro, e abriu o modelo de contrato para quem precisar ir além. Cada repo
tem uma seção **"O que o <stack> não tem pronto (e tudo bem)"**.

## Pegadinhas que só aparecem rodando

### 1. O Jackson 3 não é mais estrito com campo desconhecido

A spec deste post partia de uma premissa que todo mundo repete: "o Jackson falha em campo desconhecido, quem afrouxa
é o Spring Boot". O CI derrubou o teste que provava isso: **no Jackson 3, `FAIL_ON_UNKNOWN_PROPERTIES` vem desligado
por padrão**. Agora o Jackson puro e o System.Text.Json se comportam igual: aceitam calados. Quem quer API estrita
precisa ligar de propósito, nos dois lados.

### 2. No Spring, o erro tem tipo; no .NET, chega como texto

Para devolver o mesmo `reason` (`unknown-property`, `duplicate-property`, `unknown-type`, `malformed`):
- **Spring:** a `HttpMessageNotReadableException` carrega a exceção do Jackson (`UnrecognizedPropertyException`,
  `InvalidTypeIdException`). Só a duplicada vem genérica (`StreamReadException`) e é reconhecida pelo texto.
- **.NET:** o input formatter do MVC converte a `JsonException` em **mensagem** no `ModelState`, e a classificação é
  por texto. Os testes geram as mensagens com o próprio STJ, para não quebrar se a Microsoft mudar a frase.

### 3. Sem discriminador, o .NET devolveria 500

Um `{"days":1}` sem `"type"` faz o STJ tentar instanciar a base abstrata e lançar `NotSupportedException` (não
`JsonException`), que o MVC não trata como erro de entrada. Sem cuidado, vira **500**. O exception handler converte
em 400 `unknown-type`; no Jackson, é uma `InvalidTypeIdException` de entrada como outra qualquer.

### 4. O `Stream` do Spring Data segura um cursor

Devolver um `Stream<Product>` do controller "funciona": o Jackson serializa. Mas ninguém fecha o stream e o cursor
fica aberto no Mongo. A versão correta abre o stream dentro do `StreamingResponseBody`, com `try-with-resources`. E
fechar o `JsonGenerator` fecharia o stream da resposta, que é do MVC: o repo usa uma casca que transforma `close()` em
`flush()`. No .NET, o `await foreach` descarta o cursor no fim, no erro ou quando o cliente cai.

### 5. Opções por requisição matam o cache do System.Text.Json

Cada `JsonSerializerOptions` guarda o cache de metadados dos tipos. Criar opções novas a cada requisição (tentação
óbvia ao implementar views à mão) joga esse cache fora. O repo cacheia uma instância por view, e um teste confere que
duas requisições usam a mesma.

### 6. `"NAME"` passa no .NET e dá 400 no Java

O `JsonSerializerDefaults.Web` do ASP.NET Core lê propriedades sem diferenciar maiúsculas. O Jackson diferencia. Com
a API estrita, `{"NAME":"Teclado"}` é aceito no .NET e vira `unknown-property` no Java. Diferença real, documentada
e mantida.

### 7. O Swagger do Java mente sobre o mix-in

A resposta real do showcase traz `supplier: {"name": ..., "country": ...}` nos dois lados. Mas, no `/swagger` do
Java, o schema `VendorInfo` mostra `legalName`, `country` e `internalCode`: o springdoc monta o schema olhando a
classe e não aplica o `@JacksonMixin`. A documentação anuncia um campo que a API nunca devolve, e expõe o nome de um
campo interno que ela esconde de propósito. No .NET, o `Microsoft.AspNetCore.OpenApi` gera o schema a partir do
mesmo contrato do System.Text.Json (já com o modifier), e o `VendorInfo` aparece como `name`, igual à resposta.
É o outro lado da moeda do mix-in "pronto": ele vale para o serializador, não para todo o ecossistema em volta.
(Confirmado pelo Leão na validação local, 10/12/2026.)

## Novidades que aparecem no código

- **Jackson 3 (padrão no Spring Boot 4):** pacote `tools.jackson`, `JsonMapper` imutável montado por builder,
  exceções unchecked (`JacksonException`), java.time embutido com datas ISO por padrão, `@JacksonComponent` e
  `@JacksonMixin` no Boot 4, linha 3.1 LTS.
- **System.Text.Json no .NET 9/10:** `AllowDuplicateProperties`, o preset `JsonSerializerOptions.Strict` (congelado:
  não dá para atribuir direto ao MVC), validação de conflito com nomes de metadados (`$type`, discriminador),
  `AllowOutOfOrderMetadataProperties`, `RespectNullableAnnotations`.

## Pontos fortes de cada lado

**Spring Boot 4.2 + Jackson 3**
- Defaults alinhados com o que uma API REST quer: acento cru, enum pelo nome, datas ISO, escala do decimal.
- Views e mix-ins declarativos, sem tocar na classe de terceiro nem duplicar DTO.
- O erro de leitura carrega o tipo da falha: tratamento por `instanceof`, não por texto.
- Grande parte da configuração é YAML (`spring.jackson.*`).

**ASP.NET Core 10 + System.Text.Json**
- Configuração explícita num lugar só, e defaults conservadores (escapar tudo é mais seguro para quem embute JSON em HTML).
- `IAsyncEnumerable<T>` direto na action: streaming sem código e com o cursor descartado pelo `await foreach`.
- Endurecimento novo contra payloads ambíguos (`AllowDuplicateProperties`, `Strict`).
- *Contract customization* (`IJsonTypeInfoResolver`) permite construir o que falta (views, mix-in) sem reflexão própria.

## Performance

Mesmo script k6 nos dois repos ([`perf/load.js`](https://github.com/LeaoSomogyi/lkd-serializacao-json-3-java/blob/main/perf/load.js)):
o setup cria 50 produtos e depois roda 50 VUs por 30s, por iteração: `GET /api/products/{id}` (objeto simples),
`GET /api/json/showcase` (objeto rico, sem banco), `POST /api/json/shipping/quote` (desserialização polimórfica,
metade com o discriminador fora de ordem) e `GET /api/products/stream?limit=50` (array de 50 itens em streaming).
Cada app tem 2 CPUs e 1 GB.

> O objetivo é medir o **custo da serialização e da desserialização por requisição**, não fazer um benchmark definitivo entre as stacks.

| Stack | req/s | p50 | p95 | p99 | req/s (mín–máx) | p99 (mín–máx) |
|---|---|---|---|---|---|---|
| Spring Boot 4.2 | 3.478 | 2,87 ms | 79,72 ms | 99,15 ms | 3.346–3.933 | 94,73–99,79 ms |
| ASP.NET Core 10 | 34.567 | 0,99 ms | 3,07 ms | 7,99 ms | 34.202–34.954 | 7,41–8,10 ms |

**Por endpoint (p50 / p95 / p99):**

| Endpoint | Spring Boot 4.2 | ASP.NET Core 10 |
|---|---|---|
| `GET /api/products/{id}` | 2,99 / 78,6 / 89,4 ms | 1,14 / 3,70 / 9,4 ms |
| `GET /api/json/showcase` | 1,64 / 71,6 / 83,7 ms | 0,74 / 2,23 / 4,8 ms |
| `POST /api/json/shipping/quote` | 1,64 / 70,8 / 83,3 ms | 0,75 / 2,39 / 5,9 ms |
| `GET /api/products/stream` | 6,59 / 92,7 / 188,5 ms | 1,31 / 4,53 / 10,6 ms |

Medido em 10/12/2026, mediana das rodadas 2 a 5 de cada stack (a 1ª é warmup), em containers, um de cada vez, com volume do Mongo zerado entre rodadas. Apple M5 (10 núcleos, 16 GB), macOS 27.2.1, Docker 29.9.3 (VM com ~8 GB). Spring Boot 4.2.0 / Java 25, ASP.NET Core 10.0.16, MongoDB 8.3.17, k6 2.4.0. Notebook na tomada em todas as rodadas. Nenhum check falhou (o Java registrou 1 requisição com falha por rodada, fora dos checks). Todas as rodadas em [perf/results](perf/results/).

> Estes números são da carga inteira (banco, HTTP, runtime e limite de 2 CPUs), não do serializador isolado.

### Frio x quente: o Java triplica com o container aquecido

A mediana acima vem de rodadas que começam, cada uma, com o app **recém-iniciado**. Numa segunda medição, no
**mesmo container** e logo depois da primeira (uma medição de cada, banco zerado antes da fria), o quadro muda:

| Stack | req/s frio | req/s quente | Variação | p95 showcase (frio → quente) | p99 showcase (frio → quente) |
|---|---|---|---|---|---|
| Spring Boot 4.2 | ~3.860 | ~13.040 | **3,4x** | 70,6 → 2,96 ms | 81,1 → 59,4 ms |
| ASP.NET Core 10 | ~36.660 | ~41.110 | +12% | 2,01 → 1,70 ms | 4,83 → 2,74 ms |

`req/s` total = 4 × as iterações por segundo (cada iteração chama os 4 endpoints uma vez). Tabelas completas, por
endpoint, nos READMEs dos repos de código ([Java](https://github.com/LeaoSomogyi/lkd-serializacao-json-3-java#resultados),
[.NET](https://github.com/LeaoSomogyi/lkd-serializacao-json-3-net#resultados)).

- **A maior parte da distância no teste frio é aquecimento da JVM.** Quente, o .NET fica ~3x à frente, não ~10x.
- A hipótese mais provável é o **JIT**: o HotSpot sobe por camadas (interpretador → C1 → C2) e leva mais tempo para
  otimizar o caminho quente; o .NET usa código pré-compilado (ReadyToRun) no framework e chega perto do ponto mais
  cedo. Não medi isso aqui (seria preciso um profile ou logs de compilação): fica para o post #15 (startup e imagem nativa).
- **A cauda do Java continua quente**: p99 de ~58–66 ms em todos os endpoints, contra 3–6 ms no .NET. O p95 do
  stream (55,7 ms) também não melhorou como o dos outros.
- **Pode explicar parte do mistério do post #2** ("o Java ficou 3,5x mais caro por requisição"): a metodologia
  também mede o app recém-iniciado. A conferir.
- Cuidado: a rodada quente é **uma** medição por stack, não uma mediana.

## Como reproduzir

```bash
# na raiz deste repositório
POST=serializacao-json-3 POST_DIR=03-serializacao-json docker compose up --build
# Swagger: http://localhost:8081/swagger (Java) e http://localhost:8082/swagger (.NET)
diff <(curl -s http://localhost:8081/api/json/showcase | jq -S .) <(curl -s http://localhost:8082/api/json/showcase | jq -S .)
curl -s -X POST -H 'Content-Type: application/json' -d '{"days":2,"fee":19.9,"type":"express"}' http://localhost:8082/api/json/shipping/quote
POST=serializacao-json-3 POST_DIR=03-serializacao-json docker compose --profile perf run --rm k6-java
POST=serializacao-json-3 POST_DIR=03-serializacao-json docker compose --profile perf run --rm k6-net
```
