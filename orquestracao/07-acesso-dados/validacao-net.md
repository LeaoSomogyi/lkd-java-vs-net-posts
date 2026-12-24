# validacao-net: post #7, acesso a dados no MongoDB (lkd-acesso-dados-7-net)

Escrito SEM .NET SDK, NuGet ou Docker Hub: **nada foi compilado, testado nem executado aqui**. Build, testes, Docker e
smoke rodam no GitHub Actions.

Validado localmente: C# por parser de sintaxe (tree-sitter, 69 arquivos; não confere tipos), XML docs, `.csproj`/`.props`,
JSON e YAML por parser, `bash -n` no `smoke.sh` e em cada `run:` do CI, links e âncoras do README, e os três diagramas Mermaid
renderizados com `mmdc` e olhados. `smoke.sh` e `load.js`: `cmp` ok com o scratchpad; lidos por inteiro, sem erro encontrado.
Sem `TreatWarningsAsErrors`; `Nullable` ligado.

**Compensação:** li o código-fonte do driver (`v3.14.2`, e a `v2.30.0` para um padrão antigo), do aspnetcore e do runtime
(`v10.0.16`), do Spring Data Commons (`4.2.1`) e do Spring Data MongoDB (`5.2.1`).

## Conferido no código-fonte (não é mais incerteza)

- **`Math.Round(g.Average(p => p.Price), 2)` é traduzido.** O `Round` exige argumento com representação numérica, e o `Average` de
  `decimal` devolve um `DecimalSerializer` padrão, que na 3.x é Decimal128. Pipeline esperado: `$group` + `$project` com `$round`. O
  driver tem teste do `Round` com `decimal` e do `GroupBy(_ => constante)`, mas não da combinação dos dois.
- **`g.Sum(p => (long)p.Stock)`** vira `$sum: { $toLong: "$stock" }`, lido com o serializer de int64: não estoura acima de 2^31.
- **Renderizar sem servidor:** `new RenderArgs<Product>(BsonSerializer.LookupSerializer<Product>(), BsonSerializer.SerializerRegistry)`.
  Para o LINQ, o `ToString()` da consulta traduz sem conectar; `LoggedStages` só existe depois de executar.
- **`FindOneAndUpdate` com SKU repetido** lança `MongoCommandException` (`Code` 11000), e não `MongoWriteException`. O insert
  continua com `MongoWriteException`. O repository trata cada um no seu lugar.
- **`FindOneAndUpdateOptions.ReturnDocument`**: o padrão é mesmo `Before`.
- **`ToListAsync` x .NET 10:** sem ambiguidade aqui. `IFindFluent` não implementa `IAsyncEnumerable`, e o LINQ usa o
  `MongoQueryable.FirstOrDefaultAsync` sobre `IQueryable`.
- **`string?[]? sort`:** ausente = array vazio; `sort=` = `[null]`; repetido = todos, na ordem. **`string? page`** repetido = o primeiro
  valor, como o `getParameter` do Java. **`string? q`** vazio ou só com espaços = `null`.
- **`inStock=talvez`** e `minPrice=abc`: erro de binding, 400 com `errors.<parâmetro>`.
- **`[BsonDefaultValue(0L)]`** age só na leitura; a gravação sempre escreve `version`. Um filtro `{ version: 0 }` não casa com campo ausente.
- **Ordem dos campos no BSON** = ordem das propriedades. O `[BsonDateTimeOptions]` aceita `DateTime?`.
- **Dois limites no mesmo campo:** o `&` do driver funde em `{ price: { $gte, $lte } }`.
- **`CreateIndexModel`** só manda as opções preenchidas: nada de `sparse` ou `background` implícitos.
- **`CommandStartedEvent`** com `ClusterConfigurator` + `Subscribe<T>`: assinaturas conferidas.

## Erros e imprecisões da spec (implementado o correto)

1. **`InvalidSortException` como `ValidationProblemDetails` não funcionaria.** O `DefaultApiProblemDetailsWriter` do MVC recria o
   objeto e copia só title, detail, type e extensões: o `errors` sumiria em silêncio, e o smoke falharia. É um `ProblemDetails` com
   `errors` nas extensões. O JSON é o mesmo.
2. **`MongoWriteException(DuplicateKey)` no PUT:** é `MongoCommandException` (acima).
3. **Pegadinha .NET 4 ("`decimal` sem atributo grava string")** valia até o driver 2.x. Na 3.x o padrão já é Decimal128. O atributo ficou.
4. **"`$group` com os nomes certos":** o driver usa `__agg0`, `__agg1`... no `$group`; `count`, `avgPrice` etc. saem no `$project`.
5. **"Arredondar em memória muda o resultado em `.xx5`":** no .NET não por esse motivo, porque o `Math.Round` padrão também é metade para o
   par. O `$round` no banco foi mantido.
6. **Peça 7:** o trecho com `CreateManyAsync` contradiz o próprio texto (um comando por índice). Vale o texto.
7. **`size` que não cabe em `int`** (`99999999999`) vira **20**, e não 100: no Spring é `NumberFormatException`.

## Incertezas (da mais para a menos provável de quebrar)

1. **Compilação:** só a sintaxe foi conferida. Pontos menos usuais: classe aninhada como fixture no construtor primário
   (`PagingTests.Catalog`), raw strings interpoladas em `[InlineData]`, inferência do `Set(p => p.UpdatedAt, now)` (`DateTime?` x `DateTime`).
2. **`Stats_is_translated_to_a_group_and_a_project`:** compara o pipeline inteiro, inclusive a ordem. Se só a forma mudar, afrouxar o teste. Se o texto
   vier com "Expression not supported", plano B: `$project` com `$round` via `AppendStage`.
3. **`OpenApiTests`:** `minimum` da `version` e o schema herdado do `ProductUpdateRequest`. Plano B: tirar a asserção; o smoke não confere isso.
4. **Escala da média no JSON:** o que o banco devolver (`105`, `105.0` ou `105.00`). Anotar o que aparecer no passo do CI que imprime o `stats`.
5. **`Unhandled_exception_returns_500...`:** a exceção nasce na criação do repository pelo container. Plano B: um fake que lança.
6. **Log dos comandos** (`Mongo__LogCommands=true`): não é exercitado por teste nem pelo CI.

## Divergências conscientes da spec

- **O relógio fica no `ProductService`**, não no repository: assim a auditoria real é testada com o repository em memória. O repository recebe `now`.
- **`ProductQueries`** separa descrever de executar, para os testes conferirem as consultas de produção, e não cópias delas.
- **`ProductUpdateRequest` herda de `ProductRequest`** em vez de repetir as regras.
- **Binder de `decimal` sem separador de milhar:** no MVC, `?minPrice=19,90` viraria 1990, sem erro; no Java é 400. Agora é 400 nos dois.
- **Página com offset acima de 2^31 - 1:** não consulta, só conta (o `Skip` do driver é `int`).
- **Peças do `GlobalExceptionHandler`** testadas pela API, e não em teste unitário separado como no post 6.
- CI: além da `version`, confere os tipos de `price`, `stock`, `createdAt` e `updatedAt` em todos os documentos.

## Paridade com o Java (o orquestrador confere)

Lido no repo Java enquanto ele era escrito (24/12), já igual: textos de erro, `Product with SKU '<sku>' was not found.`,
`ignorecase` = 400, offset grande sem consulta, `q` em branco = sem filtro, `by-sku` ordenado por `_id`.

Bordas fora do smoke em que os lados **podem divergir**:

- `sort=price%25` (um `%` solto depois de decodificado): o resolver do Spring decodifica de novo e lança `IllegalArgumentException`, provável
  **500** no Java; no .NET é 400 `errors.sort`.
- `inStock=1`, `yes`, `on`, `0`, `no`, `off`: o conversor do Spring aceita (200); o .NET só aceita `true` e `false` (400).
- `minPrice` que não cabe em `decimal` (`1e40`): 400 no .NET, 200 no Java.
- `q` com mais de 100 espaços: 200 no .NET (vira ausente), 400 no Java.
- Bordas de JSON do corpo: as mesmas do post 6.

## O que quebrou no CI (preenchido pelo orquestrador)

Verde no **2º ciclo**, com 228 testes.

- **Ciclo 1 (vermelho)**: https://github.com/LeaoSomogyi/lkd-acesso-dados-7-net/actions/runs/51593304244. O smoke passou inteiro no Mongo real; o projeto de testes não compilou:
  `CS9105: Cannot use primary constructor parameter 'ApiFactory factory' in this context` em `OpenApiTests.GetDocumentAsync`, um método
  `static` que usava o parâmetro do construtor primário. Correção: tirar o `static`. **Lição:** o parser de sintaxe não pega isso; procurar métodos `static` que
  citem parâmetros do construtor primário antes do push.
- **Ciclo 2 (verde)**: https://github.com/LeaoSomogyi/lkd-acesso-dados-7-net/actions/runs/51593760176
- **`main`**: https://github.com/LeaoSomogyi/lkd-acesso-dados-7-net/actions/runs/51594278655

Confirmado pelo CI (incertezas que NÃO quebraram):
- O LINQ do `stats` vira `$group` + `$project` com `$round`, com o pipeline exato do teste, e roda no Mongo real (`382.93`).
- `MongoCommandException` 11000 no PUT com SKU de outro produto → 409.
- Índices `sku_unique` e `price_asc`, e os tipos BSON de todos os documentos.

Mudança do orquestrador no 2º ciclo: o passo "Documento antigo, sem version nem updatedAt" do CI do Java foi copiado para cá, e passou.

**Não validado no CI:** os dois apps no MESMO Mongo (compose central: índices idênticos e leitura cruzada), o WARN de SKUs repetidos, o log das
consultas em DEBUG e o k6 (inclusive o `stock_drift`).
