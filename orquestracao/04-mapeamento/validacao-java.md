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
