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

## Revisão 2: incertezas

Revisão 2 (AutoMapper 16.3.0 principal + Mapperly baseline + peça 6 de RAM), branch `feat/automapper-memoria`. Escrita
de novo SEM SDK/NuGet/Docker. Compensação: clonei o código-fonte do **AutoMapper na tag `v16.3.0`**
(github.com/LuckyPennySoftware/AutoMapper) no scratchpad e conferi as APIs, como na versão 1 com o Mapperly.
`scripts/smoke.sh` e `perf/load.js` novos copiados com `cp` do scratchpad (`cmp` ok, `+x`, `bash -n` ok).

### Conferido no código-fonte do AutoMapper 16.3.0 (não é mais incerteza)

- **`AddAutoMapper(this IServiceCollection, Action<IMapperConfigurationExpression>)`** existe (namespace
  `Microsoft.Extensions.DependencyInjection`). Registra `IConfigurationProvider` como **singleton**
  (`new MapperConfiguration(options.Value, loggerFactory)`) e `IMapper` como **transient** (padrão). TFMs do pacote:
  `netstandard2.0;net8.0;net9.0;net10.0`. Dependências: `Microsoft.Extensions.Logging.Abstractions`/`Options` `[10.0.0, )`
  e `Microsoft.IdentityModel.JsonWebTokens` `[8.14.0, )` (para validar a chave).
- **`IMapperConfigurationExpression.LicenseKey`** existe. Chave resolvida em ordem: `cfg.LicenseKey` →
  env `AUTOMAPPER_LICENSE_KEY` → env `LUCKYPENNY_LICENSE_KEY` (vazio = ausente). Sem chave: `LogWarning` na categoria
  `LuckyPennySoftware.AutoMapper.License` com o texto citado no README (seção 11). A validação roda numa thread
  própria e "is logging-only — it gates no mapping behavior".
- **`MapperConfiguration(Action<IMapperConfigurationExpression>, ILoggerFactory)`**: o `ILoggerFactory` é obrigatório
  (os testes usam `NullLoggerFactory.Instance`).
- **`ForCtorParam(string, Action<ICtorParamConfigurationExpression<TSource>>)`**: o nome é comparado EXATAMENTE com o
  `ParameterInfo.Name` (`IsConfigured` e `ctorMap[CtorParamName]`). Num record posicional o parâmetro é `"Title"`, não
  `"title"` → usei `nameof(CatalogEntryView.Title)`. **Divergência da spec**, que escrevia `ForCtorParam("title", ...)`:
  com minúscula, `ConstructorMap[...]` devolve `null` e a montagem lança `AutoMapperConfigurationException`.
- **Achatamento em parâmetro de construtor**: `MapDestinationCtorToSource` usa o mesmo `MapDestinationPropertyToSource`
  (convenções + flattening) das propriedades → `SupplierName`/`SupplierCountry` sem configuração.
- **Propriedades que casam com parâmetro do construtor NÃO são reatribuídas** num objeto novo
  (`TypeMapPlanBuilder`: `_initialDestination.IfNullElse(default, property)`), e a validação as ignora
  (`ConfigurationValidator`). Então a `ReleaseDate` formatada no `ForCtorParam` não é sobrescrita pelo `ToString()` da cultura.
- **Construtores considerados**: todos com `ParametersCount > 0`, públicos E não públicos (`GetDeclaredConstructors`),
  ordenados do maior para o menor. Num record o construtor de cópia protegido também entra (por isso o erro do
  "parâmetro sem origem" pode sair na montagem; o teste embrulha construção + validação no `Assert.Throws`).
- **`ForAllMembers` devolve `void`** (não dá para encadear `.ForMember` depois, como no snippet da spec) → os
  `Ignore` vêm antes e o `ForAllMembers` fecha a cadeia.
- **`Condition` e o `decimal?`** (`TypeMapPlanBuilder.CreatePropertyMapFunc`): a condição recebe o valor resolvido da
  ORIGEM se `Condition.Parameters[2].Type.IsAssignableFrom(resolvedValue.Type)`; senão, o valor JÁ MAPEADO. Com
  `ForAllMembers` o `TMember` é `object` → recebe o `decimal?` (null) → o PATCH NÃO zera. Com `ForMember(d => d.Price,
  o => o.Condition(...))` o `TMember` é `decimal` → recebe o convertido (0) → zeraria. Por isso **usei a versão
  `ForAllMembers` + `Condition` da spec, sem `PreCondition`**; o teste `PatchMappingTests.ApplyPatch_null_decimal_does_not_zero_the_price`
  (dois mappers, `{stock}` e depois `{name}`) confirma no CI. Plano B documentado no README: `PreCondition` por membro.
- **`ConvertUsing(Expression<Func<TSource, TDestination>>)`** é a única sobrecarga com lambda de 1 parâmetro → um
  `switch` expression dentro dela é **CS8514** (não compila). → `ConvertUsing(s => ToAvailability(s))` com o `switch`
  num método estático. **Divergência da spec** (que sugeria o `switch` inline).
- **`ProjectTo<TDestination>(this IQueryable, IConfigurationProvider, params Expression<Func<TDestination, object>>[])`**
  (namespace `AutoMapper.QueryableExtensions`) → `query.ProjectTo<ProductCard>(mapper.ConfigurationProvider)`.
- **`IMapper.Map(object source, Type sourceType, Type destinationType)`** existe; par sem `CreateMap` em runtime →
  `AutoMapperMappingException("Missing type map configuration or unsupported mapping.")`.
- **Quando compila**: o construtor do `MapperConfiguration` "sela" os `TypeMap`s (monta as expressões); o
  `Expression.Compile()` acontece na 1ª chamada de cada par (ou em `CompileMappings()`); o `AssertConfigurationIsValid()`
  faz um dry-run dos `TypeMap`s. O README diz isso (corrigi a minha 1ª redação, que dizia que a validação compilava).
- **Mensagem do `AutoMapperConfigurationException`** (com `Errors`): "Unmapped members were found. Review the types and
  members below..." + `Unmapped properties:` + nomes. Citada no README (seção 7) e conferida em teste por trechos.
- Nenhum tipo público do namespace raiz `AutoMapper` colide com os nossos (`IObjectMapper` do AutoMapper fica em
  `AutoMapper.Internal.Mappers`).

### Incertezas (da mais para a menos provável de quebrar)

1. **`ProjectTo<ProductCard>` traduzido pelo LINQ3 do driver** (teste `CardsProjectionTests.Projection_becomes_a_project_stage_in_mongo`
   com `automapper` + smoke `/cards`). Premissa: o AutoMapper gera `Select(x => new ProductCard { Id = x.Id, Price = x.Price,
   Title = x.Name })` (`MemberInit` sobre o construtor sem parâmetros) sem `?? ""` nem checagens extras de null que o LINQ3
   não traduza. Se aparecer algo como `x.Id == null ? null : x.Id` o LINQ3 provavelmente traduz (`$cond`); se o
   `ToString()` devolver mensagem de erro, o teste mostra o texto. Plano B: `.ForMember(d => d.Id, o => o.MapFrom(s => s.Id!))`
   ou `CreateProjection` dedicado. (Para o AutoMapper, o teste NÃO exige ausência de `$ifNull`.)
2. **Registro de `ProductCard`/`ProductLabel` (records com `required`/`init`) via `Map`**: o AutoMapper cria com
   `new ProductCard()` (o construtor carrega `[Obsolete(error)]`/`[CompilerFeatureRequired]` por causa do `required`,
   o que só vale para o compilador) e atribui propriedades `init` por `Expression.Assign`. Esperado ok (init é setter no IL).
3. **`AssertConfigurationIsValid` no startup com os records** (o `CatalogEntryView` posicional tem também o construtor
   de cópia protegido; o positional de 10 parâmetros é tentado primeiro e resolve). Se falhar, a API não sobe e TODOS
   os testes HTTP quebram; o `AutoMapperConfigurationTests.Profiles_of_the_api_are_valid` mostra a mensagem.
4. **`[Tags]` "Diagnostics" no OpenAPI**: assumi que o gerador nativo usa o nome do controller como tag por padrão
   (`OpenApiTests.Diagnostics_are_documented_without_security_under_their_own_tag`). Plano B: `[Tags("Diagnostics")]`
   no controller ou remover a asserção da tag.
5. **`InvalidMapperSelectionTests`**: `UseSetting("App:Mapper","xyz")` chega ao `AddLkdMapping` (lição do post #2) e
   a exceção aparece no `CreateClient()` (`exception.ToString()` contém "App:Mapper inválido: 'xyz'"). Se o
   `WebApplicationFactory` embrulhar/engolir diferente ou o `Dispose` lançar depois de um startup falho, ajustar.
6. **`Assert.Equal(Expected, raw)` do showcase com AutoMapper** (texto exato, ordem das chaves): o STJ serializa pela
   ordem das propriedades do record, então deve sair igual ao Mapperly; o `Variants` sai de uma `List<VariantView>`.
7. **`AutoMapperRegistrationTests`**: `IMapper` transient (duas instâncias diferentes) e mesmo `ConfigurationProvider`
   (o mesmo singleton resolvido da raiz). Conferido no `AddAutoMapperClasses`.
8. **`/proc/self/status` no runner e no container** (`rssBytes > 0` no teste quando o arquivo existe; smoke exige
   `peakRssBytes >= rssBytes`). `VmHWM >= VmRSS` por definição.
9. **`mapping-cost` com `nsPerOp`/`bytesPerOp` > 0** depois de `Math.Round(x, 1)`: com 1000 iterações do showcase, os dois
   mappers alocam centenas de bytes por operação (view + lista + strings) e levam bem mais que 0,05 ns. Sem risco real.
10. **`GeneratedCodeTests.Mapperly_is_not_a_runtime_dependency_but_AutoMapper_is`**: agora exige `"AutoMapper"` nas
    referências do assembly da API (o `AutoMapperProductMapping` usa `IMapper`). Esperado ok.
11. **Namespace `Lkd.Mapeamento.Api.Mapping.AutoMapper`** (pasta exigida pela spec) tem o mesmo nome do namespace da
    biblioteca. Os `using AutoMapper;` ficam no topo dos arquivos (escopo global, resolvem para a biblioteca) e não
    há nome qualificado `AutoMapper.X` dentro de `Lkd.Mapeamento.Api.Mapping.*`. Se algum CS0234/CS0246 aparecer,
    usar `global::AutoMapper` ou renomear o namespace para `...Mapping.AutoMapping`.
12. **Warning de licença nos testes**: filtrado com `ConfigureLogging(l => l.AddFilter("LuckyPennySoftware.AutoMapper.License", LogLevel.None))`
    no `ApiFactory`; os testes unitários usam `NullLoggerFactory`. Na API e no Docker o warning aparece (é conteúdo):
    conferir no passo "Logs do app" do CI.

### Decisões de design (Revisão 2)

- `IProductMapping` (pasta `Mapping/`) com `Name`, `ToResponse`, `ToEntity`, `ApplyPatch`, `ToShape`, `ProjectToCard`,
  `ToView`. Implementações: `Mapping/AutoMapper/AutoMapperProductMapping.cs` (recebe `IMapper`) e
  `Mapping/Mapperly/MapperlyProductMapping.cs` (os mappers gerados da versão 1, movidos para `Mapping/Mapperly/`, com o
  `MapperRegistry` montado dentro dele). O `IObjectMapper` saiu do container (só existe dentro do baseline).
- `Configuration/MappingConfiguration.AddLkdMapping(configuration)`: `AddAutoMapper` SEMPRE + `IProductMapping` singleton
  por `App:Mapper` (`Trim().ToLowerInvariant()`); valor desconhecido → `InvalidOperationException("App:Mapper inválido: '<x>'. Use 'automapper' (padrão) ou 'mapperly'.")`.
- `Program.cs`: `AssertConfigurationIsValid()` depois do `Build()` se `App:ValidateMappings` (padrão `true`, lido com
  `Configuration.GetValue(..., true)`), e um `LogInformation` com `TotalAvailableMemoryBytes` (MiB), `IsServerGC`,
  `LatencyMode` e o mapper ativo. O warning de licença NÃO é filtrado na API.
- `MongoProductRepository.CardsQuery(products, limit, mapping)` = `mapping.ProjectToCard(products.OrderBy(Id).Take(limit))`;
  o repository recebe `IProductMapping` no construtor. O fake em memória usa o mesmo `CardsQuery`.
- Peça 6: `Services/MemoryDiagnostics` (singleton) + `Controllers/DiagnosticsController` (síncrono no `mapping-cost`,
  porque o contador de alocação é por thread). `iterations` = `Math.Clamp(iterations ?? 10000, 1, 1000000)`; não numérico
  → 400 de validação padrão. `bytesPerOp`/`nsPerOp` = `Math.Round(..., 1)` (double).
- Compose: `App__Mapper: ${APP_MAPPER:-automapper}` e `AUTOMAPPER_LICENSE_KEY: ${AUTOMAPPER_LICENSE_KEY:-}` (vazio =
  ausente para o AutoMapper) no app; `STACK: ${STACK:-aspnetcore-10}` no k6. README manda passar `APP_MAPPER` também no
  `docker compose run` do k6, para o compose não recriar o app com o mapper padrão.
- Testes: `ApiFactory` (AutoMapper; `UseSetting("App:Mapper", ...)` + troca explícita do `IProductMapping` em
  `ConfigureTestServices`) e `MapperlyApiFactory`. Suítes HTTP de showcase, shapes, cards, PATCH e diagnóstico viraram
  classes base genéricas abstratas com uma derivada por factory; unitários com `[MemberData(nameof(TestMappings.Names))]`.
  `TestMappings.Configuration` = um `MapperConfiguration` estático com os mesmos profiles.

### Paridade da Revisão 2 (o orquestrador confere)

- `/health`: `{"status":"UP","stack":"aspnetcore-10","mapper":"automapper"}` (com `App__Mapper=mapperly`: `"mapper":"mapperly"`;
  o `stack` NÃO muda, só o `STACK` do k6 vira `aspnetcore-10-mapperly`).
- `/api/diagnostics/memory`: `{"stack":"aspnetcore-10","mapper":"automapper","rssBytes":<long>,"peakRssBytes":<long>,"heapUsedBytes":<long>,"heapCommittedBytes":<long>,"totalAllocatedBytes":<long>,"gcCount":<long>,"uptimeMs":<long>}`
  (nessa ordem, camelCase, todos inteiros). `heapCommittedBytes` pode ser 0 antes da primeira coleta.
- `/api/diagnostics/mapping-cost?iterations=1000`: `{"mapper":"automapper","iterations":1000,"bytesPerOp":<double 1 casa>,"nsPerOp":<double 1 casa>,"checksum":7000}`.
  Padrão 10000, intervalo [1, 1000000], aquecimento `min(N, 1000)`. Se o arredondamento der inteiro, o STJ escreve
  `456` (sem `.0`); o Java pode escrever `456.0`: igual para o `jq`.
- OpenAPI: `/api/diagnostics/memory` e `/api/diagnostics/mapping-cost` sem `security`, tag `Diagnostics`.
- Todo o resto do contrato da versão 1 inalterado (showcase, shapes, 400 de shape, cards, PATCH, textos de erro), agora
  com o AutoMapper por padrão.

## O que quebrou no CI da Revisão 2 (preenchido pelo orquestrador)


**Nada.** Verde no 1º ciclo (run 49325999400 na `feat/automapper-memoria`; `main` verde no 49326983810, depois de
um commit só de README). `dotnet test` com **162 testes** (as suítes HTTP rodam duas vezes, com AutoMapper e com
Mapperly); smoke verde em `:8082`, inclusive a peça 6:
`memória -> {"mapper":"automapper","rssMiB":111,"heapMiB":5}` e
`custo do mapeamento -> {"mapper":"automapper","iterations":1000,"bytesPerOp":424,"nsPerOp":2168.2,"checksum":7000}`.

Incertezas resolvidas pelo CI:
1. **`ProjectTo<ProductCard>` traduzido pelo LINQ3**: `CardsProjectionTests.Projection_becomes_a_project_stage_in_mongo`
   passou para os dois mappers e o `/cards` passou no smoke contra o Mongo real.
2. **PATCH com `ForAllMembers` + `Condition`**: `PatchMappingTests.ApplyPatch_null_decimal_does_not_zero_the_price`
   passou com o AutoMapper (o `TMember` é `object`, então a condição recebe o `decimal?` original). O plano B com
   `PreCondition` não foi necessário; a armadilha do `ForMember(...Condition)` por membro continua no README.
3. **`AssertConfigurationIsValid()` no startup** com os records: a API subiu nos dois modos.
4. Warning de licença, texto real no log do app (Docker):
   `warn: LuckyPennySoftware.AutoMapper.License[0] You do not have a valid license key for the Lucky Penny software AutoMapper. This is allowed for development and testing scenarios. If you are running in production you are required to have a licensed version. Please visit https://luckypennysoftware.com to obtain a valid license.`

Log de startup no container: `Memória: heap máximo disponível 768 MiB (TotalAvailableMemoryBytes), Server GC True,
modo de latência Interactive, mapper automapper` (no job de testes, sem limite: 15983 MiB e Workstation GC). Comparar
com o SerialGC do Java (ver validacao-java.md): os dois limitam o heap a ~75% do container, mas o .NET mantém o
Server GC com 2 CPUs e a JVM cai no Serial.

## Revisão 3: mudanças e incertezas

Branch `feat/mapperly-principal`. Sem SDK/NuGet/Docker no ambiente do agente: nada foi compilado aqui, o CI valida.
`perf/load.js` e `scripts/smoke.sh` não foram tocados por mim (o `load.js` já veio atualizado pelo orquestrador).

### O que mudou

- **Padrão = `mapperly`:** `AppOptions.Mapper = "mapperly"`, `appsettings.json` (`"Mapper": "mapperly"`), fallback do
  `MappingConfiguration.AddLkdMapping` (`configuration[MapperKey] ?? MapperlyProductMapping.MapperName`), compose
  `App__Mapper: ${APP_MAPPER:-mapperly}` e o comentário do k6 no compose (`APP_MAPPER=automapper STACK=aspnetcore-10-automapper`).
- Mensagem de `App:Mapper` inválido: `App:Mapper inválido: '<x>'. Use 'mapperly' (padrão) ou 'automapper'.`
  (o teste `InvalidMapperSelectionTests` só confere o prefixo `App:Mapper inválido: 'xyz'`, continua valendo).
- AutoMapper continua registrado sempre (`AddAutoMapper` incondicional) e o `AssertConfigurationIsValid()` do startup
  continua (agora roda também no modo padrão Mapperly). Nada mudou no registro.
- XML docs/comentários: "baseline"/"automapper (padrão)" → "mapperly (padrão)"/"comparação" em `IProductMapping`,
  `MapperlyProductMapping`, `AutoMapperProductMapping`, `IObjectMapper`, `ProductsController`, `ProductService`,
  `Program.cs`, `AppOptions`, `MappingConfiguration`, `.csproj`, exemplos de `HealthController`/`HealthResponse`/
  `MappingCostResponse`. Descrição do documento OpenAPI reescrita (Mapperly principal, AutoMapper comparação); o
  `OpenApiTests` só confere o link do repo irmão, que continua lá.
- **Testes:** `ApiFactory` agora é Mapperly (padrão; `Mapper => MapperlyProductMapping.MapperName`, e o `else` da troca
  explícita registra `MapperlyProductMapping`); `MapperlyApiFactory` virou **`AutoMapperApiFactory`**. Nas 5 suítes
  HTTP duplicadas (Showcase, Shape, Cards, Patch, Diagnostics): `Mapperly<X>Tests(ApiFactory)` e
  `AutoMapper<X>Tests(AutoMapperApiFactory)` (os nomes das classes ficaram os mesmos, só trocaram de factory).
  `AutoMapper_is_the_default_mapper` → `Mapperly_is_the_default_mapper_and_AutoMapper_stays_registered` (confere
  `new AppOptions().Mapper == "mapperly"`, o `IProductMapping` da factory padrão e que o `IConfigurationProvider` do
  AutoMapper continua no container). `ProductsTests.Health_returns_UP` espera `"mapper":"mapperly"`.
  `Mapperly_baseline_registers_the_three_shapes` → `Mapperly_mapping_registers_the_three_shapes`. `TestMappings.Names`
  agora lista Mapperly primeiro (só ordem). Testes que usam `ApiFactory` e dependem do AutoMapper
  (`AutoMapperRegistrationTests.Two_requests_share_the_same_configuration_provider`) continuam válidos porque o
  AutoMapper é registrado nos dois modos.
- **README** reenquadrado: título "ASP.NET Core 10 + Mapperly (com o AutoMapper na comparação)"; regra por regra,
  código gerado e "Quebre o build de propósito" centrados no Mapperly (AutoMapper como subseção); "Lado a lado" com 3
  colunas + tabela "pronto x à mão" (ConversionService x registry à mão; projeção; validação em compile-time "os dois têm
  pronto"); "O que o .NET não tem pronto" volta a ser o `ConversionService`, com a nota do `IMapper.Map(obj, origem, destino)`;
  nova seção 11 **"E o AutoMapper?"** (showcase nos três com trechos reais, tabela erro/achatamento/data/enum/onde mora/
  licença, runtime do AutoMapper, 6 pegadinhas, licença/CVE, peça 6); seção 12 "AutoMapper x Mapperly no mesmo app"
  com as rodadas `STACK=aspnetcore-10` (Mapperly) e `APP_MAPPER=automapper STACK=aspnetcore-10-automapper`. Números da
  Revisão 2 marcados como modo AutoMapper (RSS 111 MiB, heap 5 MiB, 424 B/op, ~2,2 µs/op); Mapperly
  _(preenchido após a validação local)_.

### Incertezas (da mais para a menos provável de quebrar)

1. **`using Lkd.Mapeamento.Api.Configuration;` novo no `AutoMapperConfigurationTests.cs`** (para `new AppOptions()`):
   não vejo conflito de nomes (o arquivo usa `IConfigurationProvider` do AutoMapper e `MapperConfiguration`; o
   namespace da API tem `MappingConfiguration`, nome diferente, e nenhum `IConfigurationProvider`). O `ApiFactory.cs`
   já importa os dois namespaces juntos e compila. Plano B: qualificar `Lkd.Mapeamento.Api.Configuration.AppOptions`.
2. **Warning de licença no modo Mapperly:** o README afirma que ele aparece nos dois modos, porque o startup resolve o
   `IMapper` para o `AssertConfigurationIsValid()` (o que cria o `MapperConfiguration`). Conferir no log do
   `docker-smoke` (agora no modo Mapperly). Se não aparecer, ajustar a frase da seção 3 e da seção 11 do README.
3. **RSS ocioso no modo Mapperly inclui a configuração do AutoMapper** (montada pelo `AssertConfigurationIsValid()` do
   startup; a compilação dos planos é lazy e não acontece). Documentado no README como ressalva, com a sugestão de
   `App__ValidateMappings=false` para um Mapperly "puro". Não mudei o comportamento (a spec manda manter a validação).
   Decisão do orquestrador se a rodada do k6 com Mapperly deve usar `App__ValidateMappings=false`.
4. O log de startup citado no README (`... mapper automapper`) é o da Revisão 2; no CI da Revisão 3 ele deve sair
   `mapper mapperly` com o mesmo heap (768 MiB) e Server GC True. Trocar a linha se o orquestrador quiser o log novo.
5. O link do `CatalogEntryMapper.java` no README aponta para `blob/main` do repo Java: só resolve depois do merge do
   repo irmão (o arquivo já existe na `main` desde a versão 1, então deve resolver já).

### Paridade com o Java (Revisão 3)

- `/health` no .NET: `{"status":"UP","stack":"aspnetcore-10","mapper":"mapperly"}` (com `APP_MAPPER=automapper`:
  `"mapper":"automapper"`; o `stack` não muda). Java: `"mapper":"mapstruct"`.
- `/api/diagnostics/*` com `"mapper":"mapperly"` por padrão. Resto do contrato inalterado.
- O README -java deve citar a rodada de comparação `STACK=aspnetcore-10-automapper` (o `load.js` já cita).

## O que quebrou no CI da Revisão 3 (preenchido pelo orquestrador)


**Nada de código.** Verde no 1º ciclo (run 49330386104 na `feat/mapperly-principal`; `main` verde no 49330848728).
`dotnet test` com **162 testes** (suítes HTTP nos dois modos); smoke verde em `:8082`, agora no modo padrão Mapperly:
`memória -> {"mapper":"mapperly","rssMiB":108,"heapMiB":4}` e
`custo do mapeamento -> {"mapper":"mapperly","iterations":1000,"bytesPerOp":312,"nsPerOp":773.5,"checksum":7000}`.
Log do container: `Memória: heap máximo disponível 768 MiB (TotalAvailableMemoryBytes), Server GC True, ..., mapper mapperly`.

Ajuste do orquestrador antes do push (incerteza 3 do agente): o `AssertConfigurationIsValid()` do startup passou a
rodar **só no modo `automapper`**. Antes, rodava nos dois e montava a configuração do AutoMapper também no modo
Mapperly, o que contaminaria o RSS do baseline. Confirmado no CI: no modo Mapperly o warning de licença do AutoMapper
**não aparece** mais no log (a configuração nem é montada). A validação dos profiles nos dois modos continua no
`AutoMapperConfigurationTests`. README e comentários ajustados (seções 3, 7, 11 e 12).
