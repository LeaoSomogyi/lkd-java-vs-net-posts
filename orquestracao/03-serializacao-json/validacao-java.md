# validacao-java: pontos para validar no primeiro build (lkd-serializacao-json-3-java)

O código foi escrito SEM acesso ao Maven Central (sem compilar contra o Spring/Jackson e sem rodar testes). Checagem
feita: `javac` do JDK 21 local, sem classpath, em todos os `.java` de `src/main` e `src/test`: os únicos erros são
pacotes/símbolos de dependências ausentes (nenhum erro de sintaxe). `smoke.sh` e `perf/load.js` extraídos da spec por
script (Python, sem redigitar), `chmod +x` no `smoke.sh`, `bash -n scripts/smoke.sh` OK. `ci.yml` copiado sem
mudanças do post #2 (porta 8081, gatilhos main/feat/**/ci/**/PR/workflow_dispatch, passo "Documento gravado no Mongo").

## Incertezas (da mais para a menos provável de quebrar)

1. **APIs do Jackson 3 usadas no streaming** (`ProductController#stream`): `JsonMapper.createGenerator(OutputStream)`,
   `JsonGenerator.writeStartArray()/writePOJO(Object)/writeEndArray()` e `JsonGenerator` como `AutoCloseable`
   (pacote `tools.jackson.core`). Plano B: `jsonMapper.writer().createGenerator(out)` ou escrever `[`/`,`/`]` à mão
   com `jsonMapper.writeValueAsBytes(item)`.
2. **`JsonMapper.Builder.enable(StreamReadFeature...)`** (`JsonConfig` e `JsonErrorClassifierTest`). Plano B:
   `builder.configure(StreamReadFeature.STRICT_DUPLICATE_DETECTION, true)`, ou a propriedade do Boot, se existir
   (`spring.jackson.read.*`/`spring.jackson.json.read.*` são para `JsonReadFeature`, não `StreamReadFeature`).
3. **Pacote/assinatura do `JsonMapperBuilderCustomizer`** (`org.springframework.boot.jackson.autoconfigure`,
   `void customize(JsonMapper.Builder)`). Implementado como classe anônima (não lambda) para não depender de ser
   `@FunctionalInterface`.
4. **`@JacksonMixin`** (`org.springframework.boot.jackson.JacksonMixin`, `value = VendorInfo.class`) detectado no scan.
   Coberto por `BootJsonMapperTest.mixInIsDetectedAndApplied` e pelo showcase. Plano B (documentado no `JsonConfig`):
   `builder.addMixIn(VendorInfo.class, VendorInfoMixin.class)`.
5. **Mensagem da propriedade duplicada.** A classificação procura "duplicate" (case-insensitive) na mensagem de qualquer
   `JacksonException` da cadeia; o `property` sai por regex `duplicate[^'"]*['"]([^'"]+)['"]` (Jackson 2 usava
   `Duplicate field 'name'`; o 3 pode usar `Duplicate Object property "name"`). Os testes NÃO exigem o `property`
   da duplicada (o unitário aceita `"name"` ou ausente); conferir no log qual saiu e anotar aqui.
6. **Propriedades do Boot 4** em `spring.jackson.*`: `default-property-inclusion: non_null`,
   `deserialization.fail-on-unknown-properties: true`, `mapper.default-view-inclusion: false`,
   `mapper.sort-properties-alphabetically: false`. Se alguma não existir, o Boot ignora em silêncio: os testes
   `showcaseMatchesTheContract` (discountPrice), `unknownPropertyIs400...` e `summaryUsesTheView...` acusam.
   Plano B: mover para o customizer (`changeDefaultPropertyInclusion`, `enable(DeserializationFeature...)`).
7. **`sort-properties-alphabetically: false`**: coloquei porque, pelo que lembro, o Jackson 3 passou a ordenar
   alfabeticamente por padrão (e records seguiriam a ordem de declaração só se `SORT_CREATOR_PROPERTIES_FIRST`...).
   Nenhum teste nem o smoke dependem da ordem (exceto o discriminador `type` primeiro, que é do `@JsonTypeInfo`).
   Vale conferir o JSON cru do showcase para a paridade visual com o .NET (ordem de declaração).
8. **Faltando primitivo no quote** (`{"type":"express","fee":1}` sem `days`): no Jackson 3,
   `FAIL_ON_NULL_FOR_PRIMITIVES` virou `true` por padrão, então provavelmente vira 400 `malformed`; no .NET o `int`
   fica `0` e dá 200. Não testado (nem no smoke). `fee` ausente vira `0.00` no Java (igual ao `decimal` do .NET).
9. **MockMvc + `StreamingResponseBody`**: `request().asyncStarted()` + `asyncDispatch(...)`; o corpo é escrito pela thread
   do executor async. O `openStreams()` do fake é lido depois do `asyncDispatch` (o lambda já terminou). Se der
   flakiness, trocar por `Awaitility`/retentativa.
10. **`HttpMessageNotReadableException(String, Throwable, HttpInputMessage)`** no unitário com `MockHttpInputMessage`
    (o construtor de 2 argumentos foi depreciado no 6.x e pode ter sumido no 7).
11. **springdoc** com `@JsonView` no `/summary`, `sealed interface` + `@JsonSubTypes` no quote e o `@ApiResponse` de
    array no `/stream`. O `OpenApiTest` só exige `schema.items` no 200 do stream. O springdoc usa o ObjectMapper do
    swagger-core, não o do Boot: provavelmente o schema de `VendorInfo` no documento mostra `legalName`/`internalCode`
    (o mix-in não chega lá). Não testado; se confirmar, vira pegadinha do README.
12. **JSON Views em componentes de record**: `@JsonView` propaga para campo/accessor; o `default-view-inclusion: false`
    garante que nada sem anotação entre. Coberto no slice (`summaryAppliesTheJsonView`) e no `@SpringBootTest`.
13. **Escala do decimal ponta a ponta**: `BigDecimal("199.90")` → `Decimal128` → `BigDecimal` mantém o expoente (Spring
    Data com `@Field(targetType = DECIMAL128)`). Só o smoke (Mongo real) prova; os testes usam o fake em memória.
14. **Contexto sem Mongo nos `@SpringBootTest`**: o `MongoTemplate` é criado (conexão preguiçosa) e o
    `MongoProductRepository` é substituído via `@TestBean(name = "mongoProductRepository")` antes de ser instanciado
    (mesmo esquema validado no post #2).

## Divergências conscientes da spec (lado Java)

- `ProductService` sem `Clock` (o post #2 tinha; aqui o `createdAt` usa `Instant.now()` truncado em ms).
- O summary também lê pelo `repository.stream(limit)` (com `try-with-resources` no service) em vez de criar mais um
  método no repository. Mesma ordem (`_id` asc) e mesmo `limit` do stream.
- `CorrelationIdFilter` voltou para o pacote `web` (versão do post #1, `HIGHEST_PRECEDENCE`, sem `RequestContext`),
  com atributo da requisição + MDC; o advice lê o atributo primeiro (sobrevive ao async dispatch do stream).
- `fee` ausente no quote → `0.00` (null-safe), para não virar 500.
- Teste do "o Boot desliga `FAIL_ON_UNKNOWN_PROPERTIES`" NÃO foi escrito (exigiria subir só a
  `JacksonAutoConfiguration` com `ApplicationContextRunner`, e não confirmei o nome/pacote no Boot 4). O
  `JacksonDefaultsTest` prova o outro lado (Jackson puro falha). Sugestão para a validação local: comentar a
  propriedade no YAML e ver o POST com `color` virar 201.

## Pontos de PARIDADE para o orquestrador conferir com o .NET

- `/health`: `{"status":"UP","stack":"spring-boot-4"}` (record, ordem fixa).
- 400 "Invalid JSON": `type` 15.5.1, `title` `Invalid JSON`, `detail` `The request body is not valid JSON for this endpoint.`,
  `instance` = path, `reason` ∈ {unknown-property, duplicate-property, unknown-type, malformed}, `property` só quando
  extraído (unknown-property sempre; duplicada por regex; nunca em malformed/unknown-type), `correlationId`.
- Ordem de precedência no Java: o interceptor de API key roda ANTES da leitura do corpo, então POST sem chave + JSON
  inválido = 401 (no .NET, 400). Mantido (testado em `postWithoutApiKeyAndInvalidBodyIs401InJava`).
- Quote: `option` declarado com o tipo base; `summary` com `setScale(2, HALF_UP).toPlainString()`; `fee` sai com a
  escala de entrada (`19.9` → `"fee":19.9`; `29.90` → `"fee":29.90`). No .NET o `decimal` também preserva a escala.
- Sem discriminador → `unknown-type` (Jackson: `InvalidTypeIdException`). No .NET é a pegadinha da `NotSupportedException`.
- Propriedade desconhecida DENTRO do subtipo do quote → `unknown-property` com `property` (testado no Java).
- `limit`: padrão 100, ajustado para [1, 1000] (`limit=0` → 1); não numérico → 400 padrão do Spring
  (`MethodArgumentTypeMismatchException` → ProblemDetail com `type` 15.5.1, sem `reason`).
- Stream: `Content-Type: application/json`, 6 chaves, ordenado por `_id`. Summary: 3 chaves.
- `{"NAME":"x"}`: 400 unknown-property no Java, aceito no .NET (diferença da spec, não alinhada).
- Correlation id fora de `^[A-Za-z0-9._-]{1,64}$` → UUID com hífens.

## O que quebrou no CI (preenchido pelo orquestrador)

**1 ciclo de correção** (3 runs na `feat/serializacao-json`; `main` verde no run 48544875841).

1. **Run 48542415540 (1ª tentativa): falha de infraestrutura**, não de código. O Maven Central respondeu
   `429 Too Many Requests` ao baixar o `spring-boot-starter-parent:4.2.0`. Re-run do job: passou da resolução.
2. **Re-run: 1 teste falhou, e a falha é a melhor descoberta do post.**
   `JacksonDefaultsTest.plainJacksonFailsOnUnknownProperties` esperava `UnrecognizedPropertyException` de um
   `JsonMapper.builder().build()` puro, e não veio exceção nenhuma: **no Jackson 3, `FAIL_ON_UNKNOWN_PROPERTIES`
   vem DESLIGADO por padrão** (no Jackson 2 vinha ligado, e era o Spring Boot quem desligava). A premissa da spec
   ("o Boot desliga, o Jackson puro liga") era do Jackson 2. Correção: o teste agora prova o padrão (`isEnabled(...)`
   é `false` e o campo desconhecido passa calado), e o comentário do `application.yml` e o README (pegadinha 2)
   foram reescritos. Comportamento da API não mudou: o YAML liga a feature e o smoke confirma o 400.
3. **Run 48544023505: verde.** `mvn -B verify` com 55 testes; smoke verde em `:8081` (todas as 5 peças).

Confirmado pelo CI (incertezas que NÃO quebraram): `createGenerator`/`writePOJO` no streaming, `@JacksonMixin`
detectado no scan, `STRICT_DUPLICATE_DETECTION` via `JsonMapperBuilderCustomizer`, propriedades `spring.jackson.*`
no Boot 4.2, a regex da mensagem de duplicada, e a escala `199.90` ida e volta no Mongo.
Documento gravado (produto `KB-KEEP` que o smoke agora mantém): sem `_class`, `price: Decimal128('199.90')`, `stock` int32, `createdAt` ISODate.

**Confirmado na validação local (10/12/2026, pelo Leão):** o springdoc mostra `legalName`, `country` e
`internalCode` no schema `VendorInfo` (não aplica o `@JacksonMixin`), enquanto a resposta real traz `name` e
`country`. No .NET, o schema sai com `name`, coerente com a resposta. Mantido como está (é conteúdo): virou a
pegadinha 13 do README do repo e a pegadinha 7 do artigo. Lição para próximas specs: conferir o schema do OpenAPI
contra a resposta real sempre que o post mexer no contrato de serialização (mix-in, views, naming).
