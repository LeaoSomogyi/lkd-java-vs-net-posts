# Spec compartilhada — Post #7: Acesso a dados no MongoDB (Spring Data MongoDB x MongoDB.Driver)

Série: "ASP.NET Core vs Spring Boot" (LinkedIn) do Leão Somogyi (GitHub: LeaoSomogyi).
Objetivo: NÃO dizer qual é melhor, e sim mostrar os pontos fortes de cada stack. Os dois repos implementam
EXATAMENTE o mesmo contrato HTTP e gravam EXATAMENTE o mesmo documento. Onde a stack se comporta diferente
**de propósito** (é o conteúdo do post), a spec diz isso explicitamente.

Repos:
- `lkd-acesso-dados-7-java` → Java 25, **Spring Boot 4.2.x** (Spring MVC, NÃO WebFlux), Maven, **Spring Data MongoDB** (repositório
  `MongoRepository` + fragmento com `MongoTemplate`)
- `lkd-acesso-dados-7-net` → .NET 10, ASP.NET Core MVC com Controllers (SEM Minimal API), **MongoDB.Driver** puro (`IMongoCollection<T>`,
  LINQ e `Builders<T>`), sem EF Core

Escrita em 24/12/2026 pela rotina de produção (quinta, 8h38), sem input prévio do Leão no chat. Publicação prevista: **sexta,
25/12/2026** (é Natal: o Leão decide se adia). Se uma execução futura encontrar este arquivo, reaproveita: só confere versões e
complementa o que faltar, preservando o que está aqui.

> **Revisada em 24/12/2026 (9h, segunda execução), com o código-fonte aberto nas tags exatas** (Spring Data Commons 4.2.1, Spring Data
> MongoDB 5.2.1, Spring Boot 4.2.1, MongoDB.Driver 3.14.2). Quatro afirmações da primeira versão estavam erradas e foram corrigidas no texto:
> 1. **O Spring TEM consulta tipada**: desde o Spring Data Commons 4.1 / MongoDB 5.1, `Criteria.where(Product::getPrice)`,
>    `new Update().inc(Product::getStock, n)` e `Sort.by(Product::getId)` (`TypedPropertyPath`). O que continua só no .NET: o **valor** também é
>    checado, e a **agregação** é tipada de ponta a ponta.
> 2. **O `findAndModify` INCREMENTA o `@Version` sozinho** (`QueryOperations.UpdateContext.increaseVersionForUpdateIfNecessary`, com `1L`), desde que o
>    update não mexa no campo. O que ele não faz: **conferir** a versão e atualizar o `@LastModifiedDate`.
> 3. **`SimpleMongoRepository.findAll(Pageable)` SEMPRE faz `count`** (e antes do `find`). Quem pula o `count` é o `PageableExecutionUtils`.
> 4. **O Boot tem propriedade** para a representação do decimal: `spring.data.mongodb.representation.big-decimal: decimal128`.

Base de código: partir dos repos do **post #6** (`../lkd-validacao-erros-6-<stack>`, módulo único, com ProblemDetails, correlation id,
chave como interceptor/authorization filter, G1 no container Java) e REMOVER: o `GET /api/validation`, o motor FluentValidation do .NET
(pacotes, filtro, `App:Validation:Engine`) e o `GET /api/errors/boom` (fica só o handler do 500). MANTER o `BigDecimalDigitsValidator`/`[DecimalDigits]`:
as regras de validação do `ProductRequest` continuam IGUAIS às do post 6, com as mesmas mensagens.
O resto do tratamento de erros do post 6 continua valendo e não é reexplicado no README (link para o post 6).

## Versões (pin; a rotina confere na web no dia e atualiza se houver patch novo)

| Item | Versão | Observação |
|---|---|---|
| Spring Boot (parent) | **4.2.1** | validada no CI do post 6 (21/12/2026); traz Spring Data 2026.1 (Spring Data MongoDB 5.2.1 / Commons 4.2.1) e o driver Java 5.x |
| spring-boot-starter-data-mongodb | gerenciado pelo Boot | Spring Data MongoDB 5.2.x: exige `BigDecimalRepresentation` e `UuidRepresentation` explícitos (guia 4.x → 5.x) |
| springdoc-openapi-starter-webmvc-ui | **3.3.1** | tag de 23/12/2026, construída com o Boot 4.2.0; plano B: 3.3.0 (validada no post 6) |
| .NET SDK / runtime | 10.0.x (runtime **10.0.16**) | próximo servicing só em 12/01/2027 |
| Microsoft.AspNetCore.OpenApi / Mvc.Testing | **10.0.16** | |
| MongoDB.Driver | **3.14.2** | validado no CI do post 6. confirmado em 24/12 como a tag mais nova do repositório do driver |
| Swashbuckle.AspNetCore.SwaggerUI | **11.0.1** | só a UI |
| xunit / runner / Test.Sdk | 2.9.3 / 3.1.4 / 17.14.1 | iguais aos posts anteriores |
| GitHub Actions | `checkout@v5`, `setup-java@v5`, `setup-dotnet@v5` | |
| ~~MongoDB.EntityFrameworkCore~~ | **NÃO usar** | citar no README -net como alternativa ("se você quer `DbContext`, existe o provider oficial"), sem implementar |
| ~~Querydsl~~ | **NÃO usar** | citar no README -java como a forma de ter consultas tipadas no Spring Data (precisa de plugin APT) |

## O tema em uma frase
O **Spring Data** escreve o repositório por você: uma interface com `findTop20ByStockLessThanOrderByStockAscIdAsc` vira consulta,
`Pageable` vira `skip/limit/sort/count`, `@Version` vira concorrência otimista e `@CreatedDate` vira auditoria. O **MongoDB.Driver** do .NET
não tem repositório pronto (você escreve cada método), mas o **LINQ é da linguagem**: filtro, valor, update e até a agregação são checados pelo
compilador. No Spring, as consultas dinâmicas também já aceitam caminho tipado (`Criteria.where(Product::getPrice)`, novidade do Spring Data 4.1/5.1),
mas o valor é `Object` e a agregação continua em texto.

As peças (cada uma visível num endpoint, num teste ou no CI):
1. **Repositório**: interface sem implementação (Spring Data, *derived queries* + fragmento customizado) x classe escrita à mão sobre `IMongoCollection<T>`.
2. **Paginação com total** (`GET /api/products?page&size&sort`): `Pageable` + `PagedModel` prontos no Spring; parser e envelope à mão no .NET, com o MESMO JSON.
3. **Consulta dinâmica** (`GET /api/products/search`): `Criteria` com *method references* no Spring x `Builders<Product>.Filter` tipado no .NET.
4. **Agregação** (`GET /api/products/stats`): `@Aggregation` com pipeline em string no repositório Spring x LINQ `GroupBy` tipado no .NET.
5. **Concorrência otimista** (`PUT` com `version`): `@Version` pronto no Spring x filtro `{_id, version}` + `MatchedCount` à mão no .NET.
6. **Atualização atômica** (`POST /api/products/{id}/stock-movements`): `findAndModify`/`FindOneAndUpdate` com filtro condicional e `$inc`, sem ler-modificar-gravar (aqui os dois são "prontos"; no Spring o `findAndModify` **incrementa** o `@Version` sozinho, mas **não** atualiza o `@LastModifiedDate`).
7. **Índices declarados no modelo**: `@Indexed` + `MongoPersistentEntityIndexResolver` no Spring x `CreateIndexModel` com expressões tipadas no .NET; definição IDÊNTICA (`sku_unique` e `price_asc`).
8. **Auditoria**: `@CreatedDate`/`@LastModifiedDate` + `@EnableMongoAuditing` no Spring x atribuição explícita no .NET.

### Item obrigatório da série: "o que um lado tem pronto e o outro precisa codar à mão" (nos DOIS sentidos)

| Recurso | Tem pronto | No outro lado, à mão | Onde fica observável |
|---|---|---|---|
| **Paginação com `page`/`size`/`sort` e total** | **Spring**: `Pageable` resolvido da query string pelo `PageableHandlerMethodArgumentResolver` (com `max-page-size`, página negativa → 0, valor não numérico → padrão), `Page<T>` com contagem e `PagedModel` no JSON. Bônus: o `PageableExecutionUtils` **pula o `count`** quando a página veio incompleta (usado na busca; o `findAll(Pageable)` pronto conta sempre) | **.NET**: `PageRequestParser` (~60 linhas) que imita as MESMAS regras do resolver do Spring (tabela da peça 2), `PagedResponse<T>` com o envelope `{content, page:{size,number,totalElements,totalPages}}` e a mesma otimização do `count` | smoke: as mesmas URLs (`size=500`, `page=-1`, `size=abc`, `sort=price,desc&sort=name`) dão o MESMO `page` nos dois; testes do parser no .NET e do controller no Java com os MESMOS casos |
| **Concorrência otimista** | **Spring**: `@Version Long version` na entidade. `save()` filtra por `_id` + `version`, incrementa e lança `OptimisticLockingFailureException` se ninguém casou | **.NET**: `ReplaceOneAsync`/`UpdateOneAsync` com filtro `Id == id && Version == expected`, `$inc` na versão e, se `MatchedCount == 0`, uma leitura para decidir entre 404 e 409 | smoke: dois PUTs com a mesma `version` → 200 e depois **409 `Version conflict`** nos dois |
| **Métodos de consulta derivados do nome** (`findBySku`, `findTop20ByStockLessThanOrderByStockAscIdAsc`) | **Spring**: só a assinatura na interface; o `PartTree` monta a consulta (e valida o nome no startup: método com propriedade inexistente derruba o contexto) | **.NET**: um método por consulta no repositório, com `Find(p => p.Sku == sku)` | `GET /api/products/by-sku/{sku}` e `GET /api/products/low-stock` iguais nos dois; teste no Java que cria o `PartTree` de cada método |
| **Auditoria `createdAt`/`updatedAt`** | **Spring**: `@CreatedDate`/`@LastModifiedDate` + `@EnableMongoAuditing` | **.NET**: `CreatedAt = UpdatedAt = clock.Now` no insert, `Set(p => p.UpdatedAt, ...)` em cada update | smoke: `createdAt` não muda no PUT; `updatedAt` muda |
| **Agregação tipada de ponta a ponta** | **.NET**: `AsQueryable().GroupBy(_ => 1).Select(g => new { Count = g.Count(), ... })` vira `$group` com os nomes certos; renomeou a propriedade, não compila | **Spring**: `@Aggregation(pipeline = { "{ $group: ... }" })`, texto JSON com **nomes BSON**. À mão: `StatsPipelineFieldsTest`, um teste-guarda que extrai cada `'$campo'` do pipeline e confere no `MongoMappingContext` que é um campo persistente de `Product` | `GET /api/products/stats` igual nos dois; o teste-guarda no Java e o teste do pipeline renderizado no .NET |
| **Valor da consulta checado pelo compilador** | **.NET**: `Filter.Gte(p => p.Price, min)` só aceita `decimal`; `Filter.Gte(p => p.Price, "dez")` não compila | **Spring**: `Criteria.where(Product::getPrice).gte(Object)` confere o nome do campo, não o tipo do valor. À mão: a assinatura do fragmento (`BigDecimal minPrice`) é quem garante | teste no Java (`QueryValueTypeIsNotCheckedTest`): `gte("dez")` compila e passa pelo `QueryMapper` |

README: **"O que o .NET não tem pronto (e tudo bem)"** no repo -net (paginação, versão otimista, métodos derivados, auditoria) e
**"O que o Spring não tem pronto (e tudo bem)"** no repo -java (agregação tipada e valor checado; dizer com todas as letras que o NOME do campo já é tipado
desde o Spring Data 4.1; citar Querydsl como o passo seguinte), cada um citando a seção do irmão em uma linha. O artigo destaca a tabela.

## Domínio e documento

Catálogo de produtos. Banco `lkd`, coleção `products`. **O documento ganha três campos neste post** (é o tema):
```
{ _id: ObjectId, name: string, sku: string, price: decimal128, stock: int32,
  createdAt: date (UTC, ms), updatedAt: date (UTC, ms), version: int64 }
```
Sem `_class`. Ordem dos campos no BSON: a acima (os dois lados declaram as propriedades nessa ordem).
- Documentos antigos do compose central (posts 1 a 6, sem `updatedAt`/`version`): a leitura NÃO pode quebrar. Java: `Long version` e
  `Instant updatedAt` nulos; .NET: `long Version` com `[BsonDefaultValue(0L)]` e `DateTime? UpdatedAt`. O JSON de um documento antigo sai com
  `"version": 0` nos dois (Java: o `ProductResponse` converte `null` → `0`) e `"updatedAt": null`.
  Escrita em documento antigo (PUT com `version: 0` ou movimento de estoque): o filtro de versão precisa casar também com o campo ausente
  (`version: 0` OU `version: {$exists: false}`), e a primeira gravação cria `version: 1` como **int64**. Pegadinha Java: `save()` de uma entidade
  com `version == null` é tratado como **insert** (entidade "nova") e daria chave duplicada em `_id`; por isso, quando a entidade carregada tem
  `version` nulo, o service usa `mongoTemplate.findAndModify` com esse filtro em vez do `save()`. README cita em 2 linhas. Teste nos dois.
- JSON (camelCase, nesta ordem): `{"id","name","sku","price":199.90,"stock","createdAt":"...Z","updatedAt":"...Z","version":0}`
  (escala do decimal preservada; datas ISO-8601 UTC com `Z`, como nos posts anteriores).

Correlation id, `/health`, ProblemDetails, chave de API, Swagger: iguais ao post #6.

## Arquitetura
```
ProductController ─> ProductService ─> ProductRepository ─────────────> MongoDB (sku_unique, price_asc)
                                        Java: interface MongoRepository + fragmento ProductSearchRepository(Impl) com MongoTemplate
                                        .NET: MongoProductRepository (classe) sobre IMongoCollection<Product>
```
- **Java**: `ProductRepository extends MongoRepository<Product, String>, ProductSearchRepository`. O fragmento `ProductSearchRepository`
  tem `search(...)` e `applyStockMovement(...)`, implementados em `ProductSearchRepositoryImpl` (sufixo `Impl`, composição pronta do Spring
  Data; comentar). Derived queries e `@Aggregation` ficam na interface principal.
- **.NET**: `IProductRepository` + `MongoProductRepository`, um método por operação, todas assíncronas com `CancellationToken`.
- Nenhum try/catch em controller (lição do post 6). Traduções de exceção ficam no repository/service:
  `DuplicateKeyException`/`MongoWriteException(DuplicateKey)` → `DuplicateSkuException`; `OptimisticLockingFailureException` → `VersionConflictException`.

## Endpoints

| Método | Rota | Auth | Resposta |
|---|---|---|---|
| GET | /health | não | 200 `{"status":"UP","stack":"spring-boot-4"}` / `"aspnetcore-10"` |
| GET | /api/products?page&size&sort | não | 200 página (peça 2) / 400 (`sort` com campo fora da lista) |
| GET | /api/products/search?q&minPrice&maxPrice&inStock&page&size&sort | não | 200 página / 400 |
| GET | /api/products/by-sku/{sku} | não | 200 / 404 |
| GET | /api/products/low-stock?threshold=N | não | 200 lista (até 20) / 400 |
| GET | /api/products/stats | não | 200 estatísticas |
| GET | /api/products/{id} | não | 200 / 404 |
| POST | /api/products | X-Api-Key | 201 + Location / 400 / 401 / 409 (SKU) |
| PUT | /api/products/{id} | X-Api-Key | 200 / 400 / 401 / 404 / 409 (SKU ou versão) |
| POST | /api/products/{id}/stock-movements | X-Api-Key | 200 / 400 / 401 / 404 / 409 (estoque) |
| DELETE | /api/products/{id} | X-Api-Key | 204 / 401 / 404 |

Rotas literais (`search`, `by-sku`, `low-stock`, `stats`) vêm ANTES de `{id}` na resolução: os dois frameworks já priorizam segmento literal
sobre variável; conferir com teste (`GET /api/products/stats` não pode cair no `{id}` e dar 404).

### Peça 2 — Paginação (as regras do resolver do Spring, imitadas à mão no .NET)

Resposta (Spring: `new PagedModel<>(page.map(ProductResponse::from))`, que é o formato "via DTO" do Spring Data; .NET: `PagedResponse<T>`):
```json
{
  "content": [ { "id": "...", "name": "...", "...": "..." } ],
  "page": { "size": 20, "number": 0, "totalElements": 53, "totalPages": 3 }
}
```
Regras (Java: `@PageableDefault(size = 20, sort = "id")` + `spring.data.web.pageable.max-page-size=100`; .NET: `PageRequestParser`):

| Entrada | Resultado |
|---|---|
| `page` ausente, vazio, não numérico (`abc`) ou negativo | 0 |
| `size` ausente, vazio, não numérico, ou < 1 | 20 |
| `size` > 100 | 100 (ajusta em silêncio, sem erro) |
| `page` além do fim | `content: []`, totais corretos, `number` = página pedida |
| `totalPages` | `ceil(totalElements / size)`; 0 quando não há elementos |
| `sort` ausente | `id` asc |
| `sort=price,desc` | price desc |
| `sort=price,name,desc` | price desc, name desc (a direção no fim vale para as propriedades daquele parâmetro) |
| `sort=price,desc&sort=name` | price desc, name asc (parâmetros repetidos se somam, na ordem) |
| `sort=price,DESC` / `sort=price,Asc` | direção sem diferenciar maiúsculas |
| `sort=price,sideways` | `sideways` é tratado como **propriedade** (não é direção) → cai na lista branca → 400 |
| `sort=` (vazio) ou `sort=,` | ignorado (vale o padrão `id` asc) |
| propriedade fora de `createdAt, id, name, price, stock` | **400** de validação: `errors.sort: ["sort must be one of: createdAt, id, name, price, stock"]` |

- **Desempate estável:** se `id` não estiver no `sort`, os dois acrescentam `_id` asc no fim (senão páginas com preços iguais repetem ou
  pulam itens). Java: à mão no service (`pageable.getSort().and(Sort.by("id"))`) — o Spring não faz isso sozinho, comentar.
- `id` no `sort` vira `_id` no Mongo (Spring: pronto pelo mapeamento; .NET: no mapa de campos do parser, `"id" => p => p.Id`).
- Lista branca: Java em `SortWhitelist` chamado pelo service, lançando `InvalidSortException extends ErrorResponseException` com o
  `errors` no formato do 400 de validação do post 6 (mesmo `title`, `detail`, `type`). .NET: o parser lança `InvalidSortException` e o
  `GlobalExceptionHandler` escreve um `ValidationProblemDetails` com o mesmo formato (nenhuma decisão no controller). Chave: `sort`.
- `count`: Java usa o `PageableExecutionUtils.getPage(list, pageable, () -> mongoTemplate.count(...))` no fragmento de busca e o
  `findAll(Pageable)` pronto na listagem. .NET implementa a mesma regra: se `offset == 0 && content.Count < size` → total = `content.Count`;
  se `content.Count > 0 && content.Count < size` → total = `offset + content.Count`; senão `CountDocumentsAsync`. Teste unitário da regra.
- .NET: `page`, `size` e `sort` são lidos como `string?`/`string[]` (não `int?`), senão `size=abc` vira erro de binding (400) em vez de "padrão".
  Comentar: "é exatamente o que o resolver do Spring faz por dentro".

### Peça 3 — Busca dinâmica (`GET /api/products/search`)

| Parâmetro | Regra | Erro (400 de validação, chave = nome do parâmetro) |
|---|---|---|
| `q` | opcional; `name` contém `q`, sem diferenciar maiúsculas | mais de 100 caracteres → `q must have at most 100 characters` |
| `minPrice` | opcional; `price >= minPrice` | < 0 → `minPrice must be greater than or equal to 0` |
| `maxPrice` | opcional; `price <= maxPrice` | < 0 → `maxPrice must be greater than or equal to 0` |
| `inStock` | opcional; `true` → `stock > 0`; `false` → `stock == 0`; ausente → sem filtro | valor que não é booleano → 400 com corpo livre (como o `limit=abc` do post 6) |
| `page`, `size`, `sort` | peça 2 | peça 2 |

- `minPrice > maxPrice` → página vazia (sem erro).
- Filtro vazio (nenhum parâmetro) = todos.
- **`q` vira regex com escape IDÊNTICO nos dois** (senão `q=.` casa tudo num lado e nada no outro): escapar cada caractere de
  `\ ^ $ . | ? * + ( ) [ ] { } -` com `\`, e usar a opção `i`. NÃO usar `Pattern.quote` (gera `\Q...\E`) nem `Regex.Escape` (escapa espaço e `#`):
  cada lado tem uma função `RegexEscaper.escape` de 5 linhas e o MESMO teste de tabela (`a.b`, `(x)`, `c++`, `50%`, `[A-Z]`, `x\y`, `ção`).
  O LINQ `p.Name.ToLower().Contains(q)` do driver NÃO é usado para isso (gera regex com escape próprio e o `ToLower` tem outra semântica
  de Unicode); README cita.
- **Java**: `ProductSearchRepositoryImpl.search(filter, pageable)` monta `new Criteria()` e vai somando `Criteria.where(Product::getPrice).gte(min)`
  etc. (caminho tipado: `TypedPropertyPath`, desde o Spring Data MongoDB 5.1); `Query.with(pageable)`; `mongoTemplate.find` + `PageableExecutionUtils`.
  SEM classe de constantes com nomes de campos: o *method reference* já resolve.
  Atenção: dois limites no MESMO campo (`price >= min` e `price <= max`) precisam ir no MESMO `Criteria.where("price").gte(min).lte(max)`;
  dois `where("price")` encadeados com `andOperator` funcionam, mas `.and("price")` duas vezes lança `InvalidMongoDbApiUsageException`. Pegadinha.
- **.NET**: `IQueryable<Product> query = collection.AsQueryable(); if (min is not null) query = query.Where(p => p.Price >= min); ...`;
  o `q` entra como `Builders<Product>.Filter.Regex(p => p.Name, new BsonRegularExpression(escaped, "i"))` aplicado com
  `collection.Find(filter)` **ou** tudo em `FilterDefinition` composto — escolher UM caminho e explicar no README. Recomendação: **filtro
  com `Builders<Product>.Filter` (`&=`)** para a busca, porque ele também serve para o `CountDocumentsAsync`, e **LINQ** para a agregação
  (peça 4). As duas formas são tipadas.
- `minPrice`/`maxPrice` comparados como **Decimal128** nos dois (Java: `BigDecimal` + `spring.data.mongodb.representation.big-decimal: decimal128`; .NET: `decimal` com `[BsonRepresentation(BsonType.Decimal128)]`). Pegadinha: sem isso o Spring Data 5 compara com string
  (ou recusa) e o filtro de preço não acha nada.

### Peça 4 — Estatísticas (`GET /api/products/stats`)
```json
{ "count": 53, "totalStock": 5300, "avgPrice": 104.95, "minPrice": 10.00, "maxPrice": 199.90 }
```
- Sobre a coleção inteira. Coleção vazia: `{"count":0,"totalStock":0,"avgPrice":null,"minPrice":null,"maxPrice":null}`.
- `avgPrice` = média arredondada a 2 casas **no banco** (`$round: [ {$avg: "$price"}, 2 ]`), Decimal128. `totalStock` é int64 no JSON
  (soma de int32 pode passar de 2^31 no compose central).
- Documentos sem `price` (não existem na série, mas) são ignorados pelo `$avg`/`$min`/`$max`: comportamento do Mongo, igual nos dois.
- **Java**: na interface do repositório,
  ```java
  @Aggregation(pipeline = {
      "{ $group: { _id: null, count: { $sum: 1 }, totalStock: { $sum: '$stock' }, avgPrice: { $avg: '$price' }, minPrice: { $min: '$price' }, maxPrice: { $max: '$price' } } }",
      "{ $project: { _id: 0, count: 1, totalStock: 1, avgPrice: { $round: ['$avgPrice', 2] }, minPrice: 1, maxPrice: 1 } }"
  })
  Optional<ProductStats> stats();   // vazio → coleção vazia
  ```
  `ProductStats` é um record com `BigDecimal` + `@Field(targetType = DECIMAL128)` onde precisa. Comentário: os nomes aqui são **BSON**,
  e nenhum compilador confere.
- **.NET**: LINQ `collection.AsQueryable().GroupBy(_ => 1).Select(g => new { Count = g.Count(), TotalStock = g.Sum(p => (long)p.Stock),
  AvgPrice = g.Average(p => p.Price), MinPrice = g.Min(p => p.Price), MaxPrice = g.Max(p => p.Price) })` e o arredondamento: tentar
  `Math.Round(g.Average(p => p.Price), 2)` dentro do `Select` (o LINQ3 do driver traduz para `$round`?) — **incerteza**: se o driver não traduzir,
  usar um `PipelineDefinition` com `$project` + `$round` via `AppendStage` e anotar no validacao-net. Plano B ruim (NÃO usar): arredondar
  em memória (muda o resultado em casos de `.xx5` por causa do modo de arredondamento; o Mongo usa *round half to even* para Decimal128).
- **Escala no JSON:** o `$round` de Decimal128 pode devolver `105` ou `105.0` em vez de `105.00`. Os dois lados serializam o que o banco
  devolveu, sem normalizar. O smoke só confere tipos e `minPrice <= avgPrice <= maxPrice`. Anotar o que apareceu no CI.

### Peça 5 — Concorrência otimista (`PUT /api/products/{id}`)
Request: `ProductUpdateRequest { name, sku, price, stock, version }` — as quatro regras do post 6 (mesmas mensagens) +
`version`: obrigatório → `version is required`; `>= 0` → `version must be greater than or equal to 0`.

| Situação | Resposta |
|---|---|
| id existe e `version` = versão atual | 200, documento com `version + 1`, `updatedAt` novo, `createdAt` intacto |
| id existe e `version` diferente | **409** `Version conflict`, detail `Product '<id>' was modified by another request (expected version <v>).`, extensão `"expectedVersion": <v>` |
| id não existe (ou não é ObjectId) | 404 `Product not found` (antes do 409) |
| SKU de outro produto | 409 `SKU already exists` (post 6) |
| corpo inválido | 400 (antes do 404, como no post 6) |

- `type` do 409 de versão: `https://tools.ietf.org/html/rfc9110#section-15.5.10`. Header `ETag`/`If-Match` **não** são usados (o artigo cita como
  evolução natural: `ETag: "<version>"` + `If-Match` → 412).
- **Java (pronto)**: o service carrega (`findById` → 404), copia os campos do request para a entidade carregada, faz `entity.setVersion(request.version())`
  e `repository.save(entity)`. O Spring Data filtra por `_id` + `version`, incrementa e lança `OptimisticLockingFailureException`, traduzida no
  service para `VersionConflictException(id, expected)` (`ErrorResponseException`, sem `@ExceptionHandler`, igual ao post 6). A auditoria
  atualiza `updatedAt`. Comentário: por que NÃO montar uma entidade nova a partir do request (perderia `createdAt` e a auditoria a trataria como nova).
- **.NET (à mão)**: `UpdateOneAsync(p => p.Id == id && p.Version == expected, Update.Set(...name, sku, price, stock).Set(p => p.UpdatedAt, now).Inc(p => p.Version, 1))`.
  `MatchedCount == 0` → `FindAsync(p => p.Id == id)`: não existe → 404; existe → 409 de versão. Depois do sucesso, devolve o documento atualizado
  (`FindOneAndUpdateAsync` com `ReturnDocument.After` faz as duas coisas numa ida só: usar ele).
- Documento antigo sem `version`: ver "Domínio". Request com `version: 0` num documento sem o campo → 200 com `version: 1`.

### Peça 6 — Movimento de estoque atômico (`POST /api/products/{id}/stock-movements`)
Request `{ "delta": -3 }`: obrigatório → `delta is required`; entre -1000 e 1000 → `delta must be between -1000 and 1000` (zero vale: só incrementa a versão).

- Uma ida ao banco: `findAndModify`/`FindOneAndUpdate` com filtro `{ _id: id, stock: { $gte: -delta, $lte: 100000 - delta } }` (para `delta < 0`
  só o `$gte` importa, para `delta > 0` só o `$lte`; os dois lados mandam os dois limites sempre), update `{ $inc: { stock: delta, version: 1 }, $set: { updatedAt: now } }`,
  retorno do documento **depois** da alteração. 200 com o produto.
- O `$inc` da versão usa **int64** (no Java o Spring Data já manda `1L`; no .NET a propriedade já é `long`): `$inc` com int32 num campo ausente cria int32, e o documento
  ficaria com `version` de tipo diferente do gravado pelo `@Version`/insert. O CI confere o tipo.
- Se nada casou: lê o documento. Não existe → 404. Existe → **409** `Stock movement rejected`, detail
  `Product '<id>' has <stock> in stock; a movement of <delta> would leave it outside 0..100000.`, extensões `"stock": <stock>`, `"delta": <delta>`.
- **Java**: `mongoTemplate.findAndModify(query, update, FindAndModifyOptions.options().returnNew(true), Product.class)` com
  `new Update().inc(Product::getStock, delta).set(Product::getUpdatedAt, now)`. **Conteúdo:** o `$inc` da versão NÃO é escrito: a entidade tem
  `@Version` e o update não mexe nele, então o Spring Data acrescenta `$inc: { version: 1L }` sozinho (int64, inclusive em documento antigo). Mas ele
  não **confere** a versão (nem deveria: o filtro condicional é que protege) e não passa pela auditoria: o `updatedAt` é à mão. Teste.
- **.NET**: `FindOneAndUpdateAsync(filter tipado, Builders<Product>.Update.Inc(p => p.Stock, delta).Inc(p => p.Version, 1).Set(p => p.UpdatedAt, now),
  new FindOneAndUpdateOptions<Product> { ReturnDocument = ReturnDocument.After })`.
- README (as duas): seção **"Por que não ler, somar e gravar?"** com o diagrama de corrida (duas requisições leem 10, uma grava 7 e outra 12) e
  como o filtro condicional resolve. O k6 prova (ver load.js): 50 VUs fazendo +1/-1 nos mesmos 5 produtos e o estoque final igual ao inicial.

### Peça 7 — Índices declarados no modelo (definição IDÊNTICA nos dois)
| Nome | Chave | Opções |
|---|---|---|
| `sku_unique` | `{ sku: 1 }` | `unique: true` (o MESMO do post 6) |
| `price_asc` | `{ price: 1 }` | nenhuma |

- **Java**: `@Indexed(name = "sku_unique", unique = true)` em `sku` e `@Indexed(name = "price_asc")` em `price`, com
  `spring.data.mongodb.auto-index-creation: false` e um `IndexInitializer` (`ApplicationRunner`) que usa o **pronto** do Spring Data:
  `new MongoPersistentEntityIndexResolver(mappingContext).resolveIndexFor(Product.class)` → `mongoTemplate.indexOps(Product.class).createIndex(def)`
  para cada um. É o caminho que a documentação do Spring Data recomenda desde que a criação automática ficou desligada por padrão (3.0); comentar.
  Teste unitário (sem banco): o resolver devolve exatamente os dois índices, com nome, chave e `unique`. Conferir que o `IndexDefinition` não manda
  `sparse: false`/`background` explícitos (opção diferente da criada pelo .NET = `IndexOptionsConflict` no compose central).
- **.NET**: `IndexInitializer : IHostedService` com `Indexes.CreateManyAsync([ new(IndexKeys.Ascending(p => p.Sku), new() { Name = "sku_unique", Unique = true }),
  new(IndexKeys.Ascending(p => p.Price), new() { Name = "price_asc" }) ])`.
- Falha por SKUs repetidos (11000) no `sku_unique`: WARN em pt-BR e continua (igual ao post 6; o `price_asc` é criado num comando separado,
  para não depender do outro). Outro erro derruba o startup.
- CI imprime `db.products.getIndexes()` e falha se faltar `sku_unique` ou `price_asc`.

### Peça 8 — Auditoria
- **Java**: `@EnableMongoAuditing` numa `@Configuration` (NÃO na classe `*Application`, senão os `@WebMvcTest` tentam subir a auditoria sem
  `MappingContext`: lição a confirmar), `@CreatedDate Instant createdAt`, `@LastModifiedDate Instant updatedAt`. Um `DateTimeProvider` com
  `Instant.now().truncatedTo(ChronoUnit.MILLIS)` (o BSON date só guarda ms; sem truncar, a resposta do POST mostraria microssegundos que o GET
  não mostra). Pegadinha registrada no post 1? Conferir; se não, é nova.
- **.NET**: `TimeProvider` injetado (pronto no .NET 8+, `TimeProvider.System`), truncado para ms com `DateTime` UTC, atribuído no repository.
  Comentar o `TimeProvider` como "pronto do .NET" para testes (no Java, o `DateTimeProvider` cumpre o papel).
- No POST, `createdAt == updatedAt`. Testes com relógio fixo nos dois.

### Validação (reaproveitada do post 6, sem mudanças)
`ProductRequest` (POST) com as regras e mensagens EXATAS do post 6 (name, sku, price, stock), mesmo 400 com `errors` ordenado, mesmo
`Invalid JSON`, mesmo 401 antes de 400. `ProductUpdateRequest` (PUT) = as mesmas + `version`. `StockMovementRequest` = `delta`.
Parâmetros: `threshold` (low-stock) opcional, padrão **5**, entre 0 e 100000 → `threshold must be between 0 and 100000`; `q`, `minPrice`, `maxPrice`
na peça 3. Mesmas técnicas do post 6 (Java: validação embutida do Spring 6.1+ sem `@Validated` na classe; .NET: `[Range]` no parâmetro).

### Diferenças conhecidas mantidas (README cita)
- `traceId` no ProblemDetails do .NET (post 6).
- `inStock=abc`: 400 nos dois, corpo livre (Java `MethodArgumentTypeMismatchException`; .NET erro de binding com `errors.inStock`).

## Configuração
- Java (`application.yml`): `spring.mongodb.uri` (Boot 4), `spring.data.mongodb.auto-index-creation: false`,
  `spring.data.web.pageable.max-page-size: 100`, `spring.data.web.pageable.default-page-size: 20`. `MongoConfig` com
  `DefaultMongoTypeMapper(null)` (post 1). **`spring.data.mongodb.representation.big-decimal: decimal128`** e
  `spring.mongodb.representation.uuid: standard` (propriedades do Boot 4.2; conferir os defaults na tag). O decimal explícito vale também para os
  **parâmetros** do `Criteria` e do `@Aggregation`; o `@Field(targetType = DECIMAL128)` do post 6 continua no campo.
- .NET: `ConnectionStrings:MongoDb`, `Mongo:Database`, `App:ApiKey` como no post 6. `BsonClassMap`/atributos: `[BsonRepresentation(BsonType.Decimal128)]`
  no preço, `[BsonElement]` camelCase (ou `CamelCaseElementNameConvention` registrada uma vez, como nos posts anteriores), `[BsonIgnoreExtraElements]`.

## Swagger / OpenAPI
Padrão `_padrao/swagger.md`. Documentar os parâmetros `page`, `size`, `sort` (array) nas duas listagens. Java: o springdoc reconhece `Pageable`
e gera `page`, `size`, `sort` sozinho se o parâmetro for anotado com `@ParameterObject` (pronto; sem ele aparece como objeto). .NET: os
parâmetros vêm das assinaturas (`string? page, string? size, string[]? sort`) com descrição via `[FromQuery]` + XML docs ou `[Description]`.
Schema da resposta paginada: Java `PagedModel` (o springdoc 3 gera `PagedModelProductResponse`); .NET `PagedResponse<ProductResponse>`.
O smoke confere só que `/api/products/search` e `/api/products/{id}/stock-movements` estão no documento.

## Docker, compose, logs
Igual ao post #6: envs `MONGODB_URI`/`APP_API_KEY` e `ConnectionStrings__MongoDb`/`Mongo__Database`/`App__ApiKey`; porta 8080 interna, 8081 Java,
8082 .NET; `cpus: "2"`, `mem_limit: 1g`; `mongo:8`; k6 no profile `perf`. Compose/projeto = nome do repo; imagem `<repo>:local`; containers
`lkd-acesso-java-*`/`lkd-acesso-net-*`. Java: G1 fixo e log dos coletores. Sem envs novas.
- Log de startup (os dois, INFO, pt-BR): `Índices garantidos: sku_unique, price_asc`.
- Log das consultas (DEBUG, desligado por padrão, README mostra como ligar): Java `logging.level.org.springframework.data.mongodb.core.MongoTemplate=DEBUG`;
  .NET `ClusterConfigurator` + `CommandStartedEvent` logando o comando (só quando `Mongo:LogCommands=true`). Conteúdo do post: ver a consulta
  que o derived query/LINQ gerou. O CI liga nos dois por uma rodada do smoke? **Não** (log enorme); só o README.

## CI (`.github/workflows/ci.yml`)
Copiar do post #6 e trocar só o necessário (no .NET: `Lkd.AcessoDados.sln`; sem a segunda rodada de motor). Gatilhos iguais.
1. `build-test`.
2. `docker-smoke` (`if: ${{ !cancelled() }}`): sobe `mongo app` com `--wait`, roda `scripts/smoke.sh`, imprime e confere os índices
   (`sku_unique` e `price_asc`), imprime 3 documentos (devem ter `updatedAt` e `version` como `Long`/int64: conferir com
   `db.products.findOne({}, {version:1}).version instanceof Long` ou `typeof`/`$type` = `long`), imprime a resposta real de `/api/products/stats`
   e de uma página, logs do app, `down -v`. Java: conferir o G1 no log.

## scripts/smoke.sh — IDÊNTICO nos dois repos (byte a byte)
```bash
#!/usr/bin/env bash
# Smoke test do contrato HTTP — IDÊNTICO nos repos -java e -net.
# Uso: BASE_URL=http://localhost:8081 ./scripts/smoke.sh
set -euo pipefail
BASE_URL="${BASE_URL:-http://localhost:8080}"
API_KEY="${API_KEY:-lkd-demo-key}"
RUN="${RUN:-$(date +%s)}"   # SKUs e nomes únicos por execução (o índice sku_unique recusa repetidos)
fail() { echo "❌ $1" >&2; exit 1; }   # stderr: também aparece quando falha dentro de $(create ...)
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
problem() { # problem <status> <title>: o ProblemDetails padrão da série (post 6)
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
page_is() { # page_is <size> <number> <totalElements> <totalPages> <tamanho do content>
  jq -e --argjson s "$1" --argjson n "$2" --argjson t "$3" --argjson p "$4" --argjson c "$5" \
    '.page == {size: $s, number: $n, totalElements: $t, totalPages: $p} and (.content | length) == $c' "$body" >/dev/null \
    || fail "página inesperada (esperado size=$1 number=$2 total=$3 pages=$4 content=$5): $(jq -c '{page, n: (.content | length)}' "$body")"
}
create() { # create <nome> <sku> <preço> <estoque> -> imprime o id
  code=$(send POST /api/products "{\"name\":\"$1\",\"sku\":\"$2\",\"price\":$3,\"stock\":$4}")
  [ "$code" = 201 ] || fail "POST $2 devolveu $code: $(cat "$body")"
  jq -r .id "$body"
}

# --- CRUD, documento novo e auditoria ---------------------------------------------------------
M="smk$RUN"   # marcador no nome: a busca por q=$M acha só os produtos desta execução
id_a=$(create "Teclado $M" "SA-$RUN" 199.90 10)
grep -qi '^location:' "$hdr" || fail "201 sem header Location"
grep -q '"price":199.90' "$body" || fail "escala do decimal perdida (esperado 199.90): $(cat "$body")"
jq -e '.version == 0 and (.createdAt | endswith("Z")) and .updatedAt == .createdAt' "$body" >/dev/null \
  || fail "POST deveria nascer com version 0 e updatedAt == createdAt: $(cat "$body")"
created_at=$(jq -r .createdAt "$body")
id_b=$(create "Mouse $M" "SB-$RUN" 49.90 0)
id_c=$(create "Monitor $M" "SC-$RUN" 899.00 3)
ok "POST x3 -> 201 (version 0, createdAt == updatedAt)"

code=$(send POST /api/products "{\"name\":\"Outro\",\"sku\":\"SA-$RUN\",\"price\":5,\"stock\":1}")
[ "$code" = 409 ] || fail "SKU duplicado devolveu $code (esperado 409)"
problem 409 "SKU already exists"
ok "SKU duplicado -> 409 (índice sku_unique)"

# --- Peça 1: consultas derivadas do nome -------------------------------------------------------
code=$(get "/api/products/by-sku/SA-$RUN")
[ "$code" = 200 ] || fail "by-sku devolveu $code"
jq -e --arg id "$id_a" '.id == $id' "$body" >/dev/null || fail "by-sku trouxe outro produto: $(cat "$body")"
code=$(get "/api/products/by-sku/NAO-EXISTE-$RUN")
[ "$code" = 404 ] || fail "by-sku inexistente devolveu $code"
problem 404 "Product not found"
ok "by-sku -> 200 e 404"

code=$(get "/api/products/low-stock?threshold=1")
[ "$code" = 200 ] || fail "low-stock devolveu $code"
jq -e --arg id "$id_b" 'type == "array" and length <= 20 and all(.[]; .stock < 1) and any(.[]; .id == $id)' "$body" >/dev/null \
  || fail "low-stock inesperado: $(head -c 300 "$body")"
jq -e '[.[].stock] == ([.[].stock] | sort)' "$body" >/dev/null || fail "low-stock fora de ordem de estoque"
code=$(get "/api/products/low-stock?threshold=-1")
[ "$code" = 400 ] || fail "threshold=-1 devolveu $code"
errors '{"threshold":["threshold must be between 0 and 100000"]}'
ok "low-stock -> lista ordenada por estoque e 400 fora da faixa"

# --- Peça 2: paginação (regras do resolver do Spring, iguais nos dois) -----------------------------
code=$(get "/api/products/search?q=$M&size=2&sort=price,desc")
[ "$code" = 200 ] || fail "search devolveu $code: $(cat "$body")"
page_is 2 0 3 2 2
jq -e '[.content[].price] == [899.00, 199.90]' "$body" >/dev/null || fail "ordem price desc inesperada: $(jq -c '[.content[].price]' "$body")"
code=$(get "/api/products/search?q=$M&size=2&page=1&sort=price,desc")
page_is 2 1 3 2 1
jq -e '.content[0].price == 49.90' "$body" >/dev/null || fail "página 1 inesperada: $(jq -c . "$body")"
code=$(get "/api/products/search?q=$M&size=2&page=9")
page_is 2 9 3 2 0
ok "páginas 0, 1 e além do fim com totais"

code=$(get "/api/products/search?q=$M&size=500")
page_is 100 0 3 1 3
code=$(get "/api/products/search?q=$M&size=abc&page=-1")
page_is 20 0 3 1 3
code=$(get "/api/products/search?q=$M&size=0&page=abc")
page_is 20 0 3 1 3
ok "size=500 -> 100, size abc/0 -> 20, page -1/abc -> 0"

code=$(get "/api/products/search?q=$M&sort=stock,desc&sort=name")
[ "$code" = 200 ] || fail "sort repetido devolveu $code"
jq -e '[.content[].stock] == [10, 3, 0]' "$body" >/dev/null || fail "sort=stock,desc&sort=name inesperado: $(jq -c '[.content[].stock]' "$body")"
code=$(get "/api/products/search?q=$M&sort=name,DESC")
jq -e '[.content[].name | split(" ")[0]] == ["Teclado", "Mouse", "Monitor"]' "$body" >/dev/null || fail "sort=name,DESC inesperado: $(jq -c '[.content[].name]' "$body")"
code=$(get "/api/products/search?q=$M&sort=")
[ "$code" = 200 ] || fail "sort vazio devolveu $code"
jq -e --arg a "$id_a" --arg b "$id_b" --arg c "$id_c" '[.content[].id] == [$a, $b, $c]' "$body" >/dev/null || fail "sort padrão (id asc) inesperado"
ok "sort repetido, direção sem caixa e padrão id asc"

for bad in "sort=preco" "sort=price,sideways"; do
  code=$(get "/api/products?$bad")
  [ "$code" = 400 ] || fail "$bad devolveu $code (esperado 400)"
  problem 400 "One or more validation errors occurred."
  errors '{"sort":["sort must be one of: createdAt, id, name, price, stock"]}'
done
ok "sort fora da lista branca -> 400 errors.sort"

code=$(get "/api/products?size=1")
[ "$code" = 200 ] || fail "lista devolveu $code"
jq -e '.page.size == 1 and .page.number == 0 and .page.totalElements >= 3 and (.content | length) == 1' "$body" >/dev/null \
  || fail "lista paginada inesperada: $(jq -c '.page' "$body")"
ok "GET /api/products paginado"

# --- Peça 3: busca dinâmica ---------------------------------------------------------------------
code=$(get "/api/products/search?q=$M&minPrice=50&maxPrice=900")
jq -e '.page.totalElements == 2 and all(.content[]; .price >= 50 and .price <= 900)' "$body" >/dev/null || fail "faixa de preço inesperada: $(jq -c . "$body")"
code=$(get "/api/products/search?q=$M&inStock=false")
jq -e --arg id "$id_b" '.page.totalElements == 1 and .content[0].id == $id' "$body" >/dev/null || fail "inStock=false inesperado"
code=$(get "/api/products/search?q=$M&inStock=true")
jq -e '.page.totalElements == 2 and all(.content[]; .stock > 0)' "$body" >/dev/null || fail "inStock=true inesperado"
code=$(get "/api/products/search?q=$(echo "$M" | tr 'a-z' 'A-Z')")
jq -e '.page.totalElements == 3' "$body" >/dev/null || fail "q deveria ignorar maiúsculas"
code=$(get "/api/products/search?q=$M&minPrice=900&maxPrice=50")
jq -e '.page.totalElements == 0' "$body" >/dev/null || fail "minPrice > maxPrice deveria dar página vazia"
code=$(get "/api/products/search?q=.%2A")
[ "$code" = 200 ] || fail "q com metacaracteres devolveu $code"
jq -e '.page.totalElements == 0' "$body" >/dev/null || fail "q='.*' deveria ser literal (escape da regex): veio $(jq -c .page "$body")"
code=$(get "/api/products/search?minPrice=-1")
[ "$code" = 400 ] || fail "minPrice=-1 devolveu $code"
errors '{"minPrice":["minPrice must be greater than or equal to 0"]}'
code=$(get "/api/products/search?inStock=talvez")
[ "$code" = 400 ] || fail "inStock=talvez devolveu $code"
ok "busca: faixa de preço, estoque, caixa, regex literal e erros de parâmetro"

# --- Peça 4: estatísticas -------------------------------------------------------------------------
code=$(get "/api/products/stats")
[ "$code" = 200 ] || fail "stats devolveu $code"
jq -e '.count >= 3 and .totalStock >= 13 and (.avgPrice | type) == "number"
  and .minPrice <= .avgPrice and .avgPrice <= .maxPrice' "$body" >/dev/null || fail "stats inesperado: $(cat "$body")"
ok "stats ($(jq -c . "$body"))"

# --- Peça 5: concorrência otimista ----------------------------------------------------------------
sleep 1   # garante updatedAt diferente de createdAt (precisão de ms)
code=$(send PUT "/api/products/$id_a" "{\"name\":\"Teclado 2 $M\",\"sku\":\"SA-$RUN\",\"price\":149.90,\"stock\":5,\"version\":0}")
[ "$code" = 200 ] || fail "PUT com a versão certa devolveu $code: $(cat "$body")"
jq -e --arg c "$created_at" '.version == 1 and .createdAt == $c and .updatedAt != $c and .stock == 5' "$body" >/dev/null \
  || fail "PUT deveria dar version 1, manter createdAt e mudar updatedAt: $(cat "$body")"
code=$(send PUT "/api/products/$id_a" "{\"name\":\"Teclado 3 $M\",\"sku\":\"SA-$RUN\",\"price\":139.90,\"stock\":5,\"version\":0}")
[ "$code" = 409 ] || fail "PUT com versão velha devolveu $code (esperado 409): $(cat "$body")"
problem 409 "Version conflict"
jq -e '.expectedVersion == 0' "$body" >/dev/null || fail "409 sem expectedVersion: $(cat "$body")"
code=$(get "/api/products/$id_a")
jq -e '.version == 1 and .name == "Teclado 2 '"$M"'"' "$body" >/dev/null || fail "o PUT recusado não pode ter gravado: $(cat "$body")"
code=$(send PUT "/api/products/000000000000000000000000" '{"name":"X","sku":"XYZ-1","price":1,"stock":1,"version":0}')
[ "$code" = 404 ] || fail "PUT inexistente devolveu $code"
code=$(send PUT "/api/products/$id_a" '{"name":"X","sku":"XYZ-1","price":1,"stock":1}')
[ "$code" = 400 ] || fail "PUT sem version devolveu $code"
errors '{"version":["version is required"]}'
code=$(send PUT "/api/products/$id_b" "{\"name\":\"Mouse\",\"sku\":\"SA-$RUN\",\"price\":1,\"stock\":0,\"version\":0}")
[ "$code" = 409 ] || fail "PUT para SKU de outro produto devolveu $code"
problem 409 "SKU already exists"
ok "PUT: 200 com version+1, 409 de versão sem gravar, 404, 400 sem version, 409 de SKU"

# --- Peça 6: movimento de estoque atômico ----------------------------------------------------------
code=$(send POST "/api/products/$id_c/stock-movements" '{"delta":-2}')
[ "$code" = 200 ] || fail "movimento -2 devolveu $code: $(cat "$body")"
jq -e '.stock == 1 and .version == 1' "$body" >/dev/null || fail "movimento deveria dar stock 1 e version 1: $(cat "$body")"
code=$(send POST "/api/products/$id_c/stock-movements" '{"delta":-5}')
[ "$code" = 409 ] || fail "movimento além do estoque devolveu $code (esperado 409)"
problem 409 "Stock movement rejected"
jq -e '.stock == 1 and .delta == -5' "$body" >/dev/null || fail "409 de estoque sem as extensões: $(cat "$body")"
code=$(send POST "/api/products/$id_c/stock-movements" '{"delta":1001}')
[ "$code" = 400 ] || fail "delta 1001 devolveu $code"
errors '{"delta":["delta must be between -1000 and 1000"]}'
code=$(send POST "/api/products/000000000000000000000000/stock-movements" '{"delta":1}')
[ "$code" = 404 ] || fail "movimento em produto inexistente devolveu $code"
code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -X POST -H "$ct" --data-binary '{"delta":1}' "$BASE_URL/api/products/$id_c/stock-movements")
[ "$code" = 401 ] || fail "movimento sem chave devolveu $code"
code=$(get "/api/products/$id_c")
jq -e '.stock == 1 and .version == 1' "$body" >/dev/null || fail "o movimento recusado não pode ter gravado: $(cat "$body")"
ok "movimento: 200 atômico (version+1), 409 sem gravar, 400, 404, 401"

# --- Rotas literais x {id} e limpeza ------------------------------------------------------------------
code=$(get "/api/products/nao-e-objectid")
[ "$code" = 404 ] || fail "id inválido devolveu $code"
problem 404 "Product not found"
for id in "$id_a" "$id_b" "$id_c"; do
  code=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -H "X-Api-Key: $API_KEY" "$BASE_URL/api/products/$id")
  [ "$code" = 204 ] || fail "DELETE devolveu $code"
done
code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -X DELETE -H "X-Api-Key: $API_KEY" "$BASE_URL/api/products/$id_a")
[ "$code" = 404 ] || fail "DELETE repetido devolveu $code"
ok "id inválido -> 404; DELETE -> 204, repetido -> 404"

# Deixa um produto gravado para o CI mostrar o documento real no Mongo (com updatedAt e version)
keep=$(create "Teclado mecânico" "KEEP-$RUN" 199.90 10)
code=$(send POST "/api/products/$keep/stock-movements" '{"delta":1}')
[ "$code" = 200 ] || fail "movimento no produto mantido devolveu $code"
ok "produto KEEP-$RUN mantido para inspeção (version 1)"

# --- Swagger ----------------------------------------------------------------------------------------
code=$(get "/openapi/v1.json")
[ "$code" = 200 ] || fail "openapi devolveu $code"
jq -e '.paths["/api/products"] and .paths["/api/products/search"] and .paths["/api/products/{id}/stock-movements"]
  and .paths["/api/products/stats"] and .components.securitySchemes.ApiKey' "$body" >/dev/null || fail "openapi sem as rotas ou sem esquema ApiKey"
ok "openapi"
code=$(curl -s -L -o /dev/null -w '%{http_code}' "$BASE_URL/swagger")
[ "$code" = 200 ] || fail "swagger ui devolveu $code"
ok "swagger ui"

echo "🎉 smoke test OK em $BASE_URL"
```
Observações do smoke (para os agentes, não mudar o script sem avisar o orquestrador):
- `sort=name,DESC` sobre `Teclado/Mouse/Monitor` → Teclado, Mouse, Monitor (ordem binária do Mongo; sem collation, nos dois).
- O `q=.%2A` (`.*`) só dá 0 se o escape funcionar: nenhum nome da série contém `.*` literal.
- O `low-stock?threshold=1` no CI tem só os produtos do smoke; no compose central pode ter mais (a checagem tolera).

## perf/load.js — IDÊNTICO nos dois repos (byte a byte)
```javascript
// k6 - acesso a dados: paginação, busca dinâmica, agregação e atualização atômica sob concorrência
// -----------------------------------------------------------------------------
// Script IDÊNTICO nos repos lkd-acesso-dados-7-java e lkd-acesso-dados-7-net.
// Só muda o ambiente (variáveis):
//   BASE_URL    URL do app            (default http://localhost:8080)
//   API_KEY     chave para o setup    (default lkd-demo-key)
//   STACK       nome da stack         (default: o "stack" devolvido por /health)
//   RESULTS_DIR pasta do summary JSON (default perf/results)
//
// Um cenário (30s, 50 VUs). Cada iteração faz, sempre na mesma ordem:
//   page     GET /api/products?page=N&size=20&sort=price,desc  -> skip/limit/sort + count
//   search   GET /api/products/search?q=...&minPrice&inStock    -> filtro dinâmico + regex + count
//   get      GET /api/products/{id}                             -> linha de base (busca por _id)
//   stats    GET /api/products/stats                            -> agregação na coleção inteira
//   move     POST .../stock-movements +1 e depois -1            -> findAndModify com $inc em 5 produtos "quentes"
// No teardown, o estoque dos 5 produtos quentes TEM de voltar ao valor inicial (100): cada +1 tem o seu -1.
// Se não voltar, a atualização não foi atômica (métrica stock_drift > 0 reprova o teste).
// NÃO é benchmark definitivo.
// -----------------------------------------------------------------------------
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const API_KEY = __ENV.API_KEY || 'lkd-demo-key';
const RESULTS_DIR = (__ENV.RESULTS_DIR || 'perf/results').replace(/\/$/, '');
const PRODUCTS = 60;
const HOT = 5;
const INITIAL_STOCK = 100;
const WRITE = { 'Content-Type': 'application/json', 'X-Api-Key': API_KEY };
const stockDrift = new Counter('stock_drift');

export const options = {
  setupTimeout: '120s',
  scenarios: {
    app: {
      executor: 'constant-vus',
      exec: 'app',
      vus: 50,
      duration: '30s',
      gracefulStop: '10s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    stock_drift: ['count==0'],
    'http_reqs{scenario:app}': ['count>0'],
    'http_req_duration{scenario:app}': ['p(95)<500'],
    'http_req_duration{endpoint:page}': ['p(95)<500'],
    'http_req_duration{endpoint:search}': ['p(95)<500'],
    'http_req_duration{endpoint:get}': ['p(95)<500'],
    'http_req_duration{endpoint:stats}': ['p(95)<500'],
    'http_req_duration{endpoint:move}': ['p(95)<500'],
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
  const runId = Date.now();
  const marker = `k6r${runId}`;
  const ids = [];
  for (let i = 0; i < PRODUCTS; i++) {
    const payload = JSON.stringify({
      name: `Produto ${marker} ${i}`,
      sku: `K6-${runId}-${i}`,
      price: Number((10 + i * 1.5).toFixed(2)),
      stock: i < HOT ? INITIAL_STOCK : (i % 4 === 0 ? 0 : 10 + i),
    });
    const res = http.post(`${BASE_URL}/api/products`, payload, { headers: WRITE, tags: { endpoint: 'setup' } });
    if (res.status !== 201) {
      throw new Error(`Falha ao criar produto (${res.status}): ${res.body}`);
    }
    ids.push(res.json('id'));
  }
  return { ids, hot: ids.slice(0, HOT), marker, stack };
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

function move(id, delta) {
  return http.post(`${BASE_URL}/api/products/${id}/stock-movements`, JSON.stringify({ delta }), {
    headers: WRITE,
    tags: { endpoint: 'move', name: 'POST /api/products/{id}/stock-movements' },
  });
}

export function app(data) {
  const page = http.get(`${BASE_URL}/api/products?page=${Math.floor(Math.random() * 3)}&size=20&sort=price,desc`, {
    tags: { endpoint: 'page', name: 'GET /api/products?page&size&sort' },
  });
  check(page, { 'page 200 com envelope': (r) => r.status === 200 && r.json('page.size') === 20 });

  const search = http.get(`${BASE_URL}/api/products/search?q=${data.marker}&minPrice=20&inStock=true&size=10&sort=stock,desc`, {
    tags: { endpoint: 'search', name: 'GET /api/products/search' },
  });
  check(search, { 'search 200 com resultados': (r) => r.status === 200 && r.json('page.totalElements') > 0 });

  const one = http.get(`${BASE_URL}/api/products/${pick(data.ids)}`, {
    tags: { endpoint: 'get', name: 'GET /api/products/{id}' },
  });
  check(one, { 'get 200': (r) => r.status === 200 });

  const stats = http.get(`${BASE_URL}/api/products/stats`, {
    tags: { endpoint: 'stats', name: 'GET /api/products/stats' },
  });
  check(stats, { 'stats 200': (r) => r.status === 200 && r.json('count') >= 60 });

  const hot = pick(data.hot);
  const up = move(hot, 1);
  const down = move(hot, -1);
  check(up, { 'move +1 200': (r) => r.status === 200 });
  check(down, { 'move -1 200': (r) => r.status === 200 });
}

export function teardown(data) {
  for (const id of data.hot) {
    const res = http.get(`${BASE_URL}/api/products/${id}`, { tags: { endpoint: 'teardown' } });
    const stock = res.status === 200 ? res.json('stock') : -1;
    if (stock !== INITIAL_STOCK) {
      console.error(`Produto ${id}: estoque ${stock}, esperado ${INITIAL_STOCK}`);
      stockDrift.add(1);
    }
  }
}

export function handleSummary(data) {
  const setup = data.setup_data || {};
  const stack = __ENV.STACK || setup.stack || 'unknown';
  return {
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
    [`${RESULTS_DIR}/summary-${stack}.json`]: JSON.stringify(data, null, 2),
  };
}
```
- O `move` +1/-1 em 5 produtos com 50 VUs é a contenção proposital (muitos `findAndModify` no mesmo documento). Se um iteração for cortada entre
  o +1 e o -1 (fim do `gracefulStop`), o teardown acusa drift sem que haja bug: o `gracefulStop` de 10s existe para isso. Anotar no
  validacao se acontecer.
- O `stats` varre a coleção inteira: no compose central, com o volume acumulado dos posts, ele fica mais lento a cada rodada. Por isso a
  validação local roda com `down -v` entre rodadas (skill `lkd-post`), e o artigo comenta o custo do `$group` sem índice.
- Na validação local, renomear para `summary-<stack>-run<N>.json`, como nos posts anteriores.

## Testes (sem Mongo real)
Nos DOIS (mesmos nomes de caso, para o artigo):
- **Paginação**: a tabela inteira da peça 2 (Java: `@WebMvcTest` com `@MockitoBean` do repositório, capturando o `Pageable` recebido; .NET:
  unitário do `PageRequestParser` + um teste de controller com repositório fake). Regra do `count` (pula quando a página vem incompleta).
- **Lista branca do sort**: `preco`, `price,sideways` → 400 com `errors.sort`; `id` → `_id`; desempate por `_id` acrescentado.
- **Escape da regex**: a tabela da peça 3.
- **Filtro da busca renderizado**: o filtro gerado para `q=ab, minPrice=10, maxPrice=20, inStock=true` comparado com o BSON esperado
  `{ name: /ab/i, price: { $gte: Decimal128("10"), $lte: Decimal128("20") }, stock: { $gt: 0 } }` (Java: `query.getQueryObject()` passando pelo
  `QueryMapper` do `MappingMongoConverter` com `NoOpDbRefResolver`; .NET: `filter.Render(new RenderArgs<Product>(serializer, registry))`).
- **Concorrência otimista**: versão certa → 200 com `version+1`; versão velha → 409 com `expectedVersion`; inexistente → 404 antes; corpo inválido → 400 antes.
  Documento antigo sem `version` → PUT com 0 dá 200 e `version: 1`.
- **Movimento de estoque**: 200, 409 com `stock` e `delta`, 404, 400 (`delta` fora da faixa e ausente), 401.
- **Auditoria**: com relógio fixo, POST → `createdAt == updatedAt`; PUT → `createdAt` igual e `updatedAt` novo.
- **Índices**: Java: o `MongoPersistentEntityIndexResolver` devolve `sku_unique` (unique) e `price_asc`, e nada mais; .NET: os `CreateIndexModel`
  renderizados têm as MESMAS chaves e opções.
- Rotas literais não caem no `{id}` (`/api/products/stats`, `/search`, `/low-stock`, `/by-sku/X`).
- 401 sem chave nas quatro escritas.
Só no Java:
- `DerivedQueriesParseTest`: `new PartTree(nomeDoMétodo, Product.class)` para cada derived query da interface (prova que o nome é a consulta).
- `StatsPipelineFieldsTest`: cada `'$campo'` do pipeline de `stats()` (lido da anotação `@Aggregation`) é campo persistente de `Product` no `MongoMappingContext`.
- `QueryValueTypeIsNotCheckedTest`: `Criteria.where(Product::getPrice).gte("dez")` compila; o nome do campo é checado, o valor não.
- `MisspelledFieldIsNotCaughtTest`: `Criteria.where("stokc").gt(0)` passa pelo `QueryMapper` intacto (sem erro): documenta por que usar `Product::getStock` e não o texto.
- `FindAndModifyBumpsVersionTest` (com `MongoDatabaseFactory`/`MongoCollection` simulados, capturando o update enviado ao driver; se ficar frágil, comentário + smoke): o update do
  movimento sai com `$inc: { stock, version: 1L }` sem o código citar `version`, e com o `$set updatedAt` explícito.
Só no .NET:
- `TypedQueriesTest`: o filtro e o update do movimento renderizados (`Inc(p => p.Stock, -3)` → `{ $inc: { stock: -3, version: 1 }, $set: { updatedAt: ... } }`).
- A agregação de `stats` renderizada (`queryable.ToString()` ou `GetExecutionModel()`/`Translate`) contém `$group` com `count`, `totalStock`, `avgPrice`, `minPrice`, `maxPrice`
  e o `$round` (é a incerteza da peça 4: se o teste não conseguir renderizar sem servidor, deixar para o smoke e anotar).

## README (CAPRICHADO, pt-BR)
Estrutura dos posts anteriores: badges + links do irmão e do central; o que demonstra; arquitetura (Mermaid das camadas + **Mermaid
`sequenceDiagram` "duas requisições, a mesma versão"** mostrando o 200 e o 409 da peça 5 + **Mermaid "ler-somar-gravar x findAndModify"** da peça 6);
como rodar (curls de TODOS os endpoints, inclusive as URLs de paginação da tabela; Swagger); tour "peça → arquivo";
**"Do método à consulta"** (tabela: cada método do repositório → a consulta Mongo que ele gera, nos dois lados; mostrar como ligar o log das consultas);
**"Por que não ler, somar e gravar?"**; **"Documentos antigos sem version"** (2 linhas); pegadinhas; lado a lado; pronto x à mão; testes;
performance ("Resultados" com `_(preenchido após a validação local)_`; no Java, a linha do G1 com link para `posts/04-mapeamento` do central);
estrutura de pastas; licença MIT. Repo -java: **"Repositórios AOT do Spring Data"** (parágrafo: desde o Spring Data 2025.1 os derived queries podem
ser gerados como código no build AOT (`mongodb/aot.adoc` na tag 5.2.1 confirma `find/count/exists/delete` derivados, `@Query` e `@Aggregation`), em vez de por reflexão no startup; não ligar neste repo, só citar e linkar — **conferir na documentação
antes de escrever**). Repo -net: **"E o EF Core?"** (parágrafo: provider oficial `MongoDB.EntityFrameworkCore` dá `DbContext`, change tracking e
concorrência otimista com `[ConcurrencyCheck]`; a série usa o driver puro porque é o caminho mais comum e o que mostra o Mongo sem camadas).

Tabela lado a lado (mínimo): `MongoRepository<T, ID>` ↔ (à mão) `IProductRepository` + `IMongoCollection<T>`; derived query ↔ `Find(p => ...)`;
`@Query`/`@Aggregation` (string) ↔ LINQ/`Builders<T>` (tipado); `MongoTemplate` ↔ `IMongoCollection<T>`; `Criteria`/`Query` ↔ `FilterDefinition<T>`/`IQueryable<T>`;
`Update` ↔ `UpdateDefinition<T>`; `findAndModify` + `FindAndModifyOptions.returnNew` ↔ `FindOneAndUpdateAsync` + `ReturnDocument.After`;
`Pageable`/`Page`/`PagedModel` ↔ (à mão) `PageRequestParser`/`PagedResponse<T>`; `@Version` + `OptimisticLockingFailureException` ↔ (à mão) filtro por versão + `MatchedCount`;
`@CreatedDate`/`@LastModifiedDate` + `@EnableMongoAuditing` ↔ (à mão) `TimeProvider`; `@Indexed` + `MongoPersistentEntityIndexResolver` ↔ `CreateIndexModel<T>` + `IndexKeys`;
`MappingMongoConverter`/`@Field` ↔ `BsonClassMap`/`[BsonElement]`/conventions; `DuplicateKeyException` (traduzida) ↔ `MongoWriteException` + `ServerErrorCategory.DuplicateKey`;
fragmento `*Impl` ↔ (não precisa: a classe já é sua); Querydsl ↔ LINQ; `MongoTemplate` DEBUG ↔ `CommandStartedEvent`.

## Pegadinhas esperadas
Java:
1. **Spring Data MongoDB 5 sem `BigDecimalRepresentation`**: o `BigDecimal` do `Criteria`/`@Aggregation` não vira Decimal128 sozinho (o `@Field` só vale para o campo
   na gravação/leitura). Sintoma: a busca por faixa de preço volta vazia. Configurar explícito
   (`spring.data.mongodb.representation.big-decimal`).
2. `@Version` com `version == null` = entidade nova = `save()` faz **insert** (chave duplicada em `_id`). Documentos antigos: ver "Domínio".
3. `findAndModify` incrementa o `@Version` sozinho, mas não confere a versão nem atualiza o `@LastModifiedDate` (peça 6).
4. `Criteria.where("price").gte(a)` e depois `.and("price").lte(b)` lança `InvalidMongoDbApiUsageException`: os dois limites no mesmo `where`.
5. `@ParameterObject` no `Pageable` para o springdoc mostrar `page/size/sort` como parâmetros.
6. `max-page-size` ajusta em silêncio (sem 400): é o comportamento que o .NET copia.
7. Derived query com nome errado derruba o startup (bom); `Criteria` com string errada não (ruim): usar `Product::getStock`.
8. `@EnableMongoAuditing` fora da classe `*Application` (slices de teste).
9. Lições anteriores: `@MockitoBean`, `@ApiResponse` 201/204, springdoc fixo, 429 do Maven Central no `docker build` (re-run do job), G1 no container,
   `instance` preenchido à mão no Spring 7.1 e `type` nulo por padrão (post 6), Mermaid com rótulos entre aspas.
.NET:
1. `page`/`size` como `int?` dão 400 em `abc`: ler como string (peça 2).
2. `UpdateOne` não devolve o documento: usar `FindOneAndUpdateAsync` com `ReturnDocument.After` (o padrão é `Before`!).
3. LINQ `Contains`/`ToLower` em string geram regex própria: a busca usa `Filter.Regex` com o escape da série.
4. `decimal` sem `[BsonRepresentation(BsonType.Decimal128)]` grava string (lição do post 1) e quebra a comparação de faixa.
5. `long Version` com documento antigo: `[BsonDefaultValue(0L)]` (sem isso, a leitura já dá 0, mas o filtro `Version == 0` NÃO casa com campo ausente: o PUT precisa de
   `Filter.Or(Eq(Version, 0), Exists(Version, false))` quando `expected == 0`). Mesmo comportamento do Java.
6. `CreateManyAsync` com um índice que falha derruba os dois: criar separado (peça 7).
7. `Math.Round(x, 2)` no LINQ da agregação vira `$round` (conferido na 3.14.2, `RoundMethodToAggregationExpressionTranslator`); falta só provar com o `Average` dentro.
8. Lições anteriores: `OpenApiSecuritySchemeReference` com `context.Document`, `[ProducesResponseType]`, `ToListAsync` do driver x .NET 10 (ambiguidade com
   `System.Linq.AsyncEnumerable`: usar `IAsyncCursorSource` explícito ou `MongoDB.Driver.IAsyncCursorSourceExtensions.ToListAsync`), `traceId` no ProblemDetails, Mermaid com aspas.
Ambos:
1. Índices com definição idêntica (nome e opções) nos dois apps: `IndexOptionsConflict` derruba quem chegar depois no compose central.
2. Desempate por `_id` na paginação: sem ele, `sort=price` com preços iguais repete itens entre páginas.
3. Ordenação de strings é binária (sem collation): `Mouse` < `monitor`. Não configurar collation (seria diferença entre os lados se um esquecer).
4. Datas truncadas em ms antes de devolver o POST (senão `createdAt` do POST ≠ `createdAt` do GET).

## Qualidade
Código em inglês; comentários e README em pt-BR; comentários explicam o porquê e apontam o equivalente na outra stack. Nada fica por preencher
além dos resultados de performance. Nenhum número inventado no README: só os que saírem do CI ou do k6, com a origem.

## Correções achadas na implementação (o código está certo; onde o texto acima divergir, vale isto)
- **Java, `BigDecimal`:** o `@Field(targetType = DECIMAL128)` também converte os valores de consulta sobre aquele campo; a busca não voltaria vazia. A
  propriedade `representation.big-decimal` só faz falta para outros `BigDecimal`.
- **Java, `gte("dez")`:** no `price` compila e lança `ConversionFailedException` em execução; num campo sem `targetType` (`stock`) passa e volta vazio.
- **Java, `findBySku`** daria 500 em volume antigo com SKUs repetidos: virou `findFirstBySkuOrderByIdAsc`.
- **.NET, 400 do `sort`:** `ProblemDetails` com `errors` nas extensões (o writer do MVC descarta o `Errors` do `ValidationProblemDetails`).
- **.NET, SKU repetido no PUT:** `MongoCommandException` (11000), e não `MongoWriteException`.
- **.NET, `decimal` sem atributo** só virava string até o driver 2.x. Na 3.x o padrão é Decimal128.
- **`size=99999999999`** vira 20, e não 100, nos dois (no Spring é `NumberFormatException`).
- **`avgPrice`:** o `$round` devolveu duas casas nos dois lados (`382.93`, `199.90`, `73.63` no CI).

## Situação das execuções (24/12/2026)
- **8h38**: a API do GitHub respondeu 403 para os dois repos; a rotina parou depois da spec.
- **9h13**: os repos já estavam liberados. Spec revisada contra o código-fonte (quadro no topo) e implementação concluída, com CI verde na `main` dos dois.
- **Listagem x busca:** o `findAll(Pageable)` do Spring conta sempre; o .NET aplica a regra do `PageableExecutionUtils` nas duas rotas. O JSON é igual. No
  k6 as páginas 0 a 2 vêm cheias (60 produtos, `size=20`), então os dois lados fazem o `count` e a comparação é justa.
- **Documento antigo sem `version` e PUT com `version` diferente de 0:** 409, nos dois.

## Fontes (consultadas em 24/12/2026)
- Spring Boot 4.2.0: https://spring.io/blog/2026/11/19/spring-boot-4-2-0-available-now/
- Spring Data MongoDB, guia 4.x → 5.x (driver 5.6+, `BigDecimalRepresentation` e `UuidRepresentation` sem default): https://docs.spring.io/spring-data/mongodb/reference/migration-guide/migration-guide-4.x-to-5.x.html
- Spring Data MongoDB 5.2 (migração): https://docs.spring.io/spring-data/mongodb/reference/5.2/migration-guides.html
- MongoDB C# Driver, release notes (3.11 a 3.14.x): https://www.mongodb.com/docs/drivers/csharp/current/reference/release-notes/
- Versões do Spring Boot 4.2.1, springdoc 3.3.0, .NET 10.0.16 e MongoDB.Driver 3.14.2: as fontes da spec do post #6 (`orquestracao/06-validacao-erros/spec.md`)
- Spring Data 2026.1: https://spring.io/blog/2026/11/19/spring-data-2026-1-0-generally-available/
- Código-fonte nas tags: https://github.com/spring-projects/spring-data-mongodb/tree/5.2.1, https://github.com/spring-projects/spring-data-commons/tree/4.2.1, https://github.com/mongodb/mongo-csharp-driver/tree/v3.14.2, https://github.com/springdoc/springdoc-openapi/tree/v3.3.1
