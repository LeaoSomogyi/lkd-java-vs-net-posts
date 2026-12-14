# validacao-net: post #4, mapeamento de objetos (lkd-mapeamento-4-net)

Escrito SEM .NET SDK utilizável e SEM acesso ao NuGet/Docker Hub: nada foi compilado nem testado aqui. O build, os
testes, o Docker e o smoke rodam no GitHub Actions (`.github/workflows/ci.yml`, solution `Lkd.Mapeamento.sln`).
`Directory.Build.props` sem `TreatWarningsAsErrors` (padrão da série). `scripts/smoke.sh` e `perf/load.js` copiados com
`cp` do scratchpad (extraídos da spec byte a byte), `cmp` ok, `smoke.sh` com `chmod +x` e `bash -n` ok.

**Compensação:** o GitHub (raw/clone) estava acessível. Clonei o código-fonte do **Mapperly na tag `v4.3.1`** e do
**MongoDB.Driver na tag `v3.14.1`** (sparse, só `src/MongoDB.Driver/Linq`) no scratchpad e conferi neles os nomes e o
comportamento das APIs usadas (detalhes abaixo). Isso derrubou várias incertezas e mudou três decisões de design.

## Conferido no código-fonte (não é mais incerteza)

- **Atributos do Mapperly 4.3.1** (`src/Riok.Mapperly.Abstractions`): `MapperAttribute` tem `RequiredMappingStrategy`,
  `EnumMappingStrategy`, `AllowNullPropertyAssignment` (padrão `true`), `ThrowOnPropertyMappingNullMismatch` (padrão
  `false`), `AutoUserMappings` (padrão `true`). `MapPropertyAttribute(string source, string target)` com `StringFormat`,
  `FormatProvider`, `Use`. `MapPropertyFromSourceAttribute(string target)` com `Use`. `MapEnumValueAttribute(object, object)`.
  `MapperIgnoreTargetAttribute`. `UserMappingAttribute` com `Default`/`Ignore`. `RequiredMappingStrategy` é `[Flags]`
  `None/Source/Target/Both`. Todos com `[Conditional("MAPPERLY_ABSTRACTIONS_SCOPE_RUNTIME")]` (somem do IL).
- **`AllowNullPropertyAssignment` NÃO existe por método** na 4.3 (só no `[Mapper]`; `[MapperDefaults]` é do assembly).
  → `ProductPatchMapper` separado, como a spec previa no plano B.
- **IDs dos diagnósticos** (`src/Riok.Mapperly/Diagnostics/DiagnosticDescriptors.cs`): `RMG012` "Source member was not
  found for target member" (Warning, texto: `The member {0} on the mapping target type {1} was not found on the mapping
  source type {2}`), `RMG020` origem não mapeada (Warning), `RMG013` sem construtor mapeável (**Error** por padrão),
  `RMG023` membro `required` sem origem (**Error** por padrão), `RMG037`/`RMG038` valor de enum sem par (Warning),
  `RMG089` nullable → não-nullable (Info).
- **Record posicional + destino sem origem = `RMG013`, não `RMG012`** (`NewInstanceObjectMemberMappingBodyBuilder`):
  o construtor deixa de ser candidato. O `RMG012` aparece para propriedade `init`/settable fora do construtor. O README
  ("Quebre o build de propósito") usa `public string Color { get; init; } = "";` no corpo do record para mostrar o
  `RMG012` e cita o `RMG013` como variação.
- **Projeção pega a configuração do mapeamento de elemento** (`QueryableMappingBuilder`: `ctx.FindMapping(Product,
  ProductCard)` → usa a config do `ToCard`). Doc oficial: "To configure property mappings add partial mapping method
  definitions". → o `[MapProperty(Name, Title)]` fica no `ToCard`; o `ProjectToCard` não tem atributo (divergência da
  spec, que punha o atributo no método `IQueryable`).
- **`string?` → `string` gera `x.Id ?? ""` também na projeção** (snapshot `QueryableProjectionNullableTest.ClassToClassNullableSourceProperty`),
  e o LINQ3 do driver 3.14.1 recusa coalesce com serializers diferentes (`BinaryExpressionToAggregationExpressionTranslator.EnsureCoalesceArgumentSerializersAreCompatible`:
  "argument serializers are not compatible"; o `_id` é `StringSerializer` com representação ObjectId). → `ObjectIdOf(string? id) => id!`
  com `[UserMapping(Default = false)]` + `Use = nameof(ObjectIdOf)` no `Id` do `ToCard`. O Mapperly inlina métodos
  expression-bodied em projeções (`InlineExpressionRewriter` não bloqueia `!`; teste `QueryableProjectionUseNamedMappingTest`).
- **LINQ3 `MemberInit`** (`SerializerFinderNewExpressionSerializerCreator`): cria um `BsonClassMap` novo do `ProductCard`
  (`AutoMap` + `IdMemberMap` = `_id`) com os serializers das expressões de origem. Nomes de saída do `$project` = nomes
  das propriedades C# (`_id`, `Title`, `Price`), não `title`. O teste da MQL aceita `"[Tt]itle" : "$name"` (regex).
- **`MongoQueryable.ToListAsync<TSource>(this IQueryable<TSource>, CancellationToken)`** existe na 3.14.1 (internamente
  pega o `IAsyncCursorSource`). `IAsyncCursorSourceExtensions.ToListAsync` não aceita o `IQueryable` (tipo estático) →
  usei `MongoQueryable.ToListAsync(query, ct)` na forma estática (evita a ambiguidade com `System.Linq.AsyncEnumerable`).
- **`MongoQuery.ToString()`** traduz sem conectar (`GetTranslationOptions` só lê settings) e, se a tradução falhar,
  DEVOLVE A MENSAGEM do erro (não lança). O teste confere `$project` justamente por isso.
- **`IMongoClient : IDisposable`** na 3.x (o teste usa `using var client`).
- **Caminho do gerado:** `{BaseIntermediateOutputPath}/generated/Riok.Mapperly/Riok.Mapperly.MapperGenerator/<Classe>.g.cs`
  (`FileNameBuilder` = nome do mapper + `.g.cs`). A spec dizia `obj/Generated/...`: corrigido no csproj/README.
- **Instalação recomendada:** `ExcludeAssets="runtime" PrivateAssets="all"` (doc oficial). Usado no csproj.

## Incertezas (da mais para a menos provável de quebrar)

1. **Descrição do parâmetro `shape` no OpenAPI** (`OpenApiTests.Get_by_id_documents_the_shape_parameter` exige
   `description` contendo `card`/`label`/`detail`). Premissa: o `Microsoft.AspNetCore.OpenApi` 10 leva o
   `[Description]` de parâmetro de action para `parameters[].description` (incerteza 8 do post #2, nunca testada com
   asserção). Plano B: tirar as três asserções de `description` (o smoke não confere).
2. **Formato exato da MQL** em `CardsTests.Generated_projection_becomes_a_project_stage_in_mongo`: confere `$project`,
   regex `"\$sort"\s*:\s*\{\s*"_id"\s*:\s*1`, `$limit`, regex `"[Tt]itle"\s*:\s*"\$name"`, `"$price"` e AUSÊNCIA de
   `$sku`/`$stock`/`$createdAt`/`$ifNull`. Se o LINQ3 otimizar diferente (ex.: projetar `_id: 0` e reescrever nomes),
   ajustar as asserções; se aparecer a mensagem "argument serializers are not compatible" ou "Expression not supported",
   o problema é real (o smoke de `/cards` também quebraria).
3. **Inlining do `ObjectIdOf` na projeção** (`Id = x.Id!` dentro de `#nullable disable`). Se o Mapperly não inlinar
   (`RMG068` warning), a projeção chama `ObjectIdOf(x.Id)` e o LINQ3 falha em runtime ("Expression not supported") →
   cards 500 no smoke. Plano B: `ProductCard.Id` como `required string? Id` (sem `Use`; a projeção vira `Id = x.Id`).
   Não dá para usar `id ?? throw ...`: `throw` não é permitido em expression tree.
4. **`required`/`init` no `ProductCard` lido de volta pelo driver**: o class map criado pelo LINQ3 instancia via
   construtor sem parâmetros e seta propriedades `init` por reflection. Esperado ok (`init` é setter comum no IL).
5. **`Release_date_format_does_not_depend_on_the_current_culture`**: o projeto de testes liga
   `InvariantGlobalization=false` (no `Directory.Build.props` é `true`, e aí `new CultureInfo("pt-BR")` lança
   `CultureNotFoundException`). Premissa: o runner `ubuntu-latest` tem ICU (tem `libicu`). O teste também afirma
   `new DateOnly(2026,12,15).ToString() == "15/12/2026"` em pt-BR.
6. **Achatamento automático em parâmetro de construtor de record** (`SupplierName`/`SupplierCountry`): `TryMatchParameter`
   usa o mesmo `TryMatchMember` (com flattening) das propriedades. Se não achatar → `RMG013` no build. Plano B:
   `[MapProperty("Supplier.Name", nameof(CatalogEntryView.SupplierName))]` (perde o ponto do post).
7. **`[MapProperty(..., Use = nameof(SumStock))]` para parâmetro de construtor** e um mesmo membro de origem
   (`Variants`) indo para dois destinos (`Variants` e `TotalStock`). Coberto pelos testes de snapshot do Mapperly com
   records; esperado ok.
8. **`RMG037`/`RMG038` como erro no `.editorconfig`** (não pedido pela spec; paridade com o MapStruct, que já falha em
   constante de enum sem par). Os 3 valores têm `[MapEnumValue]` explícito com `ByName`. Se algo reclamar, remover as
   duas linhas do `.editorconfig`.
9. **`Mapperly_is_not_a_runtime_dependency`**: `GetReferencedAssemblies()` do assembly da API sem `Riok.Mapperly*`.
   Premissa: atributos `[Conditional]` removidos + nenhum tipo do pacote no IL (os enums só aparecem dentro dos
   atributos). Se falhar, remover a asserção (é conteúdo, não contrato).
10. **`[GeneratedCode("Riok.Mapperly", ...)]` visível por reflection no método `partial`** (`GeneratedCodeTests`): o
    atributo está na implementação gerada; atributos das duas partes de um partial method são mesclados.
11. **`MapPropertyFromSource(... Use = nameof(LabelText))`** com `LabelText` privado e auto-descoberto como user mapping
    `Product → string` (nenhum outro `Product → string` no mapper). Esperado ok.
12. **`?shape=` vazio**: o model binding transforma em `null`; o controller usa `Request.Query.ContainsKey("shape")`
    para devolver 400 (teste com `InlineData("")`).
13. **`MapperRegistry.Pairs => _maps.Keys`** (`ImmutableArray<T>` → `IReadOnlyCollection<T>` por boxing) e o lambda
    `source => map((TSource)source)` convertendo `TTarget : notnull` para `object` (boxing implícito). Esperado ok.

## Divergências conscientes da spec

- `[MapProperty(Name, Title)]` no `ToCard`, **não** no `ProjectToCard` (ver acima; doc oficial do Mapperly).
- `ObjectIdOf` (`Use`) no `Id` do card: necessário para a projeção traduzir (pegadinha nova, documentada no README).
- `ProductCard` e `ProductLabel` com `required ... { get; init; }` (o `ProductLabel` também, para o
  `[MapPropertyFromSource]` não depender de parâmetro de construtor). `CatalogEntryView`, `VariantView` e
  `ProductResponse` continuam records posicionais.
- Caminho do gerado: `obj/<Config>/net10.0/generated/Riok.Mapperly/Riok.Mapperly.MapperGenerator/` (e não `obj/Generated/`).
- `.editorconfig`: além do `RMG012 = error` e `RMG020 = none`, `RMG037`/`RMG038 = error`.
- `.editorconfig` copiado no Dockerfile (`COPY .editorconfig Directory.Build.props Directory.Packages.props ./`), senão o
  `docker build` compilaria com o RMG012 como warning.
- POST/PUT via `request.ToEntity()` (gerado, `[MapperIgnoreTarget]` em `Id`/`CreatedAt`); no PUT o service copia
  `Id`/`CreatedAt` do documento atual. **Sem `.Trim()`** no name/sku (o post #3 fazia à mão; o MapStruct também não faz).
- CI: passo extra "Código gerado pelo Mapperly (trecho)" no `build-test` (`continue-on-error: true`), imprimindo os
  `ProductMapper.g.cs`/`ProductPatchMapper.g.cs`. Os trechos do README estão marcados _(conferir no CI)_.
- Validação: sem o `InvalidJsonResponseFactory`/`JsonErrorClassifier` do post #3 (JSON quebrado volta a ser o 400 de
  validação padrão do `[ApiController]`, como nos posts #1 e #2).

## Paridade com o Java (o que o orquestrador deve conferir)

- `smoke.sh` e `load.js`: `cmp` com os do repo Java.
- `/health` → `{"status":"UP","stack":"aspnetcore-10"}`.
- Showcase: `{"id":"665f1c2e8a1b2c3d4e5f6a7b","title":"Teclado mecânico","sku":"KB-001","price":199.90,"availability":"LOW_STOCK","releaseDate":"2026-12-15","supplierName":"ACME Periféricos Ltda","supplierCountry":"BR","totalStock":7,"variants":[{"color":"preto","stock":5},{"color":"branco","stock":2}]}`
  (compacto, nessa ordem; `Content-Type: application/json; charset=utf-8`).
- Card: `{"id":"<id>","title":"Teclado","price":199.90}`. Label: `{"sku":"KB-001","text":"KB-001 | Teclado | 199.90"}`.
- 400 de shape: `type` `https://tools.ietf.org/html/rfc9110#section-15.5.1`, `title` `"Unknown shape"`, `status` 400,
  `detail` `"Shape '<s>' is not supported. Use one of: card, detail, label."`, `instance` `/api/products/<id>`,
  `allowed` `["card","detail","label"]`, `correlationId`; `Content-Type: application/problem+json`. Checado ANTES do 404.
  Desconhecido inclui `""` e maiúsculas (`CARD`). Extra do .NET: `traceId` (padrão do `ProblemDetailsFactory`); a
  ordem das extensions sai `traceId`, `correlationId`, `allowed`.
- Cards: 3 chaves, `_id` asc, `limit` padrão 100, intervalo [1, 1000] ajustado (`0`/negativo → 1); `limit` não numérico
  → 400 de validação.
- PATCH: ausente ou `null` = mantém; `{}` = 200 sem mudança; mensagens `"name must not be blank"`,
  `"sku must not be blank"`, `"price must be greater than 0"`, `"stock must be greater than or equal to 0"` (só do que
  veio), title `"One or more validation errors occurred."`, detail `"See the 'errors' field for details."`, chaves
  camelCase; 404 `"Product '<id>' was not found."`; 401 `"Missing X-Api-Key header."` / `"Invalid X-Api-Key header."`.
  Ordem no .NET: 400 → 401 → 404 (no Java: 401 → 400 → 404; diferença intencional da série, smoke não cobre).
- Headers: `X-Correlation-Id` em toda resposta (via `OnStarting`); `Location` no 201.
- OpenAPI: `/api/products`, `/api/products/cards`, `/api/products/{id}` (get com `shape`, put, **patch**, delete),
  `/api/mapping/showcase`; `security` ApiKey em POST/PUT/PATCH/DELETE; schema `ProductCard` com `id/title/price`.
- Compose: projeto `lkd-mapeamento-4-net`, imagem `lkd-mapeamento-4-net:local`, containers `lkd-map-net-mongo`/
  `lkd-map-net-app`, porta 8082, `STACK=aspnetcore-10`.
- Documento no Mongo: igual aos posts anteriores (`Domain/Product.cs` copiado sem mudança).

## O que quebrou no CI (preenchido pelo orquestrador)


**Nada.** Verde no 1º ciclo (run 49283751984 na `feat/mapeamento`; 49285043577 na `main`, depois do commit que só
atualizou o README). Build Release, `dotnet test` com **89 testes**, Docker Compose + `smoke.sh` verde em `:8082` (as 5 peças).

Confirmado pelo CI (incertezas que NÃO quebraram):
- **Projeção (peça 3) de ponta a ponta no Mongo real**: o `ObjectIdOf` foi inlinado e o gerado ficou
  `x => new ProductCard() { Id = x.Id!, Title = x.Name, Price = x.Price }` dentro de `Queryable.Select` (copiado para o
  README). O LINQ3 traduziu, leu de volta o `ProductCard` com `required`/`init` e o `/cards` passou no smoke.
- `MongoQueryable.ToListAsync(query, ct)` na forma estática resolveu a ambiguidade do `ToListAsync` no .NET 10.
- `ApplyPatch` gerado: `if (patch.Price != null) { product.Price = patch.Price.Value; }` (não `?? default`).
- Achatamento automático em parâmetro de construtor de record (`SupplierName`/`SupplierCountry`), `Use` em parâmetro
  de construtor, `MapPropertyFromSource`, `MapEnumValue` e `RMG037`/`RMG038` como erro: tudo compilou.
- Teste de cultura pt-BR passou no runner (ICU disponível com `InvariantGlobalization=false` só no projeto de testes).
- Zero warnings `RMG`/`CS` no build. Documento gravado (`KB-KEEP`): `price: Decimal128('199.90')`, igual ao do Java.

Achado do agente que vale para o post (conferido no código-fonte do Mapperly e do driver antes do CI): a regra
`Name → Title` vive só no `ToCard`; o `ProjectToCard` não tem atributo e herda a configuração. Uma regra, dois usos
(objeto em memória e consulta no banco). E a pegadinha do `string?` → `string` (`x.Id ?? ""`) que o LINQ3 recusaria.

Fora do código: branch padrão ficou `feat/mapeamento` (ver validacao-java.md). O Leão precisa rodar
`gh repo edit LeaoSomogyi/lkd-mapeamento-4-net --default-branch main`.
