# validacao-java: pontos para validar no primeiro build (lkd-mapeamento-4-java)

O código foi escrito SEM acesso ao Maven Central (sem compilar contra Spring/MapStruct/Jackson e sem rodar testes).
Checagem feita: `javac` do JDK 21 local, sem classpath e com `-proc:none`, em todos os `.java` de `src/main` e
`src/test`: os únicos erros são pacotes/símbolos de dependências ausentes e os `@Override` cujo supertipo vem dessas
dependências (nenhum erro de sintaxe). `smoke.sh` e `perf/load.js` copiados do scratchpad (extraídos da spec) e
conferidos byte a byte contra a spec por script; `chmod +x` no `smoke.sh`; `bash -n` OK. `ci.yml` copiado do post #3
com UM passo novo no `build-test` (imprime as 80 primeiras linhas do `ProductMapperImpl.java`, `if: always()` + `|| true`).

## Incertezas (da mais para a menos provável de quebrar)

1. **Mappers que estendem `org.springframework.core.convert.converter.Converter`** (`ProductResponseMapper`,
   `ProductCardMapper`, `ProductLabelMapper`). Cada um redeclara `X convert(Product ...)` com `@Override`. Dúvidas:
   (a) o default method genérico `Converter.andThen(...)` (Spring 5.3+) entrar na seleção de métodos do MapStruct e
   gerar erro/ambiguidade; (b) as anotações JSpecify (`@Nullable`) do Spring 7 no `convert`. O padrão é o documentado
   pelo projeto *MapStruct Spring Extensions*, então deve passar. Plano B: mappers sem `extends Converter` + três
   classes `@Component implements Converter<Product, X>` de uma linha delegando ao mapper (perde parte da graça do
   post; anotar).
2. **`@Mapping(target = "releaseDate", dateFormat = "yyyy-MM-dd")` sem `source`** (LocalDate → String; fonte
   implícita pelo nome). Plano B: acrescentar `source = "releaseDate"`.
3. **`ProductLabelMapper`: `expression = "java(labelText(product))"`** depende do nome do parâmetro (`product`) do
   `convert`. O default `labelText(Product)` também é candidato a "Product → String" para o MapStruct; nenhuma
   propriedade precisa disso, então não deve haver ambiguidade. Plano B: `@Named("labelText")` +
   `@Mapping(target = "text", source = "product", qualifiedByName = "labelText")`.
4. **`@WebMvcTest` carrega os `*MapperImpl` que são `Converter`** (filtro do slice inclui `Converter`) e NÃO o
   `ProductMapperImpl`/`CatalogEntryMapperImpl`. Testado em `ProductControllerTest.sliceLoadsOnlyTheConverterMappers`
   e usado em `shapeCardGoesThroughTheConversionServiceInTheSlice`. Se o slice não pegar os converters, esses dois
   testes falham: aí a pegadinha 5 do README inverte (corrigir texto + `@Import` dos três `Impl`).
5. **Boot registra os beans `Converter` no `mvcConversionService`** (`ApplicationConversionService.addBeans` no
   `WebMvcAutoConfiguration`). Coberto por `MappingApiTest.mvcConversionServiceKnowsTheGeneratedMappers` e pelos
   testes de shape. Plano B: um `WebMvcConfigurer.addFormatters(registry)` que faz `registry.addConverter(...)`
   dos três (documentar como "não foi sozinho").
6. **`GeneratedCodeTest.generatedMapperHasNoInjectedFields`**: assume que o `ProductMapperImpl` não tem campos.
   Se o MapStruct 1.6 gerar algum campo auxiliar (não deveria: não há `dateFormat` nem `uses` nele), remover o teste.
   (O `CatalogEntryMapperImpl` pode ter um `DateTimeFormatter` em campo; por isso o teste olha só o `ProductMapperImpl`.)
7. **Construtor escolhido pelo MapStruct no `toEntity`**: `Product` tem dois construtores públicos (sem argumentos e
   de 5 argumentos). A regra do MapStruct é usar o sem argumentos quando há mais de um público. Se escolher o de 5,
   o `ignore = true` de `createdAt` vira `null` no construtor (mesmo resultado prático). Plano B: anotar o construtor
   sem argumentos com uma anotação chamada `@Default` (o MapStruct casa pelo nome simples) ou remover o de 5 args.
8. **Mensagens do README marcadas _(conferir no CI)_**: o trecho do `ProductMapperImpl` (seção "O código gerado"), o
   erro do "Quebre o build" (`CatalogEntryMapper.java:[42,22] Unmapped target property: "color".`, linha 42 =
   declaração de `toView(CatalogEntry)`; a coluna é palpite) e o warning de "supported source version" no JDK 25
   (README diz que não se espera, porque o processor declara `SourceVersion.latestSupported()`). O passo novo do CI
   imprime o gerado: colar o trecho real do `applyPatch` no README.
9. **Jackson 3 nos testes**: `JsonMapper.readValue(String, Map.class/List.class)` e `readTree(String)` (ambos sem
   checked exception no Jackson 3). Evitei `JsonNode.propertyNames()`/`fieldNames()` (mudaram no 3).
10. **springdoc**: `@ApiResponse(... schema = @Schema(oneOf = {ProductResponse, ProductCard, ProductLabel}))` num
    método que retorna `Object`, e `@Parameter(schema = @Schema(type = "string", allowableValues = {...}))` no `shape`.
    `OpenApiTest.schemasUseTheDtoNames` exige os schemas `ProductCard` (com `title`, sem `name`), `ProductLabel`,
    `CatalogEntryView` (sem `internalCode`) e `ProductPatch` em `components.schemas`. Se o springdoc inlinar algum
    (não deveria), ajustar o teste.
11. **Ordem do `X-Correlation-Id`/MDC, `@TestBean` na base abstrata, `MongoTemplate` preguiçoso nos `@SpringBootTest`**:
    iguais aos posts #2/#3 (validados no CI).
12. **Escala do decimal no PATCH**: `{"price":149.90}` → `BigDecimal("149.90")` → `Decimal128` → `"price":149.90`.
    Mesmo caminho do POST, validado no post #3; só o smoke (Mongo real) prova.

## Divergências conscientes da spec (lado Java)

- **`ProductMapper` só tem a escrita** (`toEntity` para POST, `updateFromRequest` para PUT, `applyPatch` para PATCH).
  A leitura `Product → ProductResponse` fica no `ProductResponseMapper` (que também é `Converter`), e o service o
  usa direto (`responseMapper.convert(product)`, tipado). Assim não há dois mappers gerando o mesmo `ProductResponse`.
- **PUT via `@MappingTarget`** (`updateFromRequest`), sem `NullValuePropertyMappingStrategy` (o `@Valid` garante
  os quatro campos). A spec só dizia "ProductRequest → Product (POST/PUT)".
- **Sem `shape` → caminho tipado** (`service.findById` → `ProductResponseMapper`); com `shape=detail` → `ConversionService`.
  Mesmo JSON (teste `withoutShapeIsTheSameAsDetail`). O controller recebe a entidade via `service.load(id)` (público).
- **`?shape=` vazio**: `@RequestParam(required = false)` SEM `defaultValue` (com `defaultValue`, o Spring trocaria `""`
  pelo padrão e daria 200). Padrão `detail` aplicado só quando o parâmetro não veio. Virou a pegadinha 8 do README.
- **`spring.jackson.mapper.sort-properties-alphabetically: false`** mantido do post #3 (só estética: ordem de
  declaração, igual ao STJ). Nenhuma outra config de JSON (a API estrita saiu).
- **`-Amapstruct.suppressGeneratorTimestamp=true`** no `maven-compiler-plugin` (gerado estável para colar no README).
- **`container_name`** (`lkd-map-java-mongo`/`lkd-map-java-app`) adicionado no compose (a spec pede; os posts
  anteriores não tinham). O CI usa nomes de serviço (`mongo`/`app`), então não muda nada lá.
- `InMemoryProductRepository.findCards` mapeia o produto completo com `new ProductCardMapperImpl()` (o `@TestBean`
  cria o fake por método estático, sem acesso aos beans). A simulação do "produto parcial" fica no
  `ProductCardProjectionTest` (copia só os campos da projeção via `BeanWrapper` e compara os cards).
- Teste extra de pegadinha: `ConversionServiceTest.aStaticFactoryMethodMakesTheObjectToObjectConverterKickIn`
  (record de teste com `static from(Product)` → o `DefaultConversionService` converte por reflection).

## Pontos de PARIDADE para o orquestrador conferir com o .NET

- `/health`: `{"status":"UP","stack":"spring-boot-4"}`.
- Showcase: chaves na ordem `id, title, sku, price, availability, releaseDate, supplierName, supplierCountry,
  totalStock, variants[{color, stock}]`; `"price":199.90`; `availability` `LOW_STOCK`; sem `internalCode`/`colorName`/`name`.
- 400 de shape: `type` 15.5.1, `title` `Unknown shape`, `status` 400,
  `detail` `Shape '<s>' is not supported. Use one of: card, detail, label.`, `instance` = path (sem query string),
  `allowed` `["card","detail","label"]`, `correlationId`. Checado ANTES do produto (shape inválido + id inexistente
  = 400). `shape` case-sensitive (`CARD` → 400); `?shape=` → 400 com `Shape '' ...`. Sem `shape` → `detail`.
- Card `{"id","title","price"}`; label `{"sku","text"}` com `text` = `sku | name | price.toPlainString()`.
- `/cards`: `limit` padrão 100, ajustado para [1, 1000] (`limit=0` → 1), ordem `_id` asc; projeção `{name: 1, price: 1}`.
  `limit` não numérico → 400 padrão do Spring (`MethodArgumentTypeMismatchException`, `type` 15.5.1, sem `errors`).
- PATCH: mensagens exatas `name must not be blank`, `sku must not be blank`, `price must be greater than 0`,
  `stock must be greater than or equal to 0`; 400 com `title` `One or more validation errors occurred.`, `detail`
  `See the 'errors' field for details.`, `errors` camelCase (só os campos enviados e inválidos). `{}` → 200.
  `null` ignorado. Ordem 401 → 400 → 404. `stock: 0` explícito é aplicado (não é "ausente").
- POST/PUT: mesmas mensagens da série (`... is required`, `price must be greater than 0`, `stock must be greater than or equal to 0`).
- 401: `Unauthorized` + `Missing X-Api-Key header.` / `Invalid X-Api-Key header.`; agora também no PATCH.
- **Diferença intencional mantida:** POST/PATCH sem chave + corpo inválido → Java 401 (interceptor antes do binding),
  .NET 400. Testado no Java (`postWithoutApiKeyAndInvalidBodyIs401InJava`, `patchWithoutApiKeyAndInvalidBodyIs401InJava`).
- 404: `Product not found` / `Product '<id>' was not found.`; 500: `Internal Server Error` / `An unexpected error occurred.`
- Correlation id fora de `^[A-Za-z0-9._-]{1,64}$` → UUID com hífens; header em toda resposta; `correlationId` em todo ProblemDetail.
- OpenAPI: `shape` com `enum` `[card, detail, label]`; GET por id com `oneOf` dos 3 schemas; PATCH com `security: ApiKey`.

## O que quebrou no CI (preenchido pelo orquestrador)


**Nada.** Verde no 1º ciclo (run 49283748991 na `feat/mapeamento`; 49285034896 na `main`, depois do commit que só
atualizou o README com o código gerado real). `mvn -B verify` com **70 testes**; smoke verde em `:8081` (as 5 peças).

Confirmado pelo CI (incertezas que NÃO quebraram):
- Mappers MapStruct que estendem `Converter<Product, X>` compilam e o Boot 4.2 os registra sozinho no
  `mvcConversionService` (os 3 shapes passaram no smoke). O slice `@WebMvcTest` carregou os três `Converter` sem `@Import`.
- `dateFormat` sem `source`, `expression = "java(labelText(product))"`, `@ValueMapping` e `qualifiedByName` funcionaram como escritos.
- **MapStruct 1.6.3 no JDK 25.0.5 (Temurin): nenhum warning de "supported source version"**. O `@Generated` traz
  `comments = "version: 1.6.3, compiler: javac, environment: Java 25.0.5.1 (Eclipse Adoptium)"`.
- O `applyPatch` gerado é exatamente `if ( patch.price() != null ) { product.setPrice( patch.price() ); }` campo a campo
  (copiado para o README). Escala `149.90` ida e volta no PATCH.
- Documento gravado (`KB-KEEP`): sem `_class`, `price: Decimal128('199.90')`, `stock` int32, `createdAt` ISODate.

Avisos (não quebram):
- `[WARNING] The following options were not recognized by any processor: '[mapstruct.suppressGeneratorTimestamp]'`.
  Mesmo assim o `@Generated` saiu sem `date`. Provável: o aviso vem de uma rodada de processamento sem o processor
  do MapStruct (ex.: compilação de testes). Cosmético; não mexido para não gastar ciclo.
- Runner: `actions/setup-java@v4` deprecado (migrar para `@v5`) e `actions/checkout@v4` forçado em Node 24. Vale
  atualizar o template de CI da série num próximo post.

Fora do código: o repo foi criado vazio e o primeiro push foi o da `feat/mapeamento`, então o GitHub a marcou como
**branch padrão**. O proxy desta sessão não permite alterar configuração do repo: o Leão precisa rodar
`gh repo edit LeaoSomogyi/lkd-mapeamento-4-java --default-branch main`. Lição para os próximos posts: fazer o
primeiro push na `main` com um commit mínimo (LICENSE + README curto) antes de criar a branch de feature.

## Revisão 2: incertezas

Escopo (branch `feat/automapper-memoria`): `/health` com `"mapper":"mapstruct"`, peça 6
(`DiagnosticsController` + `MemoryDiagnostics`, DTOs `MemorySnapshot` e `MappingCost`), testes novos
(`DiagnosticsApiTest`, `MemoryDiagnosticsTest`, mais um teste no `OpenApiTest` e o `/health` no `ProductControllerTest`),
`smoke.sh`/`load.js` da Revisão 2 (copiados com `cp`, conferidos byte a byte contra a spec, `+x` mantido, `bash -n` OK)
e o README reescrito para o lado .NET com AutoMapper. Mappers MapStruct não mudaram. Mesma checagem de antes: `javac`
sem classpath (só símbolos ausentes). As APIs de JDK da peça 6 foram exercitadas num programa avulso no JDK 21 local:
`getTotalThreadAllocatedBytes`, `getCurrentThreadAllocatedBytes`, `/proc/self/status` (`VmRSS`/`VmHWM`) e os
`GarbageCollectorMXBean` (G1: Young, Concurrent, Old).

Incertezas, da mais para a menos provável de quebrar:

1. **Divergência com a spec/orquestrador sobre o heap (documentação, não código).** A spec diz "JVM usa
   `MaxRAMPercentage=25` (~256 MB)", mas o `Dockerfile` da série (desde o post #1) define
   `JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75.0"` → teto de ~768 MB com `mem_limit: 1g`. NÃO mexi no Dockerfile
   ("não mexer, só documentar"). O README explica os dois números (padrão da JVM 25% x 75% do Dockerfile). O log de
   startup `Memory: max heap = ... MiB, GC = [...]` dá o valor real: conferir no "Logs do app" do CI e colar no README.
   Se o Leão quiser comparar com o padrão da JVM, é só tirar a linha do Dockerfile (muda o resultado de RAM).
2. **Asserts de `bytesPerOp > 0`** no smoke (`iterations=1000`). Com 1000 de aquecimento, o laço ainda roda em
   interpretador/C1 e aloca. Risco teórico: o C2 fazer *escape analysis* e eliminar as alocações em N grandes
   (`bytesPerOp` cairia). O `CatalogEntryView` escapa para o `checksum` só pelo `totalStock()`, então a eliminação é
   possível em parte; a lista, os `VariantView` e o `String` da data devem continuar alocando. Os testes Java exigem
   só `bytesPerOp >= 0`.
3. **`getTotalThreadAllocatedBytes()`** (JDK 21+) com plano B (soma de `getThreadAllocatedBytes(getAllThreadIds())`)
   no próprio código, para o caso de -1/`UnsupportedOperationException`. O plano B subconta threads que já morreram.
4. **springdoc com `@Tag(name = "Diagnostics")` na classe**: `OpenApiTest` espera `tags[0] == "Diagnostics"` nos dois
   endpoints e os schemas `MemorySnapshot` (com `rssBytes`) e `MappingCost` (com `bytesPerOp`) em `components.schemas`.
5. **Tipos no JSON**: os campos de `/memory` são `long`. No teste, o `Map` do Jackson pode trazer `Integer` ou `Long`,
   e ambos são aceitos. `bytesPerOp`/`nsPerOp` são `double` com 1 casa via `BigDecimal.setScale(1, HALF_UP)`: um
   valor inteiro sai como `312.0` (número).
6. **`@EventListener(ApplicationReadyEvent.class)`** num `@Service`: roda nos `@SpringBootTest` também (só loga).
7. **`peakRssBytes >= rssBytes`**: o parse usa `max(VmHWM, VmRSS)` para não depender da ordem das leituras.

Decisões:
- `iterations` ausente → 10000; fora de [1, 1000000] é ajustado, sem erro (`0` e `-5` → 1). Não numérico → 400 padrão do Spring.
- O aquecimento é `min(N, 1000)` chamadas não medidas. A medição usa `getCurrentThreadAllocatedBytes()` antes e
  depois do laço (thread da requisição) e `System.nanoTime()`.
- `MemoryDiagnostics` reusa `HealthController.STACK`/`MAPPER` (uma fonte só para `stack` e `mapper`).
- Diagnostics sem auth: o interceptor só cobre `/api/products/**`, então nenhuma exclusão foi necessária
  (o comentário do `WebConfig` foi atualizado).

JSON exato (formato):
- `/health`: `{"status":"UP","stack":"spring-boot-4","mapper":"mapstruct"}`
- `/api/diagnostics/memory`: `{"stack":"spring-boot-4","mapper":"mapstruct","rssBytes":<long>,"peakRssBytes":<long>,"heapUsedBytes":<long>,"heapCommittedBytes":<long>,"totalAllocatedBytes":<long>,"gcCount":<long>,"uptimeMs":<long>}`
- `/api/diagnostics/mapping-cost?iterations=1000`: `{"mapper":"mapstruct","iterations":1000,"bytesPerOp":<double 1 casa>,"nsPerOp":<double 1 casa>,"checksum":7000}`

## O que quebrou no CI da Revisão 2 (preenchido pelo orquestrador)

**Nada.** Verde no 1º ciclo (run 49325988306 na `feat/automapper-memoria`; `main` verde no 49326975531, depois de
um commit só de README). `mvn -B verify` com **82 testes**; smoke verde em `:8081`, inclusive a peça 6:
`memória -> {"mapper":"mapstruct","rssMiB":219,"heapMiB":44}` e
`custo do mapeamento -> {"mapper":"mapstruct","iterations":1000,"bytesPerOp":576.0,"nsPerOp":2679.2,"checksum":7000}`
(1000 iterações com o JIT ainda frio: só ordem de grandeza; o k6 mede com 100000).

**Achado (incerteza 1 resolvida, e é conteúdo):** o log de startup no container (`cpus: "2"`, `mem_limit: 1g`) saiu
`Memory: max heap = 778502144 bytes (742 MiB), GC = [Copy, MarkSweepCompact], availableProcessors = 2`.
O heap é 75% do limite (o `MaxRAMPercentage=75` do Dockerfile da série, não os 25% do padrão), e o coletor é o
**SerialGC**: a ergonomia da JVM só escolhe o G1 em "máquina servidor" (≥ 2 CPUs **e** ≥ 1792 MB). No job de testes
(runner sem limite, 4 CPUs) o mesmo app subiu com G1 e 3996 MiB. Isso vale para TODOS os posts da série desde o #1
(mesmo Dockerfile) e pode explicar parte da cauda de latência do Java (p99) medida nos posts 2 e 3. Documentado no
README; o Dockerfile não foi mudado. **Sugestão para o Leão decidir:** testar `-XX:+UseG1GC` numa rodada extra do k6.

## Revisão 3

**Só README** (código Java, `scripts/smoke.sh` e testes intocados; o `perf/load.js` foi atualizado pelo orquestrador:
o comentário agora cita `STACK=aspnetcore-10-automapper`). Branch `feat/mapperly-principal`, sem commit.

O que mudou no `README.md`:
- **Badges/intro:** novo badge "par no .NET: Mapperly 4.3"; o repo irmão volta a ser .NET 10 + Mapperly (padrão), com o
  AutoMapper 16 como modo alternativo (`APP_MAPPER=automapper`). Intro reescrita: dois geradores em compile-time
  (MapStruct x Mapperly) com pontos fortes diferentes; o AutoMapper entra como a outra filosofia e motiva a peça 6.
- **Seção 1:** peça 2 = "pronto no Spring" (no .NET com Mapperly, `MapperRegistry` à mão; `IMapper.Map` do AutoMapper é
  o equivalente pronto); peça 3 = "pronto no .NET" (`ProjectToCard` do Mapperly / `ProjectTo<T>`); peça 5 = "pronto nos
  dois" (`ReportingPolicy.ERROR` x `RMG012`).
- **Seção 2:** diagrama "quando o mapper nasce" com o pipeline do Mapperly (source generator → `.g.cs` → métodos
  estáticos); texto do AutoMapper (startup) como contraste; a projeção do `/cards` no .NET cita o `ProjectToCard`.
- **Seção 5:** tabela regra a regra MapStruct x Mapperly (`MapProperty`, `MapEnumValue`, `StringFormat`, `Use`,
  `ToVariantView`), parágrafo com o mesmo showcase no AutoMapper; observações de enum (`RMG037`/`RMG038` x valor numérico
  do AutoMapper).
- **Seção 7:** a mensagem real do `RMG012` (copiada do README -net) + o bloco do AutoMapper (`AssertConfigurationIsValid`).
- **Seção 9** (renomeada "Lado a lado com o Mapperly (e o AutoMapper)"): tabela com 3 colunas; subseções
  "O que o Spring tem pronto" (ConversionService x MapperRegistry à mão; `IMapper` do AutoMapper),
  "Os dois têm pronto" (validação em compile-time; AutoMapper só em runtime) e "O que o Spring não tem pronto (e tudo
  bem)" (projeção: `ProjectToCard` gerado / `ProjectTo<T>` x `Query.fields()` à mão).
- **Seção 10** (renomeada "E o AutoMapper? E o ModelMapper?"): parágrafo curto apontando para a seção homônima do
  README -net (licença dual desde a 15, CVE-2026-32933 da 14, runtime); ModelMapper mantido (paralelo
  MapStruct↔Mapperly, ModelMapper↔AutoMapper).
- **Seções 12/13:** k6 de comparação `APP_MAPPER=automapper STACK=aspnetcore-10-automapper`; textos que diziam que o
  .NET usa AutoMapper por padrão corrigidos. Peça 6 e o achado do SerialGC mantidos.
- Os números do smoke do .NET em modo AutoMapper (RSS 111 MiB, 424 B/op) **não** aparecem no README -java (nada a
  rotular).

Incerteza: o link "E o AutoMapper?" aponta para o README do repo -net sem âncora (`#readme`), porque a numeração
das seções de lá estava mudando na mesma revisão; trocar por âncora quando o README -net fechar.

### O que quebrou no CI da Revisão 3 (preenchido pelo orquestrador)
Só README. Branch verde no 1º ciclo (run 49330379098). Na `main`, o job `docker-smoke` caiu com **429 Too Many
Requests do Maven Central** ao baixar o `spring-boot-starter-parent:4.2.0` dentro do `docker build` (infraestrutura,
igual ao post 3); re-run do job falho: verde (run 49330843973). Link do README para a seção "E o AutoMapper?" do
repo irmão trocado por âncora direta (`#11-e-o-automapper`).

## Validação local (14/12/2026): k6 e rodada G1

Apple M5, Docker 29.9.3 (VM de 10 CPUs; apps com `cpus: "2"` e `mem_limit: 1g`), k6 v2.4.0. Cinco rodadas por
configuração, ordem alternada, `down -v` entre elas, rodada 1 é warmup; números = mediana das rodadas 2 a 5. Summaries
em `posts/04-mapeamento/perf/results/`.

**Startup conferido antes de medir** (log `Memory: max heap`): SerialGC = `742 MiB, [Copy, MarkSweepCompact]`; G1 =
`768 MiB, [G1 Young Generation, G1 Concurrent GC, G1 Old Generation]` via `JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75.0
-XX:+UseG1GC"` (override temporário do compose, Dockerfile intocado). **Diferença do esperado:** o heap máximo do G1 é
768 MiB e não ~742: o SerialGC não soma um dos survivor spaces ao reportar; os dois são 75% de 1 GiB. Nada diferente do
CI no resto (.NET: Server GC True, 768 MiB, mapper certo).

**Um tropeço na minha rodada:** o k6 do `docker-compose.yml` fixa `STACK: spring-boot-4`, então a primeira passada do
G1 gravou com o nome do padrão. Refiz as 5 rodadas do Java e do G1 (alternando entre si) com o override também
ajustando `STACK: spring-boot-4-g1` no serviço `k6`. Os dados do .NET são da primeira passada.

| | SerialGC | G1 |
|---|---|---|
| req/s (mediana, rodadas 2–5) | 2.949 | 3.282 |
| p50 | 3,7 ms | 3,2 ms |
| p95 | 83,2 ms | 82,0 ms |
| p99 | 101,9 ms | 98,8 ms |
| p99 mín–máx | 99,8–103,3 ms | 96,9–99,5 ms |
| req/s mín–máx | 2.783–3.017 | 3.062–3.464 |
| p99 `get-product` | 96,0 ms | 93,9 ms |
| p99 `shape=label` | 93,7 ms | 91,7 ms |
| p99 `cards` | 116,2 ms | 104,3 ms |
| p99 `showcase` | 87,7 ms | 87,2 ms |
| p99 `PATCH` | 113,0 ms | 105,6 ms |
| RSS ocioso | 258 MiB | 279 MiB |
| RSS depois da carga | 425 MiB | 514 MiB |
| pico de RSS | 425 MiB | 515 MiB |
| heap reservado depois | 75 MiB | 146 MiB |
| `gc_count` | 462 | 190 |
| req/s quente (2ª execução) | 8.674 | 14.634 |
| p95 quente | 53,6 ms | 5,9 ms |

**Leitura:** diferença pequena na cauda (p99 ~3 ms), +~11% req/s, 2,4x menos coletas e +89 MiB de RSS com G1. A cauda
(~80 ms de p95 até no `showcase`, que não toca no banco) é fila de CPU com 50 VUs em 2 CPUs, não pausa de GC. A medição
quente (uma execução por coletor) favoreceu muito o G1 (14.634 contra 8.674 req/s), mas é um ponto só: inconclusivo.
Para reproduzir: seção "Resultados" do README do repo -java.

**Swagger (OpenAPI de `/openapi/v1.json` nos dois):** `ProductCard` tem `id`, `price` e `title`; `/api/diagnostics/memory`
e `/api/diagnostics/mapping-cost` sem `security` (sem cadeado). Observação: no Java o schema do `ProductCard` não marca
`required`; no .NET marca `id`, `title`, `price`. Conferi o documento OpenAPI que a UI renderiza; não abri a UI.
