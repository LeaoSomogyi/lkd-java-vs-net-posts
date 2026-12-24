# validacao-java: pontos para validar no primeiro build (lkd-acesso-dados-7-java)

Escrito SEM Maven Central e SEM Docker Hub: **`mvn verify` não rodou e nenhum container subiu.**

**O que foi checado aqui**
- **Tipos:** `javac -proc:none -sourcepath` contra os clones nas tags exatas (Framework 7.1.1, Boot 4.2.1, Spring Data MongoDB 5.2.1 e Commons 4.2.1,
  driver 5.13.0, springdoc 3.3.1, swagger-core 3.0.0, JUnit 6.1.3, AssertJ, Mockito, Hamcrest, JsonPath 3.0.0). Zero erros em `src/main` e
  `src/test`; dois nomes trocados de propósito foram acusados. JDK local 21 (o projeto pede 25).
- **Execução parcial (novidade):** essas bibliotecas foram compiladas do fonte com o ECJ (`-proceedOnError`), e **149 execuções de teste passaram**
  localmente. Não equivale ao CI:
  - Testes de repository e de índices: Spring Data de verdade sobre o driver de mentira do próprio repo (`RecordingMongo`), sem alteração.
  - Testes da API: a classe base foi trocada por uma com MockMvc *standalone*, montada à mão. **Sem Spring Boot**: o `application.yml`,
    as autoconfigurações, o `@TestBean` e o `@MockitoBean` não foram exercitados.
  - **Não rodaram:** `OpenApiTest`, `WebSliceTest`, `AppPropertiesTest`, `BigDecimalDigitsValidatorTest`.
- `smoke.sh` e `load.js` iguais aos extraídos da spec (`cmp`). YAML por parser, `bash -n` em cada `run:` do CI, links e âncoras do README, três
  diagramas renderizados com `mmdc` e olhados.

**O que não deu para validar:** dependências no Maven, contexto do Boot, springdoc, imagem, Mongo real (índices, `$round`, tipos BSON) e k6.

## Conferido (não é mais incerteza)

| Ponto da spec | Resultado |
|---|---|
| `save()` com `version == 0` (`Long`) | update: `replaceOne({_id, version: 0}, {..., version: 1})`. Executado |
| `save()` com `version == null` | INSERT (seria chave duplicada em `_id`). Executado |
| `findAndModify` e o `@Version` | acrescenta `$inc: { version: 1L }`; não toca o `updatedAt`. Executado |
| `findAll(Pageable)` | `count` e depois `find`, sempre. Executado |
| Propriedades do Boot 4.2.1 | `spring.data.mongodb.representation.big-decimal` e `spring.mongodb.representation.uuid` existem; as duas nascem `UNSPECIFIED` |
| `TypedPropertyPath` com os getters de `Product` | funciona em `Criteria`, `Update` e `Sort`. Executado |
| Escala do `BigDecimal` no filtro | preservada (`10.50` → `Decimal128("10.50")`). Executado |
| Auditoria no insert | o callback roda antes de a versão virar 0, então `createdAt` é preenchido. Executado |
| `@EnableMongoAuditing` sem o `mongoMappingContext` | o contexto não sobe: a pegadinha 8 é real. Executado |
| `sort` por `id` | vira `_id`. Executado |
| Índices do `IndexResolver` | exatamente dois, só com `name` e `unique`; nada de `sparse` ou `background`. Executado |
| `PagedModel` no springdoc | só lido: `PageOpenAPIConverter` marca `content` e `page` como obrigatórios |

## Erros da spec (implementado o correto)

1. **Pegadinha Java 1 ("o `@Field` só vale para gravação/leitura; a busca por preço volta vazia"):** falso. O `QueryMapper` aplica o `targetType` também
   aos valores de consulta sobre aquele campo. A propriedade global só faz falta para outros `BigDecimal`. Mantida, com o motivo certo no README.
2. **`QueryValueTypeIsNotCheckedTest`: `gte("dez")` no `price` não "passa pelo `QueryMapper`".** Compila, mas lança `ConversionFailedException` em
   execução, por causa do `targetType`. Num campo comum (`stock`) passa e a consulta volta vazia. O teste cobre os dois casos.
3. **`findBySku` daria 500 em volume antigo com SKUs repetidos** (`IncorrectResultSizeDataAccessException`), cenário em que o app sobe de
   propósito, só com WARN. Virou `findFirstBySkuOrderByIdAsc`. **O artigo deve citar este nome.**
4. **Log por variável de ambiente:** `logging.level.<classe>` não funciona por env (o Boot converte para minúsculas). O README usa o pacote.

## Incertezas (da mais para a menos provável de quebrar)

1. **`AbstractApplicationTest`: `@TestBean(name = "productRepository")`** substitui um repository que nasce de um `FactoryBean`. Sinal de falha: erro de
   *bean override*, ou *server selection timeout*. Plano B: `@MockitoBean ProductRepository` com `doAnswer` delegando ao fake.
2. **`OpenApiTest`**: os parâmetros `page`, `size` e `sort` do `@ParameterObject` e o nome `PagedModelProductResponse`. Plano B: ver o JSON impresso no passo
   "Respostas reais" do CI e ajustar o assert.
3. **`WebSliceTest`**: supõe que a fatia inclui `WebConfig`, interceptor e advice, e que o `DataWebAutoConfiguration` está nela (o `.imports` do Boot diz que
   sim). Plano B: `@Import` do que faltar.
4. **springdoc 3.3.1** foi construído com o Boot 4.2.0. Plano B: 3.3.0, validada no post 6.
5. **`PaginationApiTest`, caso `size=101`**: depende do `max-page-size` do `application.yml`, que aqui foi simulado.
6. **Escala da média no JSON** (`105`, `105.0` ou `105.00`): o que o banco devolver. O Jackson escreve `BigDecimal` com `toString()`, então um `1E+2` sairia assim.
7. **Passo "Documento antigo" do CI**: aspas do `mongosh --eval` dentro da função. Se falhar por aspas, o app não tem culpa.
8. **429 do Maven Central** no `docker build`: re-run do job.

## Divergências conscientes da spec

- **Testes de paginação e busca com o contexto inteiro**, e não `@WebMvcTest`: assim o teto de 100 vem do `application.yml` de verdade. O `@WebMvcTest` ficou no
  `WebSliceTest`, que guarda a pegadinha do `@EnableMongoAuditing` e o 500.
- **`RecordingMongo`** com proxies do JDK, em vez de `MongoCollection` do Mockito: rodou aqui e lê melhor.
- **`GeneratedQueriesTest`** (peça nova): confere a tabela "Do método à consulta" do README.
- **`deleteProductById` derivado**, porque o `deleteById` pronto é `void` e não permite o 404 sem outra consulta.
- **`updateUnversioned`** no fragmento, para o PUT em documento sem `version`. Só filtra por `$exists: false`: o service já sabe que o campo não existe.
- **`sort=...,ignorecase`** é tratado como campo desconhecido (400). O resolver aceita, e o Spring Data MongoDB lançaria exceção (500).
- **Offset acima de 2^31 - 1:** não consulta, só conta. O Spring Data faria um cast para `int`, e o skip poderia ficar negativo.
- **`q` em branco** = sem filtro, para igualar o *model binding* do .NET.
- **CI:** além do pedido, confere os tipos BSON de todos os documentos e faz GET, PUT e movimento em documentos sem `version`.
- **Removido** o `SpringDefaultProblemDetailTest` (assunto do post 6).

## Pontos de PARIDADE para conferir com o .NET

**Textos** iguais à spec. O que a spec não define: 404 do `by-sku` com title `Product not found` e detail `Product with SKU '<sku>' was not found.`

**Borda** (saídas do Java observadas na execução local)

| Entrada | Java |
|---|---|
| `sort=desc`, `sort=,`, `sort=` | padrão `id` asc |
| `sort=price,,desc` | price desc |
| `sort=price, desc` / `sort= price` (com espaço) | 400 `errors.sort` |
| `sort=price,desc,asc` | 400 (`desc` vira campo) |
| `sort=price%252Cdesc` | price desc (o resolver decodifica duas vezes) |
| **`sort=%25`** | **500** (`IllegalArgumentException` dentro do resolver). O .NET dá 400. A tabela da spec pede 400: ver abaixo |
| `sort=price,desc&sort=name&sort=price` | `{ price: 1, name: 1 }`: posição da primeira, direção da última |
| `page= 1` (espaço) / `page=%2B1` | 0 / 1 |
| `size=99999999999` | 20, e não 100 |
| `inStock=1`, `yes`, `on` (e `0`, `no`, `off`) | aceitos como booleanos (200). O .NET dá 400 |
| `inStock=`, `minPrice=`, `threshold=` (vazios) | ausentes; `threshold` vale 5 |
| `minPrice=1e3` | aceito (1000) |
| `minPrice` com mais de 34 dígitos, ou `1e9999` | **500**: não cabe em Decimal128 |
| `minPrice=-1&sort=preco` | só `errors.minPrice` (o `sort` é conferido depois) |
| `delta: 1.5` / `"2"` | aceitos (coerção do Jackson: 1 / 2). O STJ recusa o primeiro |
| `delta: ""` | `delta is required` |
| `delta: 99999999999` / `true` | `Invalid JSON` |
| PUT num produto apagado entre a leitura e a escrita | 409 de versão no Java; o .NET relê e dá 404 |
| Campo desconhecido no documento | o PUT do Java o apaga (`replaceOne`); o `$set` do .NET o mantém |

**Decisão do orquestrador:** `sort=%25` e o `minPrice` gigante são 500 provocados pelo cliente. Não corrigi: o resolver do Spring não oferece gancho para o
primeiro, e a saída seria trocar o bean do resolver. O README cita o primeiro como limite conhecido.

## O que quebrou no CI (preenchido pelo orquestrador)

Verde no **2º ciclo**, com 174 testes.

- **Ciclo 1 (vermelho)**: https://github.com/LeaoSomogyi/lkd-acesso-dados-7-java/actions/runs/51593298462. O smoke passou inteiro no Mongo real; falhou 1 dos 174 testes,
  `ProductApiTest.lowStockUsesTheDefaultThresholdOf5`. Defeito do teste: `jsonPath("$[*].stock").value(List.of(0, 4))` tenta converter o
  `JSONArray` para a classe da lista esperada e compara com `null`. Correção: `jsonPath("$[*].stock", contains(0, 4))`. **Lição:** para lista, usar matcher do
  Hamcrest, nunca `value(List)`.
- **Ciclo 2 (verde)**: https://github.com/LeaoSomogyi/lkd-acesso-dados-7-java/actions/runs/51593755259
- **`main`**: https://github.com/LeaoSomogyi/lkd-acesso-dados-7-java/actions/runs/51594271117

Confirmado pelo CI (incertezas que NÃO quebraram):
- `@TestBean(name = "productRepository")` sobre o repository gerado; `OpenApiTest`; `WebSliceTest`; springdoc 3.3.1.
- Índices `sku_unique` e `price_asc`; `version` int64 em todos os documentos, inclusive nos antigos após PUT e movimento (o `$inc` automático).
- Média com duas casas no JSON (`382.93`). G1 no log, heap máximo de 768 MiB.

**Decisão:** `sort=%25` e `minPrice` fora do Decimal128 continuam dando 500 no Java. São limites conhecidos, fora do smoke; só o primeiro está no README.

**Não validado no CI:** os dois apps no MESMO Mongo (compose central: índices idênticos e leitura cruzada), o WARN de SKUs repetidos, o log das
consultas em DEBUG e o k6 (inclusive o `stock_drift`).
