# Spec compartilhada — Post #4: Mapeamento de objetos (MapStruct x Mapperly, com o AutoMapper na comparação)

> **Revisão 3 (14/12/2026, pedido do Leão, manda sobre as Revisões 1 e 2):** o **Mapperly volta a ser o mapper
> principal do .NET** (funciona como o MapStruct: código gerado na compilação). O **AutoMapper fica no repo como
> alternativa** (`App:Mapper=automapper`), porque é o mapper mais usado no .NET, e ganha **um slide extra** no post:
> o mesmo mapeamento de objeto complexo (o showcase) nos três (MapStruct x Mapperly x AutoMapper) + a RAM e os bytes
> por mapeamento do AutoMapper x Mapperly no mesmo app. Ver a seção **"Revisão 3"** abaixo.
>
> **Revisão 2 (14/12/2026, pedido do Leão):** o lado .NET passa a usar o **AutoMapper 16.3.0** como mapper
> principal (o público .NET conhece o AutoMapper; o Mapperly fica só como **baseline de memória**, ligado por
> configuração). Entra uma 6ª peça: **consumo de RAM**, o ponto que sempre aparece quando se fala de AutoMapper.
> Onde o texto da versão 1 conflitar com a seção **"Revisão 2"** logo abaixo, vale a Revisão 2. Os blocos
> `scripts/smoke.sh` e `perf/load.js` no fim desta spec JÁ são os da Revisão 2.

Série: "ASP.NET Core vs Spring Boot" (LinkedIn) do Leão Somogyi (GitHub: LeaoSomogyi).
Objetivo: NÃO dizer qual é melhor, e sim mostrar os pontos fortes de cada stack. Os dois repos implementam
EXATAMENTE o mesmo contrato HTTP e o mesmo comportamento observável, para que a comparação seja justa.
Onde a stack se comporta diferente **de propósito** (é o conteúdo do post), a spec diz isso explicitamente.

Repos:
- `lkd-mapeamento-4-java` → Java 25, **Spring Boot 4.2.0** (Spring Framework 7.1, Spring MVC, NÃO WebFlux), Maven, **MapStruct 1.6.3**
- `lkd-mapeamento-4-net` → .NET 10 (net10.0), ASP.NET Core MVC com Controllers (SEM Minimal API), **Riok.Mapperly 4.3.1** (principal, padrão) + **AutoMapper 16.3.0** (comparação, `App:Mapper=automapper`)

Escrita em 14/12/2026 (publicação prevista: terça, 15/12/2026). Versões conferidas na web nesse dia (fontes no fim).

## Versões (pin)

| Item | Versão | Observação |
|---|---|---|
| Spring Boot (parent) | **4.2.0** | ainda a mais recente (a doc da 4.2 lista `4.2.1-SNAPSHOT`); validada no post 3 |
| MapStruct (`org.mapstruct:mapstruct` + `mapstruct-processor`) | **1.6.3** | última estável. A 1.7 só tem betas (1.7.0.Beta2: `Optional`, JSpecify). Fora do BOM do Boot: fixar `<mapstruct.version>` |
| springdoc-openapi-starter-webmvc-ui | **3.2.1** | validada nos posts 1 a 3 |
| .NET SDK / runtime | 10.0.x (`actions/setup-dotnet` com `10.0.x`; imagens `sdk:10.0`/`aspnet:10.0`) | LTS da série (o .NET 11 saiu em novembro, a série continua no 10) |
| Riok.Mapperly | **4.3.1** (22/12/2025) | última estável; a 5.0 só existe como `5.0.0-next.*` (não usar) |
| MongoDB.Driver | **3.14.1** | validada nos posts 2 e 3 |
| Microsoft.AspNetCore.OpenApi / Mvc.Testing | **10.0.15** | validadas nos posts 2 e 3 |
| Swashbuckle.AspNetCore.SwaggerUI | **11.0.1** | só a UI |
| xunit / runner / Test.Sdk | 2.9.3 / 3.1.4 / 17.14.1 | iguais aos posts anteriores |
| AutoMapper | **16.3.0** (05/11/2026) | mapper principal do .NET. Tem todas as correções de segurança (CVE-2026-32933 e os 2 DoS de `MaxDepth`) e as APIs foram conferidas no código-fonte da tag `v16.3.0`. A 17.0.0 (12/11/2026) também suporta net10.0 (TFMs net10.0, netstandard2.0, net471; a única mudança é mirar o .NET 11 e largar net8/net9): subir para ela é um bump sem mudança de API esperada, fica para depois do post. Licença dual (RPL 1.5 + comercial); **sem chave**: só um WARNING no log (categoria `LuckyPennySoftware.AutoMapper.License`), comportamento idêntico |

## Revisão 3 — Mapperly principal, AutoMapper como comparação (manda sobre a Revisão 2)

### O que muda
- **Padrão do .NET:** `App:Mapper=mapperly` (`AppOptions.Mapper`, `appsettings.json`, compose `App__Mapper: ${APP_MAPPER:-mapperly}`).
  `automapper` continua válido (mesma API, mesmos testes nos dois modos). O `/health` e o `/api/diagnostics/*` dizem qual está ativo.
- **k6 do .NET:** a rodada padrão (`STACK=aspnetcore-10`) é com Mapperly; a de comparação é
  `APP_MAPPER=automapper STACK=aspnetcore-10-automapper`. O comentário do `perf/load.js` (IDÊNTICO nos dois repos)
  passa a citar `STACK=aspnetcore-10-automapper` (único byte que muda nos scripts compartilhados; o `smoke.sh` não muda).
- **Validação do AutoMapper no startup** (`AssertConfigurationIsValid`, `App:ValidateMappings`) continua, porque o
  AutoMapper segue registrado sempre (é o que alimenta o modo `automapper` e os testes).
- **Item obrigatório "pronto x à mão": volta a tabela da versão 1** (é sobre a stack principal de cada lado):
  - Spring pronto / .NET à mão: **conversão genérica escolhida em runtime** (`ConversionService` x `MapperRegistry`
    escrito à mão no modo Mapperly). Nota no README/artigo: o `IMapper.Map(obj, origem, destino)` do AutoMapper é o
    equivalente pronto no .NET, para quem usa AutoMapper.
  - .NET pronto / Spring à mão: **projeção no banco a partir do mapper** (`ProjectToCard` gerado pelo Mapperly, ou
    `ProjectTo<T>` do AutoMapper → `$project`) x `Query.fields()` à mão.
  - A validação em compile-time vira **"os dois têm pronto"** (MapStruct `ReportingPolicy.ERROR` x Mapperly `RMG012`
    como erro). O AutoMapper entra no slide extra justamente aqui: ele só valida se você chamar `AssertConfigurationIsValid()`.
- **Slide extra / seção "E o AutoMapper?"** (README -net, README -java em uma linha, artigo): a mesma peça 1
  (showcase) escrita nos três, lado a lado (`CatalogEntryMapper.java` x `CatalogEntryMapper.cs` x `CatalogProfile.cs`),
  com o que muda: quando o erro aparece (build x build x runtime/teste), achatamento (explícito x convenção x convenção),
  data formatada, enum com nomes diferentes, onde o código "mora" (gerado em disco x gerado em disco x expressões
  compiladas em memória). Mais: licença (comercial desde a 15, Community gratuita, warning sem chave, CVE da 14) e a
  peça 6 comparando AutoMapper x Mapperly no MESMO app (RSS, heap, bytes e ns por mapeamento).
- **Testes .NET:** quem afirmava que `automapper` é o padrão passa a afirmar `mapperly`
  (`AutoMapperConfigurationTests.*default*`, `/health` em `ProductsTests`). As suítes continuam rodando nos dois modos.
  `ApiFactory` = padrão (Mapperly); a factory do AutoMapper vira a "secundária" (renomear de `MapperlyApiFactory`
  para `AutoMapperApiFactory`, ou equivalente).
- **README -java:** o "outro lado" volta a ser o Mapperly; o AutoMapper aparece na seção "Lado a lado" e num parágrafo
  "E o AutoMapper?" apontando para o repo -net. As seções da peça 6 e do SerialGC continuam.
- Branch: `feat/mapperly-principal` nos dois repos; merge na `main` só com CI verde.

## Revisão 2 — AutoMapper no .NET + consumo de RAM (vale onde a Revisão 3 não mudou)

### O que muda em uma frase
O post passa a ser **MapStruct (gerado no compile-time) x AutoMapper (convenção + expressões compiladas no runtime)**,
a comparação que o público .NET reconhece. O Mapperly continua no repo -net, mas só como **baseline**: a mesma API,
com `App:Mapper=mapperly`, para responder com número à pergunta "o AutoMapper consome mais RAM?".

### Lado .NET: dois mappers atrás de uma interface da aplicação
- `Mapping/IProductMapping.cs` (interface da aplicação, é o que services, controllers e repository usam):
  ```csharp
  public interface IProductMapping
  {
      string Name { get; }                                   // "automapper" | "mapperly"
      ProductResponse ToResponse(Product product);
      Product ToEntity(ProductRequest request);              // id e createdAt ficam para o service
      void ApplyPatch(ProductPatch patch, Product product);  // ignora null
      object ToShape(Product product, Type shapeType);       // peça 2
      IQueryable<ProductCard> ProjectToCard(IQueryable<Product> query); // peça 3
      CatalogEntryView ToView(CatalogEntry entry);           // peça 1 e mapping-cost
  }
  ```
- `Mapping/AutoMapper/AutoMapperProductMapping.cs` (**principal**, padrão): recebe `IMapper` e delega:
  `_mapper.Map<ProductResponse>(p)`, `_mapper.Map(patch, product)`, `_mapper.Map(product, typeof(Product), shapeType)`,
  `query.ProjectTo<ProductCard>(_mapper.ConfigurationProvider)`, `_mapper.Map<CatalogEntryView>(entry)`.
  Profiles em `Mapping/AutoMapper/ProductProfile.cs` e `CatalogProfile.cs`.
- `Mapping/Mapperly/MapperlyProductMapping.cs` (**baseline**): os mappers gerados da versão 1 (`ProductMapper`,
  `ProductPatchMapper`, `CatalogEntryMapper`) + o `MapperRegistry` à mão para o `ToShape`. Mover para a pasta
  `Mapping/Mapperly/` e manter o que já foi validado no CI (inclusive o `ObjectIdOf` inlinado e o `.editorconfig`).
- Seleção: `App:Mapper` (env `App__Mapper`), valores `automapper` (padrão) | `mapperly`; qualquer outro valor →
  falha no startup com mensagem clara. `Configuration/MappingConfiguration.cs` (`AddLkdMapping(configuration)`)
  registra **sempre** o AutoMapper (para o `AssertConfigurationIsValid` e os testes) e escolhe a implementação de
  `IProductMapping` (singleton). O `/health` e o `/api/diagnostics/*` dizem qual está ativo (`"mapper"`).
- Registro do AutoMapper 16 (confira a assinatura na 16.x; a partir da 15 o `MapperConfiguration` recebe
  `ILoggerFactory` e o `AddAutoMapper` recebe o `Action<IMapperConfigurationExpression>`):
  ```csharp
  services.AddAutoMapper(cfg =>
  {
      // Sem chave: o AutoMapper só registra um WARNING (categoria LuckyPennySoftware.AutoMapper.License) e funciona igual.
      // Com chave: AutoMapper:LicenseKey (ou a env AUTOMAPPER_LICENSE_KEY, lida pelo próprio AutoMapper). NUNCA commitar a chave.
      cfg.LicenseKey = configuration["AutoMapper:LicenseKey"];
      cfg.AddProfile<ProductProfile>();
      cfg.AddProfile<CatalogProfile>();
  });
  ```
  NÃO silenciar o warning de licença na API (é conteúdo do README); nos testes, pode filtrar
  (`AddFilter("LuckyPennySoftware.AutoMapper.License", LogLevel.None)`).
- **Validação no startup (à mão, peça 5):** `App:ValidateMappings` (padrão `true`): depois do `Build()`, resolver o
  `IMapper` e chamar `mapper.ConfigurationProvider.AssertConfigurationIsValid()`. Comentário: "o MapStruct faz isso
  no `javac`; aqui, ou você chama, ou descobre em produção". Também um teste `AutoMapperConfigurationTests` que chama o
  mesmo método (o jeito que a documentação do AutoMapper recomenda).

### As regras no AutoMapper (peça 1, `CatalogProfile`)
| Regra | AutoMapper 16 |
|---|---|
| renomear `name` → `title` | `.ForCtorParam("title", o => o.MapFrom(s => s.Name))` (o `CatalogEntryView` é record posicional: mapeia pelo construtor) |
| achatar `supplier.name` → `supplierName` | **automático por convenção** (flattening do AutoMapper vale também para parâmetro de construtor; se não valer, `ForCtorParam` e documentar) |
| enum → enum com nomes diferentes | `CreateMap<StockStatus, Availability>().ConvertUsing(s => s switch { ... })` (o padrão do AutoMapper casa enum por nome e, sem casar, pelo valor numérico: pegadinha) |
| data → texto | `.ForCtorParam("releaseDate", o => o.MapFrom(s => s.ReleaseDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)))` |
| lista aninhada com renomeação | `CreateMap<Variant, VariantView>().ForCtorParam("color", o => o.MapFrom(s => s.ColorName))` |
| campo calculado `totalStock` | `.ForCtorParam("totalStock", o => o.MapFrom(s => s.Variants.Sum(v => v.Stock)))` |
| campo de origem ignorado (`internalCode`) | nada (o `AssertConfigurationIsValid` só olha o destino) |

### PATCH no AutoMapper (peça 4, `ProductProfile`)
```csharp
CreateMap<ProductPatch, Product>()
    .ForAllMembers(o => o.Condition((src, dest, srcMember) => srcMember != null));
// depois do ForAllMembers, para não serem sobrescritos:
    .ForMember(d => d.Id, o => o.Ignore())
    .ForMember(d => d.CreatedAt, o => o.Ignore());
```
**Pegadinha clássica a conferir com teste:** com `decimal?` → `decimal` e `int?` → `int`, o `srcMember` da
`Condition` pode chegar já convertido (`0`) e o PATCH zera o preço. Se o teste `{"name":"x"}` mantém o preço` falhar,
trocar por `PreCondition` por membro (`.ForMember(d => d.Price, o => { o.PreCondition(s => s.Price.HasValue); o.MapFrom(s => s.Price!.Value); })`)
e documentar no README e no validacao-net.md qual versão funcionou. O smoke cobre (`PATCH {price}` e `{name:null, stock}`).

### Projeção no AutoMapper (peça 3)
`CreateMap<Product, ProductCard>().ForMember(d => d.Title, o => o.MapFrom(s => s.Name))` e, no repository,
`MongoProductRepository.CardsQuery(...)` → `_mapping.ProjectToCard(query)` (`ProjectTo<ProductCard>(configurationProvider)`).
O teste da MQL (`$project` com `$name`) passa a rodar para **os dois** mappers. Pegadinha (README): `Map<List<ProductCard>>`
sobre o resultado de um `Find` traria o documento inteiro do banco; o `ProjectTo` é o que vira `$project`. Muita
reclamação de "AutoMapper gasta memória" é isso (carregar a entidade inteira para mapear 3 campos).

### Item obrigatório: "o que um lado tem pronto e o outro precisa codar à mão" (SUBSTITUI a tabela da versão 1)
| Recurso | Tem pronto | No outro lado, à mão | Onde fica observável |
|---|---|---|---|
| **Erro de mapeamento detectado antes de rodar** (campo de destino sem origem) | **Spring/MapStruct**: `unmappedTargetPolicy = ReportingPolicy.ERROR` quebra o **build** (`mvn compile`); não existe "mapper inválido rodando" | **.NET/AutoMapper**: a configuração só é validada se **você** chamar `AssertConfigurationIsValid()`. O repo chama em dois lugares escritos à mão: no startup (`App:ValidateMappings`) e num teste. Sem isso, o campo novo fica com o default e ninguém percebe | teste nos dois lados (Java: `GeneratedCodeTest` / build; .NET: `AutoMapperConfigurationTests` + um teste que monta uma config com um campo sem origem e espera `AutoMapperConfigurationException`) + README "Quebre o build de propósito" (Java) / "Quebre a configuração de propósito" (.NET) |
| **Projeção no banco derivada do mapper** | **.NET**: `ProjectTo<ProductCard>(config)` (AutoMapper; o Mapperly baseline faz o mesmo com `IQueryable`) → `$project` com `title ← $name` | **Spring**: `Query.fields()` à mão + teste que trava DTO e projeção (igual à versão 1) | peça 3: `GET /api/products/cards` |

E a peça 2 (shapes) vira **"os dois têm pronto"**: `ConversionService.convert(obj, tipo)` no Spring ↔
`IMapper.Map(obj, tipoOrigem, tipoDestino)` no AutoMapper. É conteúdo: "o `IMapper` do AutoMapper é o
`ConversionService` do .NET" (e o `MapperRegistry` à mão continua existindo, mas só no modo Mapperly, para mostrar
o que o AutoMapper resolve). README: **"O que o .NET não tem pronto (e tudo bem)"** fala da validação em
compile-time; **"O que o Spring não tem pronto (e tudo bem)"** continua com a projeção.

### Peça 6 — Consumo de RAM (NOVA, nos dois repos)
A pergunta do público: "o AutoMapper consome muita RAM?". Duas medições, com a MESMA fonte nos dois lados:

**`GET /api/diagnostics/memory`** (sem auth) — fotografia do processo:
```json
{ "stack": "aspnetcore-10", "mapper": "automapper", "rssBytes": 123, "peakRssBytes": 456, "heapUsedBytes": 78,
  "heapCommittedBytes": 90, "totalAllocatedBytes": 1234, "gcCount": 3, "uptimeMs": 4567 }
```
| Campo | Java | .NET |
|---|---|---|
| `rssBytes` / `peakRssBytes` | `VmRSS` / `VmHWM` de `/proc/self/status` (kB × 1024). Fora do Linux (arquivo ausente): `0`, documentado | **mesma fonte**: ler `/proc/self/status` (não usar `Environment.WorkingSet`, para a fonte ser idêntica) |
| `heapUsedBytes` | `MemoryMXBean.getHeapMemoryUsage().getUsed()` | `GC.GetTotalMemory(false)` (NÃO `GCMemoryInfo.HeapSizeBytes`, que é da última coleta e vale 0 antes da primeira) |
| `heapCommittedBytes` | `getHeapMemoryUsage().getCommitted()` | `GC.GetGCMemoryInfo().TotalCommittedBytes` (da última coleta; pode ser 0 antes da primeira, documentar) |
| `totalAllocatedBytes` | `((com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean()).getTotalThreadAllocatedBytes()` (JDK 21+; plano B: somar `getThreadAllocatedBytes(ids)`) | `GC.GetTotalAllocatedBytes(false)` |
| `gcCount` | soma de `GarbageCollectorMXBean.getCollectionCount()` | `GC.CollectionCount(0)` (no .NET, uma coleta gen1/gen2 também incrementa a contagem gen0: usar só a gen0 = total de coletas; comentar) |
| `uptimeMs` | `RuntimeMXBean.getUptime()` | `(long)(DateTime.UtcNow - Process.GetCurrentProcess().StartTime.ToUniversalTime()).TotalMilliseconds` |
`mapper`: Java `"mapstruct"`; .NET `"automapper"` ou `"mapperly"`. Todos os números inteiros (long).

**`GET /api/diagnostics/mapping-cost?iterations=N`** (sem auth) — microbenchmark do mapper isolado, na thread da requisição:
mapeia o `CatalogEntry` fixo do showcase → `CatalogEntryView` (o mapeamento mais rico do post) N vezes.
- `iterations`: padrão 10000, limitado a [1, 1000000]. Aquecimento antes de medir: `min(iterations, 1000)` chamadas não medidas.
- Medição: bytes alocados pela thread (Java `((com.sun.management.ThreadMXBean) ...).getCurrentThreadAllocatedBytes()`;
  .NET `GC.GetAllocatedBytesForCurrentThread()`) e tempo (`System.nanoTime()` / `Stopwatch.GetTimestamp()`).
- `checksum` = soma do `totalStock` de cada view mapeada (7 × N): prova que o trabalho aconteceu e impede o JIT de eliminar o laço.
- Resposta: `{"mapper":"automapper","iterations":1000,"bytesPerOp":123.4,"nsPerOp":456.7,"checksum":7000}` (`bytesPerOp` e
  `nsPerOp` com 1 casa decimal, como número).
- Pacote/pasta `diagnostics` (Java: `controller/DiagnosticsController` + `service/MemoryDiagnostics`; .NET:
  `Controllers/DiagnosticsController` + `Services/MemoryDiagnostics`). OpenAPI: os dois endpoints documentados (tag "Diagnostics").
- Ressalva no README: microbenchmark caseiro, não JMH/BenchmarkDotNet; serve para ordem de grandeza (e para comparar
  AutoMapper x Mapperly no MESMO runtime, que é a comparação justa).

**k6 (peça 6):** o `load.js` grava a memória **ociosa** (no `setup`, antes de criar os produtos), a memória **depois
da carga** e o `mapping-cost?iterations=100000` (no `teardown`) como métricas `Gauge`, que entram no summary JSON.
No .NET, rodar o k6 **duas vezes**: `App__Mapper=automapper` (`STACK=aspnetcore-10`) e `App__Mapper=mapperly`
(`STACK=aspnetcore-10-mapperly`). Compose do -net: `App__Mapper: ${APP_MAPPER:-automapper}` no app e
`STACK: ${STACK:-aspnetcore-10}` no k6. README: o passo-a-passo das duas rodadas.

**Como ler (README e artigo):** RAM entre stacks é dominada pelo runtime (JVM x CLR, heap, JIT, GC), não pelo
mapper. A comparação justa do "custo do AutoMapper" é **AutoMapper x Mapperly no mesmo app .NET** (bytes por
mapeamento, RSS ocioso e depois da carga). Entre stacks, os números entram como contexto, sem vencedor.
Pegadinha de RAM clássica (README -net): criar `MapperConfiguration` por requisição (ou registrar o `IMapper` como
transient com config nova) recompila os planos de execução e vaza memória. O repo registra uma vez (singleton) e um
teste confere que duas requisições usam a mesma `IConfigurationProvider`.

**Configuração de memória dos runtimes (não mexer, só documentar no README, é conteúdo):** com `mem_limit: 1g`, a
JVM 25 é *container-aware* e usa por padrão `MaxRAMPercentage=25` (heap máximo ~256 MB); o .NET 10 usa Server GC no
ASP.NET Core e, desde o .NET 9, o **DATAS** (adaptação dinâmica do heap) ligado por padrão, que reduz o RSS do Server GC.
Cada app loga no startup o heap máximo (Java `Runtime.getRuntime().maxMemory()`; .NET `GC.GetGCMemoryInfo().TotalAvailableMemoryBytes`
e `GCSettings.IsServerGC`) para o README citar com número.

### `/health` ganha `mapper`
`{"status":"UP","stack":"spring-boot-4","mapper":"mapstruct"}` / `{"status":"UP","stack":"aspnetcore-10","mapper":"automapper"}`.

### Git
Branch `feat/automapper-memoria` nos dois repos (a `main` atual, com a versão 1 já verde, é a base). Merge na `main` só com CI verde.

## O tema em uma frase (versão 1, antes da Revisão 2)
Até o post 3, os dois lados mapeavam entidade ↔ DTO **à mão** (`ProductMapper.java` / `ProductMappings.cs`). Neste post
os dois trocam a mão por um **gerador de código em tempo de compilação**: o **MapStruct** (annotation processor do
`javac`) e o **Mapperly** (source generator do Roslyn). Mesma filosofia (nada de reflection em runtime, erro de
mapeamento vira **erro de compilação**, o código gerado é legível), diferenças de estilo (o MapStruct é explícito
e se pluga no `ConversionService` do Spring; o Mapperly achata por convenção e traduz o mapper para `IQueryable`).
E o elefante na sala do .NET: o **AutoMapper** (reflection + expressões compiladas em runtime) virou comercial na
versão 15 e a 14 (a última MIT) tem um CVE sem correção. Este repo explica por que não o usa.

O post mostra 5 peças, cada uma com um endpoint (ou teste) que deixa o comportamento VISÍVEL:
1. **Mapeamento rico sem banco** (`GET /api/mapping/showcase`): renomear, achatar objeto aninhado, enum → enum com
   nomes diferentes, data → texto com formato explícito, lista aninhada, campo calculado, campo de origem ignorado.
2. **"Shapes" por conversão genérica** (`GET /api/products/{id}?shape=detail|card|label`): a forma da resposta é
   escolhida em runtime. Pronto no Spring (`ConversionService`), à mão no .NET (registry de mappers).
3. **Projeção no banco a partir do mapper** (`GET /api/products/cards`): pronto no .NET (Mapperly gera
   `IQueryable<T>` → o driver do Mongo traduz para `$project`), à mão no Spring (`Query.fields()` escrito à mão).
4. **Atualização parcial** (`PATCH /api/products/{id}`): mapear um patch sobre a entidade existente ignorando `null`
   (`@MappingTarget` + `NullValuePropertyMappingStrategy.IGNORE` ↔ mapper `void` + `AllowNullPropertyAssignment = false`).
5. **Segurança em compile-time**: propriedade de destino sem origem = **build quebrado** nos dois lados
   (`unmappedTargetPolicy = ERROR` ↔ `RequiredMappingStrategy.Target` + diagnóstico `RMG012` como erro no `.editorconfig`).
   Observável no README (mensagem de erro real de cada compilador) e num teste que lê o código gerado (ver Testes).

### Item obrigatório da série: "o que um lado tem pronto e o outro precisa codar à mão" (nos DOIS sentidos)
| Recurso | Tem pronto | No outro lado, à mão | Onde fica observável |
|---|---|---|---|
| **Conversão genérica "objeto → tipo escolhido em runtime"** (`convert(source, targetType)`) | **Spring**: o `ConversionService` é do próprio framework. Cada mapper MapStruct estende `org.springframework.core.convert.converter.Converter<Product, X>`; com `componentModel = "spring"` ele vira bean e o Spring Boot registra **sozinho** todo bean `Converter` no `mvcConversionService`. O controller faz `conversionService.convert(product, shapeType)` | **.NET**: não existe conversor genérico no ASP.NET Core (o `IMapper.Map<T>(object)` que todo mundo conhece era do AutoMapper). Escrever `Mapping/IObjectMapper.cs` + `Mapping/MapperRegistry.cs` (~40 linhas): dicionário `(Type origem, Type destino) → Func<object, object>`, preenchido no startup com os métodos gerados pelo Mapperly | peça 2: `GET /api/products/{id}?shape=card` e `?shape=label` (mesmo JSON nos dois) + teste "par não registrado" |
| **Projeção no banco derivada do mapper** (ler do Mongo só os campos que o DTO usa, com as regras de renomeação do mapper) | **.NET**: o Mapperly gera `IQueryable<ProductCard> ProjectToCard(this IQueryable<Product> q)` como uma expressão `Select(...)`; o LINQ do driver (`collection.AsQueryable()`) traduz para `$project` com `title: "$name"` | **Spring**: o MapStruct não tem projeção (só mapeia objetos em memória). Escrever o `Query.fields().include("name").include("price")` **à mão**, alinhado com o `ProductCardMapper`, e um teste que trava os dois juntos. (O Spring Data tem projeção por DTO, `query(Product.class).as(Dto.class)`, mas ela casa por **nome** de propriedade e não entende o `@Mapping(source = "name", target = "title")` do MapStruct: citar no README) | peça 3: `GET /api/products/cards` (mesmo JSON) + teste que mostra a projeção gerada (`.NET`: a MQL do `IQueryable.ToString()`; Java: `query.getFieldsObject()`) |

README: **"O que o .NET não tem pronto (e tudo bem)"** (`ConversionService`) no repo -net e **"O que o Spring não tem
pronto (e tudo bem)"** (projeção a partir do mapper) no repo -java, cada repo citando também a seção do irmão em uma
linha. O artigo do post destaca a tabela acima.

## Domínio (reutilizado em toda a série)
Catálogo de produtos. Banco `lkd`, coleção `products`, documento IDÊNTICO ao dos posts 1 a 3:
```
{ _id: ObjectId, name: string, sku: string, price: decimal128, stock: int32, createdAt: date (UTC) }
```
- Java: `@Document("products")`, classe **mutável** com getters/setters (copiar `Product.java` do post 3: o
  `@MappingTarget` do PATCH precisa de setters), `@Id String id`, `BigDecimal price` com
  `@Field(targetType = FieldType.DECIMAL128)`, `int stock`, `Instant createdAt`; sem `_class`.
- .NET: copiar `Domain/Product.cs` do post 3 (`[BsonIgnoreExtraElements]`, `[BsonRepresentation(BsonType.ObjectId)] string? Id`,
  `[BsonRepresentation(BsonType.Decimal128)] decimal Price`, `DateTime CreatedAt` UTC, `get; set;`).
- `createdAt` truncado em milissegundos na criação, sai em JSON terminando em `Z`.
- **Escala do decimal preservada** (validada no post 3): `199.90` volta `199.90`. O smoke confere o texto cru.

JSON do produto (camelCase, igual nos dois; `ProductResponse`, o shape `detail`):
```
{ "id": "665f...", "name": "Teclado", "sku": "KB-001", "price": 199.90, "stock": 10, "createdAt": "..." }
```

## Arquitetura (MVC + Repository)
```
ProductController ─> ProductService ─> ProductRepository (interface do domínio) ─> MongoProductRepository
        │                  └─> mappers gerados (MapStruct / Mapperly)
        └─> ConversionService (Java) / IObjectMapper (.NET, à mão) — só no ?shape=
MappingController ─> CatalogService (dados fixos, sem Mongo) ─> CatalogEntryMapper
```
- Java: pacote base `br.com.leaosomogyi.lkd.mapeamento`; pacotes `controller`, `service`, `repository`, `domain`,
  `dto`, `mapping` (mappers MapStruct + `LkdMapperConfig`), `catalog` (domínio do showcase: `CatalogEntry`,
  `Supplier`, `Variant`, `StockStatus`), `web` (api key, correlation id, advice), `config`.
- .NET: namespace raiz `Lkd.Mapeamento.Api`; pastas `Controllers`, `Services`, `Repositories`, `Domain`, `Dtos`,
  `Mapping` (mappers Mapperly + `IObjectMapper`/`MapperRegistry`), `Catalog`, `Web`, `Configuration`.
  Solution `Lkd.Mapeamento.sln`, projetos `src/Lkd.Mapeamento.Api` e `tests/Lkd.Mapeamento.Tests`.
- **Os mappers à mão do post 3 (`dto/ProductMapper.java`, `Dtos/ProductMappings.cs`) NÃO vêm**: tudo é gerado.
- `IMongoClient` singleton, repository e services scoped (.NET); singletons no Spring.

Interface do repository (mesmas operações nos dois):

| Operação | Java | .NET |
|---|---|---|
| listar | `List<Product> findAll()` | `Task<IReadOnlyList<Product>> GetAllAsync(ct)` |
| por id | `Optional<Product> findById(String id)` | `Task<Product?> GetByIdAsync(string id, ct)` |
| inserir | `Product insert(Product p)` | `Task<Product> AddAsync(Product p, ct)` |
| atualizar | `boolean update(Product p)` | `Task<bool> UpdateAsync(Product p, ct)` |
| apagar | `boolean deleteById(String id)` | `Task<bool> DeleteAsync(string id, ct)` |
| **cards** | `List<ProductCard> findCards(int limit)` (ordenado por `_id` asc; projeção à mão, peça 3) | `Task<IReadOnlyList<ProductCard>> GetCardsAsync(int limit, ct)` (ordenado por `_id` asc; `ProjectToCard`, peça 3) |

Id inválido (não ObjectId) → tratado como inexistente (404), sem exceção.

## Endpoints

| Método | Rota | Auth | Resposta |
|---|---|---|---|
| GET | /health | não | 200 `{"status":"UP","stack":"spring-boot-4"}` / `"aspnetcore-10"` |
| GET | /api/products | não | 200 lista (`ProductResponse[]`) |
| GET | /api/products/cards?limit=N | não | 200 `[{"id","title","price"}]` — peça 3 |
| GET | /api/products/{id}?shape=S | não | 200 no formato do shape / 400 shape desconhecido / 404 — peça 2 |
| POST | /api/products | X-Api-Key | 201 + Location / 400 / 401 |
| PUT | /api/products/{id} | X-Api-Key | 200 / 400 / 404 / 401 |
| PATCH | /api/products/{id} | X-Api-Key | 200 / 400 / 404 / 401 — peça 4 |
| DELETE | /api/products/{id} | X-Api-Key | 204 / 404 / 401 |
| GET | /api/mapping/showcase | não | 200 objeto fixo — peça 1 |

- `limit` (cards): opcional, padrão 100, **limitado a [1, 1000]** (ajusta, não dá erro), ordem por `_id` asc.
- A rota literal `cards` tem prioridade sobre `{id}` nas duas stacks (conferir com teste).

### CRUD, validação, API key, correlation id e ProblemDetails (igual aos posts anteriores, versão enxuta)
- Validação do POST/PUT: name obrigatório, sku obrigatório, price > 0, stock >= 0 → 400 ProblemDetails com `errors`
  em camelCase. Mensagens EXATAS: `"name is required"`, `"sku is required"`, `"price is required"`,
  `"price must be greater than 0"`, `"stock is required"`, `"stock must be greater than or equal to 0"`.
  Title `"One or more validation errors occurred."`, detail `"See the 'errors' field for details."`.
  .NET: `SystemTextJsonValidationMetadataProvider` para as chaves camelCase.
- API key: header `X-Api-Key`, config `app.api-key` / `App:ApiKey` (default `lkd-demo-key`), comparação em tempo
  constante. Java: `HandlerInterceptor` em `/api/products/**` em POST/PUT/**PATCH**/DELETE. .NET: action filter +
  `[RequireApiKey]` nas actions de escrita (incluindo o PATCH). 401: title `"Unauthorized"`, detail
  `"Missing X-Api-Key header."` / `"Invalid X-Api-Key header."`.
- Correlation id (copiar do post 3): `X-Correlation-Id` válido (`^[A-Za-z0-9._-]{1,64}$`) volta; senão UUID/GUID.
  Header em TODA resposta e extension `correlationId` em todo ProblemDetails.
- 404: title `"Product not found"`, detail `"Product '<id>' was not found."`.
- 500 genérico: title `"Internal Server Error"`, detail `"An unexpected error occurred."` (sem stack trace).
- `type` rfc9110 (15.5.1 para 400, 15.5.2 para 401, 15.5.5 para 404, 15.6.1 para 500), `title`, `status`, `detail`, `instance`, `correlationId`.
- **Diferença intencional mantida:** POST/PATCH sem chave + corpo inválido → Java 401, .NET 400. Não "consertar". O smoke não cobre.
- JSON: **sem** a API estrita do post 3 (propriedade desconhecida é ignorada nos dois, que é o padrão do Jackson 3
  e do STJ). No .NET, **manter do post 3 só** `Encoder = JavaScriptEncoder.Create(UnicodeRanges.All)` (acentos sem
  escape) e `JsonStringEnumConverter(JsonNamingPolicy.SnakeCaseUpper)` (enum como `LOW_STOCK`), num
  `Configuration/JsonConfiguration.cs` curto. Java: nada a configurar (Jackson 3 já faz os dois). Nenhuma resposta
  deste post tem campo `null`.

### Peça 1 — Mapeamento rico: `GET /api/mapping/showcase` (determinístico, sem Mongo)
Domínio do showcase (pacote `catalog` / pasta `Catalog`; **records** nos dois lados, imutáveis):
- `CatalogEntry(id, name, sku, price, status, releaseDate, supplier, internalCode, variants)` com os valores:
  `id = "665f1c2e8a1b2c3d4e5f6a7b"`, `name = "Teclado mecânico"`, `sku = "KB-001"`, `price = 199.90` (Java
  `new BigDecimal("199.90")` / `199.90m`), `status = StockStatus.LOW`, `releaseDate = 2026-12-15` (`LocalDate` / `DateOnly`),
  `supplier = Supplier("ACME Periféricos Ltda", "BR")` (record `Supplier(name, country)`), `internalCode = "ACME-7781"`,
  `variants = [Variant("preto", 5), Variant("branco", 2)]` (record `Variant(colorName, stock)`).
- `StockStatus`: Java `AVAILABLE, LOW, SOLD_OUT` / .NET `Available, Low, SoldOut`.

DTO `CatalogEntryView` (record, pacote `dto` / pasta `Dtos`), nesta ordem:
`id`, `title`, `sku`, `price`, `availability` (enum `Availability`: Java `IN_STOCK, LOW_STOCK, OUT_OF_STOCK` /
.NET `InStock, LowStock, OutOfStock`), `releaseDate` (**String**), `supplierName`, `supplierCountry`, `totalStock` (int),
`variants` (`List<VariantView>`, record `VariantView(color, stock)`).

Resposta (o smoke compara por igualdade semântica do `jq` e confere trechos no texto cru):
```json
{"id":"665f1c2e8a1b2c3d4e5f6a7b","title":"Teclado mecânico","sku":"KB-001","price":199.90,"availability":"LOW_STOCK","releaseDate":"2026-12-15","supplierName":"ACME Periféricos Ltda","supplierCountry":"BR","totalStock":7,"variants":[{"color":"preto","stock":5},{"color":"branco","stock":2}]}
```

As regras, uma a uma (é a tabela que o README e o artigo vão mostrar):

| Regra | MapStruct (`mapping/CatalogEntryMapper.java`) | Mapperly (`Mapping/CatalogEntryMapper.cs`) |
|---|---|---|
| mesmo nome (`id`, `sku`, `price`) | automático | automático |
| renomear `name` → `title` | `@Mapping(target = "title", source = "name")` | `[MapProperty(nameof(CatalogEntry.Name), nameof(CatalogEntryView.Title))]` |
| achatar `supplier.name` → `supplierName`, `supplier.country` → `supplierCountry` | **explícito**: `@Mapping(target = "supplierName", source = "supplier.name")` (e o country) | **automático por convenção** (`SupplierName` = `Supplier` + `Name`). NÃO escrever `MapProperty` para eles: é conteúdo ("o Mapperly achata sozinho, o MapStruct quer que você diga") |
| enum → enum com nomes diferentes (`status` → `availability`) | método `Availability toAvailability(StockStatus s)` com `@ValueMapping(source = "AVAILABLE", target = "IN_STOCK")` etc. + `@Mapping(target = "availability", source = "status")` | método `private static partial Availability ToAvailability(StockStatus s)` com `[MapEnumValue(StockStatus.Available, Availability.InStock)]` etc. + `[MapProperty(nameof(CatalogEntry.Status), nameof(CatalogEntryView.Availability))]` |
| data → texto com formato EXPLÍCITO | `@Mapping(target = "releaseDate", dateFormat = "yyyy-MM-dd")` | `[MapProperty(nameof(CatalogEntry.ReleaseDate), nameof(CatalogEntryView.ReleaseDate), StringFormat = "yyyy-MM-dd")]` (sem isso o Mapperly chama `ToString()`, que depende da cultura: pegadinha) |
| lista aninhada com renomeação (`variants[].colorName` → `color`) | método `VariantView toView(Variant v)` com `@Mapping(target = "color", source = "colorName")` (o MapStruct usa para a lista) | método `private static partial VariantView ToView(Variant v)` com `[MapProperty(nameof(Variant.ColorName), nameof(VariantView.Color))]` |
| campo calculado `totalStock` (soma dos `variants[].stock`) | `@Mapping(target = "totalStock", source = "variants", qualifiedByName = "sumStock")` + `@Named("sumStock") default int sumStock(List<Variant> v)` | `[MapProperty(nameof(CatalogEntry.Variants), nameof(CatalogEntryView.TotalStock), Use = nameof(SumStock))]` + `private static int SumStock(IReadOnlyList<Variant> v)` |
| campo de origem que NÃO vai para o DTO (`internalCode`) | nada a fazer (o MapStruct só reclama de destino sem origem) | nada a fazer com `RequiredMappingStrategy.Target` (ver peça 5) |

- Checagens do smoke no texto cru: `"title":"Teclado mecânico"` (sem escape), `"price":199.90`, ausência de
  `internalCode`, `colorName` e `"name"`.

### Peça 2 — Shapes: `GET /api/products/{id}?shape=detail|card|label` (pronto no Spring, à mão no .NET)
| shape | DTO | JSON |
|---|---|---|
| `detail` (padrão quando `shape` não vem) | `ProductResponse` | o produto completo (6 chaves) |
| `card` | `ProductCard(id, title, price)` | `{"id":"...","title":"Teclado","price":199.90}` |
| `label` | `ProductLabel(sku, text)` | `{"sku":"KB-001","text":"KB-001 \| Teclado \| 199.90"}` |

- `text` = `sku + " | " + name + " | " + preço` com o preço em texto **com a escala original e ponto decimal**
  (Java `price.toPlainString()`; .NET `price.ToString(CultureInfo.InvariantCulture)`, que preserva os zeros do `decimal`).
- `shape` em minúsculas, comparação exata. Desconhecido (inclusive `""`) → 400 ProblemDetails, **checado ANTES de buscar o produto**:
  ```json
  { "type": "https://tools.ietf.org/html/rfc9110#section-15.5.1", "title": "Unknown shape", "status": 400,
    "detail": "Shape 'xml' is not supported. Use one of: card, detail, label.", "instance": "/api/products/<id>",
    "allowed": ["card", "detail", "label"], "correlationId": "..." }
  ```
- **Java (pronto):** três mappers MapStruct, um por destino, cada um `interface ProductXxxMapper extends Converter<Product, Xxx>`
  (`ProductResponseMapper`, `ProductCardMapper`, `ProductLabelMapper`; uma interface Java não pode implementar
  `Converter` duas vezes com genéricos diferentes, por isso três). Todos com `@Mapper(config = LkdMapperConfig.class)`.
  O controller recebe `@Qualifier("mvcConversionService") ConversionService` (comentar por que o qualifier: deixa
  explícito QUAL conversion service; o Boot registra nele todo bean `Converter` via `ApplicationConversionService.addBeans`)
  e um `Map<String, Class<?>> SHAPES` (`LinkedHashMap`/`Map.of` + lista ordenada para a mensagem). Faz
  `conversionService.convert(product, SHAPES.get(shape))`.
  - `ProductLabelMapper`: `@Mapping(target = "text", expression = "java(labelText(product))")` + `default String labelText(Product p)`.
  - Os outros endpoints (GET por id sem shape, lista, POST, PUT, PATCH) usam os mappers injetados diretamente
    (tipados), não o `ConversionService`. O `ConversionService` é só para o "tipo escolhido em runtime".
  - **Pegadinha (README + teste):** o conversion service padrão tem o `ObjectToObjectConverter`, que converte
    sozinho se o DTO tiver `static from(Product)`, `valueOf(Product)`, `of(Product)` ou um construtor que receba
    `Product`. Os DTOs deste repo NÃO têm nada disso (o mapeamento é do MapStruct). Teste: um
    `DefaultConversionService` novo (sem os mappers) diz `canConvert(Product.class, ProductCard.class) == false`.
- **.NET (à mão):** `Mapping/IObjectMapper.cs`:
  ```csharp
  public interface IObjectMapper
  {
      bool CanMap(Type sourceType, Type targetType);
      object Map(object source, Type targetType);        // InvalidOperationException se o par não existe
      TTarget Map<TTarget>(object source) where TTarget : notnull;
  }
  ```
  `Mapping/MapperRegistry.cs` implementa com `FrozenDictionary<(Type, Type), Func<object, object>>` montado por um
  builder (`Register<TSource, TTarget>(Func<TSource, TTarget> map)`), e `Configuration/MappingConfiguration.cs`
  (`AddLkdMapping(this IServiceCollection)`) registra o singleton com os 3 pares chamando os métodos gerados pelo Mapperly
  (`ProductMapper.ToResponse`, `ToCard`, `ToLabel`). Comentário no topo do `MapperRegistry`: "isto é o que o
  `ConversionService` do Spring já faz; no .NET ou você escreve, ou usa o `IMapper` do AutoMapper (comercial)".
  O controller tem o mesmo dicionário de shapes e chama `objectMapper.Map(product, shapeType)`.
  - `ProductLabel.Text` via `[MapPropertyFromSource(nameof(ProductLabel.Text), Use = nameof(LabelText))]` +
    `private static string LabelText(Product p)`.
- OpenAPI: o retorno do GET por id é "um dos 3" (Java `@ApiResponse` com `oneOf` dos três schemas ou só documentar
  `ProductResponse` + descrição do `shape`; .NET `[ProducesResponseType<ProductResponse>(200)]` + descrição). Basta
  que o parâmetro `shape` apareça com os valores no documento (`@Parameter(schema = @Schema(allowableValues = {...}))` /
  `[Description]` ou enum no schema; o smoke não confere).

### Peça 3 — Projeção: `GET /api/products/cards?limit=N` (pronto no .NET, à mão no Spring)
Resposta: `[{"id":"...","title":"Teclado","price":199.90}, ...]` (3 chaves), ordenado por `_id` asc, até `limit`.
**O Mongo devolve só `_id`, `name` e `price`** (o resto nem sai do banco).
- **.NET (pronto):** no `Mapping/ProductMapper.cs` (static partial class com `[Mapper(...)]`):
  ```csharp
  [MapProperty(nameof(Product.Name), nameof(ProductCard.Title))]
  public static partial IQueryable<ProductCard> ProjectToCard(this IQueryable<Product> query);
  ```
  e no repository:
  ```csharp
  var query = _collection.AsQueryable().OrderBy(p => p.Id).Take(limit).ProjectToCard();
  return await IAsyncCursorSourceExtensions.ToListAsync(query, ct); // explícito: ambiguidade de ToListAsync no .NET 10 (lição do post 1)
  ```
  (se `IAsyncCursorSourceExtensions.ToListAsync` não aceitar o `IQueryable` do LINQ3, usar
  `MongoQueryable.ToListAsync(query, ct)`; documentar qual funcionou). `ProductCard` = `sealed record` com
  propriedades `required ... { get; init; }` (NÃO posicional: gera `new ProductCard { ... }`, um `MemberInit`, que o
  LINQ3 traduz sem depender de casar parâmetro de construtor). Mesmo DTO usado pelo `ToCard` do shape `card`.
  Teste (sem Mongo de verdade): `new MongoClient("mongodb://localhost:27017").GetDatabase("lkd").GetCollection<Product>("products").AsQueryable()`
  + a mesma cadeia → `query.ToString()` contém `$project` e `"title" : "$name"` (o `ToString()` do LINQ3 traduz sem
  conectar; se precisar de conexão, marcar o teste com `Skip` e documentar). É o print do post.
- **Java (à mão):** no `MongoProductRepository`:
  ```java
  // À mão: o MapStruct não gera projeção. Esta lista PRECISA bater com o ProductCardMapper (teste ProductCardProjectionTest).
  static Query cardsQuery(int limit) {
      Query q = new Query().with(Sort.by(Sort.Direction.ASC, "_id")).limit(limit);
      q.fields().include("name").include("price"); // _id vem por padrão
      return q;
  }
  public List<ProductCard> findCards(int limit) {
      return mongoTemplate.find(cardsQuery(limit), Product.class).stream().map(cardMapper::convert).toList();
  }
  ```
  (o `Product` parcial tem `sku`/`createdAt` null e `stock` 0, que o `ProductCardMapper` não lê). Teste:
  `cardsQuery(10).getFieldsObject()` == `{"name": 1, "price": 1}` e um teste que falha se alguém adicionar uma
  propriedade ao `ProductCard` sem atualizar a projeção (ex.: comparar os componentes do record `ProductCard` com
  os campos incluídos + `id`, traduzindo `title` → `name` por uma constante documentada). README: citar o
  `mongoTemplate.query(Product.class).as(ProductCard.class)` do Spring Data e por que ele não serve aqui
  (projeção por nome: não sabe que `title` vem de `name`).

### Peça 4 — Atualização parcial: `PATCH /api/products/{id}`
Corpo `ProductPatch` (todos opcionais): `{"name"?: string, "sku"?: string, "price"?: number, "stock"?: int}`.
Ausente **ou `null`** = mantém o valor atual (NÃO é JSON Merge Patch / RFC 7396, onde `null` apaga: citar no README).
`id` e `createdAt` nunca mudam. Resposta 200 com o `ProductResponse` atualizado (persistido via `update`).
- Validação (só do que veio): name presente e em branco → `"name must not be blank"`; sku presente e em branco →
  `"sku must not be blank"`; price presente e <= 0 → `"price must be greater than 0"`; stock presente e < 0 →
  `"stock must be greater than or equal to 0"`. Mesmo 400 de validação da série (title, detail, `errors` camelCase).
  `{}` é válido (200, nada muda). Ordem: 401 (Java) → 400 validação → 404.
  - Java: `record ProductPatch(@Pattern(regexp = "(?s).*\\S.*", message = "name must not be blank") String name, ... @DecimalMin(value = "0", inclusive = false, ...) BigDecimal price, @Min(value = 0, ...) Integer stock)` (`null` passa em todas).
  - .NET: `sealed class ProductPatch` com `string? Name`, `string? Sku`, `decimal? Price`, `int? Stock` e um atributo
    próprio `[NotBlankIfPresent]` (`null` → válido; string vazia ou só espaços → inválido). **NÃO** usar
    `[RegularExpression]` sozinho: ele considera `""` válido (pegadinha). `[Range]` com `decimal?`/`int?` ignora `null` (ok).
- **Java:** no `ProductMapper` (MapStruct):
  ```java
  @BeanMapping(nullValuePropertyMappingStrategy = NullValuePropertyMappingStrategy.IGNORE)
  @Mapping(target = "id", ignore = true)
  @Mapping(target = "createdAt", ignore = true)
  void applyPatch(ProductPatch patch, @MappingTarget Product product);
  ```
- **.NET:** no `ProductMapper` (Mapperly), com `AllowNullPropertyAssignment = false` **no método** se a versão permitir
  (`[MapperDefaults]`/atributo no método) ou num mapper separado `ProductPatchMapper` com
  `[Mapper(AllowNullPropertyAssignment = false)]` (para não afetar os outros métodos):
  ```csharp
  [MapperIgnoreTarget(nameof(Product.Id))]
  [MapperIgnoreTarget(nameof(Product.CreatedAt))]
  public static partial void ApplyPatch(ProductPatch patch, Product product);
  ```
  Conferir no código gerado que `decimal?` → `decimal` vira `if (patch.Price != null) product.Price = patch.Price.Value;`
  (e não `?? default`). Teste: PATCH só com `price` mantém `name`, `sku`, `stock`, `createdAt`.
- Também via mapper: `ProductRequest → Product` (POST/PUT; ignorar `id` e `createdAt`, que o service preenche) e
  `Product → ProductResponse`.

### Peça 5 — Erro de mapeamento é erro de COMPILAÇÃO
- **Java:** `mapping/LkdMapperConfig.java`:
  ```java
  @MapperConfig(componentModel = MappingConstants.ComponentModel.SPRING,
                injectionStrategy = InjectionStrategy.CONSTRUCTOR,
                unmappedTargetPolicy = ReportingPolicy.ERROR)
  public interface LkdMapperConfig {}
  ```
  `pom.xml`: `maven-compiler-plugin` com `annotationProcessorPaths` contendo `mapstruct-processor` (versão
  `${mapstruct.version}`). **Pegadinha:** ao declarar `annotationProcessorPaths`, o `javac` deixa de descobrir
  processors pelo classpath; se o projeto usar outro (ex.: `spring-boot-configuration-processor`), ele também
  precisa estar na lista. Não usar Lombok. Opcional `-Amapstruct.verbose=true` só se ajudar no CI.
- **.NET:** todos os mappers com `[Mapper(RequiredMappingStrategy = RequiredMappingStrategy.Target, EnumMappingStrategy = EnumMappingStrategy.ByName)]`
  (confira os nomes na 4.3) e `.editorconfig` na raiz do repo com
  `dotnet_diagnostic.RMG012.severity = error` (membro de destino sem origem) — confira o ID no site do Mapperly
  (Analyzer diagnostics) e anote o que usou. `RMG020` (membro de origem não usado) fica como `none`/`suggestion`.
- README de cada lado: seção **"Quebre o build de propósito"** com o passo-a-passo (adicionar `String color` /
  `string Color` ao `CatalogEntryView` e rodar `mvn compile` / `dotnet build`) e a mensagem de erro **real** colada
  (o orquestrador pode completar depois do CI; deixe o texto esperado marcado como _(conferir)_).
- Teste (os dois): o código gerado existe e é código comum, legível. Java: `ProductCardMapperImpl` existe e tem
  `@Component` (`Class.forName(...)` + `isAnnotationPresent`). .NET: reflection sobre o assembly mostrando que
  `ProductMapper.ToResponse` não usa `System.Reflection.Emit`/expressões (basta um teste de que o método é `static`
  e um comentário apontando `obj/.../generated` com `EmitCompilerGeneratedFiles=true` no csproj, que o README cita).
  Ligar `<EmitCompilerGeneratedFiles>true</EmitCompilerGeneratedFiles>` no csproj da API (o código gerado fica em
  `obj/Generated/Riok.Mapperly/...`; colar um trecho do gerado no README, ex. o `ApplyPatch`). Java: colar um trecho do
  `target/generated-sources/annotations/.../ProductMapperImpl.java` (`applyPatch`).

## E o AutoMapper? (versão 1; na Revisão 2 ele ENTRA no código, estes fatos vão para a seção "Licença e segurança" do README -net)
Fatos conferidos em 14/12/2026 (citar com link):
- O AutoMapper (Jimmy Bogard, hoje LuckyPennySoftware) mudou de licença na **versão 15** (2025): dual license, uso
  comercial com chave paga. Última versão: **17.0.0** (12/11/2026), que mira o .NET 11 e removeu .NET 8 e 9.
- A **14.0.0** (a última MIT) é afetada pelo **CVE-2026-32933 / GHSA-rvv3-g6hj-g44x** (DoS por recursão sem
  limite, CVSS 7.5); as correções saíram só nas linhas comerciais (15.1.x/16.1.1+; a 15.1.1 foi despublicada,
  use 15.1.3+; 16.3.0 e 15.1.4 corrigiram mais dois DoS de `MaxDepth`).
- Conceitualmente: AutoMapper = convenção + reflection/expressões compiladas no **runtime**; erro de configuração só
  aparece com `AssertConfigurationIsValid()` num teste ou em produção. O Mapperly faz o mesmo trabalho no **compile-time**.
  Equivalente Java do AutoMapper: ModelMapper (reflection, Apache 2.0). Citar, sem usar.
- Tom: informativo, sem bater em ninguém (o mantenedor tem direito de cobrar; o post mostra a alternativa).

## Swagger / OpenAPI
Padrão da série: `orquestracao/_padrao/swagger.md`. Lições que JÁ devem vir aplicadas:
- Java: `@ApiResponse(responseCode = "201", useReturnTypeSchema = true)` no POST, `@ApiResponse(responseCode = "204")`
  no DELETE, `springdoc.default-produces-media-type: application/json`, `@SecurityRequirement(name = "ApiKey")` também
  no PATCH. Testes de OpenAPI com `@SpringBootTest` + `@AutoConfigureMockMvc`.
- .NET: copiar `Configuration/OpenApiExtensions.cs` do post 3 (requisito de segurança com `context.Document`, schema
  transformer de números, `[ProducesResponseType]` 201/204, só `application/json`, `Examples` em vez de `Example`).
- **Lição do post 3:** conferir o schema do OpenAPI contra a resposta real. Aqui: `ProductCard` com `title` (não
  `name`) e o `CatalogEntryView` com os nomes do DTO. Os dois geradores leem o DTO, então devem bater; anotar se não.

## Configuração
- Mongo: Java `spring.mongodb.uri=${MONGODB_URI:mongodb://localhost:27017/lkd}`. .NET: `ConnectionStrings:MongoDb`
  (env `ConnectionStrings__MongoDb`), `Mongo:Database=lkd`.
- API key: Java `app.api-key=${APP_API_KEY:lkd-demo-key}`; .NET `App:ApiKey` (env `App__ApiKey`).
- Porta interna 8080 nos dois containers. Externas: Java 8081, .NET 8082.
- Logs com o correlation id (Java `%X{correlationId}`; .NET `BeginScope` + `IncludeScopes`).

## Docker
Igual ao post 3 (copiar e trocar nomes): multi-stage, usuário não-root, `.dockerignore`, compose com `mongo:8` +
healthcheck + volume, app com `cpus: "2"` e `mem_limit: 1g`, serviço `k6` (`grafana/k6:latest`) no profile `perf`,
`user: root`, envs `BASE_URL=http://app:8080`, `API_KEY`, `STACK` (`spring-boot-4` | `aspnetcore-10`), `RESULTS_DIR=/perf/results`,
volume `./perf:/perf`. Nome do projeto compose = nome do repo. Imagem `lkd-mapeamento-4-<stack>:local`.
Containers `lkd-map-java-mongo`/`lkd-map-java-app` e `lkd-map-net-mongo`/`lkd-map-net-app`.
O Docker build NÃO roda testes (mas compila: no Java o `mvn package -DskipTests` roda o annotation processor; no
.NET o `dotnet publish` roda o source generator — o README pode citar: "o mapper é gerado dentro do Dockerfile").

## CI (`.github/workflows/ci.yml`)
Copiar do post 3 (`../lkd-serializacao-json-3-<stack>/.github/workflows/ci.yml`) e trocar só o necessário (no .NET:
`Lkd.Mapeamento.sln`). Jobs `build-test` e `docker-smoke` (sobe `mongo app` com `--wait`, roda `scripts/smoke.sh`
na porta do lado, imprime 3 documentos do Mongo, logs do app, `down -v`). Gatilhos: push em `main`, `feat/**`, `ci/**`,
PR e `workflow_dispatch`. O smoke deixa UM produto gravado (`sku` `KB-KEEP`) para o passo "Documento gravado no Mongo".
**Novo (opcional, se for simples):** no `build-test`, um passo que imprime um trecho do código gerado
(Java: `sed -n '1,60p' target/generated-sources/annotations/br/com/leaosomogyi/lkd/mapeamento/mapping/ProductMapperImpl.java`;
.NET: `find . -path '*Riok.Mapperly*' -name '*.g.cs' | head -1 | xargs sed -n '1,60p'`), com `|| true`. Ajuda a colar o gerado no README.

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
health=$(curl -fsS "$BASE_URL/health")
jq -e '.status == "UP" and (.stack | length > 0) and (.mapper | length > 0)' <<<"$health" >/dev/null || fail "/health sem stack ou mapper: $health"
ok "/health ($(jq -r '.stack + " / " + .mapper' <<<"$health"))"

hdr=$(mktemp); body=$(mktemp)
ct='Content-Type: application/json'

# --- Peça 1: mapeamento rico (showcase determinístico) -------------------------------
expected='{"id":"665f1c2e8a1b2c3d4e5f6a7b","title":"Teclado mecânico","sku":"KB-001","price":199.90,"availability":"LOW_STOCK","releaseDate":"2026-12-15","supplierName":"ACME Periféricos Ltda","supplierCountry":"BR","totalStock":7,"variants":[{"color":"preto","stock":5},{"color":"branco","stock":2}]}'
code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -H 'X-Correlation-Id: smoke-123' "$BASE_URL/api/mapping/showcase")
[ "$code" = 200 ] || fail "showcase devolveu $code"
grep -qi '^content-type: application/json' "$hdr" || fail "showcase sem Content-Type application/json"
grep -qi '^x-correlation-id: smoke-123' "$hdr" || fail "correlation id não voltou no header"
jq -e --argjson exp "$expected" '. == $exp' "$body" >/dev/null || fail "showcase diferente do contrato: $(cat "$body")"
grep -q '"title":"Teclado mecânico"' "$body" || fail "acentos escapados no showcase: $(cat "$body")"
grep -q '"price":199.90' "$body" || fail "escala do decimal perdida no showcase: $(cat "$body")"
grep -q 'internalCode\|colorName\|"name"' "$body" && fail "campo de origem vazou no showcase: $(cat "$body")"
ok "showcase igual ao contrato (renomear, achatar, enum, data, lista, calculado)"

# --- CRUD + API key + validação ------------------------------------------------------
payload='{"name":"Teclado","sku":"KB-001","price":199.90,"stock":10}'
code=$(curl -s -o "$body" -w '%{http_code}' -X POST -H "$ct" -d "$payload" "$BASE_URL/api/products")
[ "$code" = 401 ] || fail "POST sem api key devolveu $code (esperado 401)"
ok "POST sem api key -> 401"

code=$(curl -s -o "$body" -w '%{http_code}' -X POST -H "$ct" -H "X-Api-Key: $API_KEY" -d '{"name":"","sku":"","price":0,"stock":-1}' "$BASE_URL/api/products")
[ "$code" = 400 ] || fail "POST inválido devolveu $code (esperado 400)"
jq -e '.errors.name and .errors.price and .errors.stock' "$body" >/dev/null || fail "400 sem errors camelCase: $(cat "$body")"
ok "POST inválido -> 400 com errors"

code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -X POST -H "$ct" -H "X-Api-Key: $API_KEY" -d "$payload" "$BASE_URL/api/products")
[ "$code" = 201 ] || fail "POST válido devolveu $code: $(cat "$body")"
grep -qi '^location:' "$hdr" || fail "201 sem header Location"
id=$(jq -r .id "$body")
ok "POST -> 201 (id $id)"

code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/$id")
[ "$code" = 200 ] || fail "GET por id devolveu $code"
jq -e '.name == "Teclado" and .sku == "KB-001" and .stock == 10 and (.createdAt | endswith("Z"))' "$body" >/dev/null || fail "GET com formato inesperado: $(cat "$body")"
grep -q '"price":199.90' "$body" || fail "escala do decimal perdida (esperado 199.90): $(cat "$body")"
ok "GET por id -> 200 (price 199.90 com a escala preservada)"

code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/000000000000000000000000")
[ "$code" = 404 ] || fail "GET inexistente devolveu $code"
jq -e '.status == 404 and (.correlationId | length > 0)' "$body" >/dev/null || fail "404 não é ProblemDetails: $(cat "$body")"
ok "GET inexistente -> 404"

# --- Peça 2: shapes (ConversionService x registry à mão) ------------------------------
code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/$id?shape=detail")
[ "$code" = 200 ] || fail "shape=detail devolveu $code"
jq -e 'keys == ["createdAt","id","name","price","sku","stock"]' "$body" >/dev/null || fail "shape=detail inesperado: $(cat "$body")"
ok "shape=detail -> produto completo"

code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/$id?shape=card")
[ "$code" = 200 ] || fail "shape=card devolveu $code"
jq -e --arg id "$id" '. == {"id":$id,"title":"Teclado","price":199.90}' "$body" >/dev/null || fail "shape=card inesperado: $(cat "$body")"
grep -q '"price":199.90' "$body" || fail "shape=card perdeu a escala: $(cat "$body")"
ok "shape=card -> $(jq -c . "$body")"

code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/$id?shape=label")
[ "$code" = 200 ] || fail "shape=label devolveu $code"
jq -e '. == {"sku":"KB-001","text":"KB-001 | Teclado | 199.90"}' "$body" >/dev/null || fail "shape=label inesperado: $(cat "$body")"
ok "shape=label -> $(jq -c . "$body")"

code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/$id?shape=xml")
[ "$code" = 400 ] || fail "shape desconhecido devolveu $code (esperado 400)"
jq -e '.title == "Unknown shape" and .allowed == ["card","detail","label"] and (.correlationId | length > 0)' "$body" >/dev/null || fail "400 de shape inesperado: $(cat "$body")"
ok "shape desconhecido -> 400 com a lista de shapes"

code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/000000000000000000000000?shape=card")
[ "$code" = 404 ] || fail "shape=card de produto inexistente devolveu $code"
ok "shape=card inexistente -> 404"

# --- Peça 3: projeção no banco --------------------------------------------------------
code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/cards?limit=1000")
[ "$code" = 200 ] || fail "cards devolveu $code"
jq -e --arg id "$id" '[.[] | select(.id == $id and .title == "Teclado")] | length == 1' "$body" >/dev/null || fail "cards sem o produto criado: $(cat "$body")"
jq -e 'all(.[]; keys == ["id","price","title"])' "$body" >/dev/null || fail "cards com campos fora do DTO: $(cat "$body")"
code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/cards?limit=1")
[ "$code" = 200 ] || fail "cards?limit=1 devolveu $code"
jq -e 'length == 1' "$body" >/dev/null || fail "cards ignorou o limit: $(cat "$body")"
ok "cards -> só id, title, price; limit respeitado"

# --- Peça 4: PATCH (atualização parcial que ignora null) -------------------------------
patch() { curl -s -o "$body" -w '%{http_code}' -X PATCH -H "$ct" "$@"; }
code=$(patch -d '{"price":149.90}' "$BASE_URL/api/products/$id")
[ "$code" = 401 ] || fail "PATCH sem api key devolveu $code (esperado 401)"
ok "PATCH sem api key -> 401"

code=$(patch -H "X-Api-Key: $API_KEY" -d '{"price":149.90}' "$BASE_URL/api/products/$id")
[ "$code" = 200 ] || fail "PATCH de price devolveu $code: $(cat "$body")"
jq -e --arg id "$id" '.id == $id and .name == "Teclado" and .sku == "KB-001" and .stock == 10' "$body" >/dev/null || fail "PATCH mexeu no que não veio: $(cat "$body")"
grep -q '"price":149.90' "$body" || fail "PATCH não aplicou o price 149.90: $(cat "$body")"
ok "PATCH {price} -> só o price mudou"

code=$(patch -H "X-Api-Key: $API_KEY" -d '{"name":"   ","stock":-1}' "$BASE_URL/api/products/$id")
[ "$code" = 400 ] || fail "PATCH inválido devolveu $code (esperado 400)"
jq -e '.errors.name and .errors.stock and (.errors.price | not)' "$body" >/dev/null || fail "400 do PATCH inesperado: $(cat "$body")"
ok "PATCH inválido -> 400 só com os campos enviados"

code=$(patch -H "X-Api-Key: $API_KEY" -d '{"name":null,"stock":3}' "$BASE_URL/api/products/$id")
[ "$code" = 200 ] || fail "PATCH com null devolveu $code: $(cat "$body")"
jq -e '.name == "Teclado" and .stock == 3' "$body" >/dev/null || fail "PATCH não ignorou o null: $(cat "$body")"
ok "PATCH {name:null, stock} -> null ignorado"

code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/$id")
jq -e '.name == "Teclado" and .stock == 3' "$body" >/dev/null || fail "PATCH não foi persistido: $(cat "$body")"
grep -q '"price":149.90' "$body" || fail "PATCH não persistiu o price: $(cat "$body")"
ok "PATCH persistido"

code=$(patch -H "X-Api-Key: $API_KEY" -d '{"stock":1}' "$BASE_URL/api/products/000000000000000000000000")
[ "$code" = 404 ] || fail "PATCH inexistente devolveu $code"
ok "PATCH inexistente -> 404"

code=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -H "X-Api-Key: $API_KEY" "$BASE_URL/api/products/$id")
[ "$code" = 204 ] || fail "DELETE devolveu $code"
ok "DELETE -> 204"

# Deixa um produto gravado para o CI mostrar o documento real no Mongo
code=$(curl -s -o "$body" -w '%{http_code}' -X POST -H "$ct" -H "X-Api-Key: $API_KEY" -d '{"name":"Teclado mecânico","sku":"KB-KEEP","price":199.90,"stock":10}' "$BASE_URL/api/products")
[ "$code" = 201 ] || fail "POST do produto mantido devolveu $code: $(cat "$body")"
ok "produto KB-KEEP mantido para inspeção"

# --- Peça 6: memória ------------------------------------------------------------------
code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/diagnostics/memory")
[ "$code" = 200 ] || fail "diagnostics/memory devolveu $code"
jq -e '(.mapper | length > 0) and ([.rssBytes, .peakRssBytes, .heapUsedBytes, .heapCommittedBytes, .totalAllocatedBytes, .gcCount, .uptimeMs] | all(type == "number" and . >= 0)) and .heapUsedBytes > 0 and .totalAllocatedBytes > 0 and .peakRssBytes >= .rssBytes' "$body" >/dev/null || fail "diagnostics/memory inesperado: $(cat "$body")"
ok "memória -> $(jq -c '{mapper, rssMiB: (.rssBytes / 1048576 | floor), heapMiB: (.heapUsedBytes / 1048576 | floor)}' "$body")"

code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/diagnostics/mapping-cost?iterations=1000")
[ "$code" = 200 ] || fail "diagnostics/mapping-cost devolveu $code"
jq -e '.iterations == 1000 and .checksum == 7000 and .bytesPerOp > 0 and .nsPerOp > 0 and (.mapper | length > 0)' "$body" >/dev/null || fail "diagnostics/mapping-cost inesperado: $(cat "$body")"
ok "custo do mapeamento -> $(jq -c . "$body")"

# --- Swagger ----------------------------------------------------------------------------
code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/openapi/v1.json")
[ "$code" = 200 ] || fail "openapi devolveu $code"
jq -e '.paths["/api/products"] and .paths["/api/products/cards"] and .paths["/api/products/{id}"].patch and .paths["/api/mapping/showcase"] and .paths["/api/diagnostics/memory"] and .components.securitySchemes.ApiKey' "$body" >/dev/null || fail "openapi sem as rotas ou sem esquema ApiKey"
ok "openapi"

code=$(curl -s -L -o /dev/null -w '%{http_code}' "$BASE_URL/swagger")
[ "$code" = 200 ] || fail "swagger ui devolveu $code"
ok "swagger ui"

echo "🎉 smoke test OK em $BASE_URL"
```
Notas: `jq` compara números como double (`199.90 == 199.9`), por isso a escala é conferida com `grep` no texto
cru. `grep -q ... && fail` não dispara o `set -e` (lista `&&`). `chmod +x` (`git update-index --chmod=+x`).
O `{"name":null,...}` do PATCH funciona nos dois (Jackson e STJ aceitam `null` em `String`/`string?`).

## perf/load.js — IDÊNTICO nos dois repos (byte a byte; copiar exatamente)
O objetivo é medir o **custo do mapeamento** por requisição: entidade → DTO (produto por id), conversão escolhida em
runtime (`shape=label`: `ConversionService` x registry), projeção no banco (cards de 50 produtos), um grafo rico sem
banco (showcase) e a atualização parcial (PATCH). NÃO é benchmark definitivo.
```javascript
// k6 - custo do mapeamento de objetos por requisição
// -----------------------------------------------------------------------------
// Script IDÊNTICO nos repos lkd-mapeamento-4-java e lkd-mapeamento-4-net.
// Só muda o ambiente (variáveis):
//   BASE_URL    URL do app            (default http://localhost:8080)
//   API_KEY     chave para setup/PATCH (default lkd-demo-key)
//   STACK       nome do arquivo final (default: o "stack" devolvido por /health;
//               no .NET com App__Mapper=automapper, use STACK=aspnetcore-10-automapper)
//   RESULTS_DIR pasta do summary JSON (default perf/results)
//
// Objetivo: medir o CUSTO DO MAPEAMENTO (entidade -> DTO, shape escolhido em
// runtime, projeção no banco, grafo rico e PATCH) e a MEMÓRIA do processo
// (ociosa, depois da carga e bytes por mapeamento), NÃO um benchmark definitivo.
// -----------------------------------------------------------------------------
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Gauge } from 'k6/metrics';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const API_KEY = __ENV.API_KEY || 'lkd-demo-key';
const RESULTS_DIR = (__ENV.RESULTS_DIR || 'perf/results').replace(/\/$/, '');
const PRODUCTS = 50;
const MAPPING_COST_ITERATIONS = 100000;

// Memória do processo (GET /api/diagnostics/memory): ociosa no setup, depois da carga no teardown.
const memIdleRss = new Gauge('mem_idle_rss_bytes');
const memIdleHeap = new Gauge('mem_idle_heap_used_bytes');
const memAfterRss = new Gauge('mem_after_rss_bytes');
const memAfterPeakRss = new Gauge('mem_after_peak_rss_bytes');
const memAfterHeap = new Gauge('mem_after_heap_used_bytes');
const memAfterHeapCommitted = new Gauge('mem_after_heap_committed_bytes');
const memAfterAllocated = new Gauge('mem_after_total_allocated_bytes');
const memAfterGcCount = new Gauge('mem_after_gc_count');
// Custo do mapper isolado (GET /api/diagnostics/mapping-cost), medido no teardown, já aquecido.
const mapBytesPerOp = new Gauge('mapping_bytes_per_op');
const mapNsPerOp = new Gauge('mapping_ns_per_op');

export const options = {
  setupTimeout: '120s',
  scenarios: {
    mapping: {
      executor: 'constant-vus',
      vus: 50,
      duration: '30s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{endpoint:get-product}': ['p(95)<250'],
    'http_req_duration{endpoint:shape-label}': ['p(95)<250'],
    'http_req_duration{endpoint:cards}': ['p(95)<500'],
    'http_req_duration{endpoint:showcase}': ['p(95)<250'],
    'http_req_duration{endpoint:patch}': ['p(95)<500'],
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

function memory() {
  const res = http.get(`${BASE_URL}/api/diagnostics/memory`, { tags: { endpoint: 'diagnostics' } });
  if (res.status !== 200) {
    throw new Error(`Falha ao ler a memória (${res.status}): ${res.body}`);
  }
  return res.json();
}

export function setup() {
  const stack = waitUntilHealthy();

  const idle = memory();
  memIdleRss.add(idle.rssBytes);
  memIdleHeap.add(idle.heapUsedBytes);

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

  const product = http.get(`${BASE_URL}/api/products/${id}`, {
    tags: { endpoint: 'get-product', name: 'GET /api/products/{id}' },
  });
  check(product, {
    'product 200': (r) => r.status === 200,
  });

  const label = http.get(`${BASE_URL}/api/products/${id}?shape=label`, {
    tags: { endpoint: 'shape-label', name: 'GET /api/products/{id}?shape=label' },
  });
  check(label, {
    'label 200': (r) => r.status === 200,
  });

  const cards = http.get(`${BASE_URL}/api/products/cards?limit=${PRODUCTS}`, {
    tags: { endpoint: 'cards', name: 'GET /api/products/cards' },
  });
  check(cards, {
    'cards 200': (r) => r.status === 200,
    'cards has all products': (r) => r.status === 200 && r.json('#') === PRODUCTS,
  });

  const showcase = http.get(`${BASE_URL}/api/mapping/showcase`, {
    tags: { endpoint: 'showcase', name: 'GET /api/mapping/showcase' },
  });
  check(showcase, {
    'showcase 200': (r) => r.status === 200,
  });

  const patched = http.patch(
    `${BASE_URL}/api/products/${id}`,
    JSON.stringify({ stock: Math.floor(Math.random() * 1000) }),
    {
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': API_KEY },
      tags: { endpoint: 'patch', name: 'PATCH /api/products/{id}' },
    },
  );
  check(patched, {
    'patch 200': (r) => r.status === 200,
  });
}

export function teardown() {
  const after = memory();
  memAfterRss.add(after.rssBytes);
  memAfterPeakRss.add(after.peakRssBytes);
  memAfterHeap.add(after.heapUsedBytes);
  memAfterHeapCommitted.add(after.heapCommittedBytes);
  memAfterAllocated.add(after.totalAllocatedBytes);
  memAfterGcCount.add(after.gcCount);

  const cost = http.get(`${BASE_URL}/api/diagnostics/mapping-cost?iterations=${MAPPING_COST_ITERATIONS}`, {
    tags: { endpoint: 'diagnostics' },
    timeout: '120s',
  });
  if (cost.status === 200) {
    mapBytesPerOp.add(cost.json('bytesPerOp'));
    mapNsPerOp.add(cost.json('nsPerOp'));
  }
}

export function handleSummary(data) {
  const stack = __ENV.STACK || (data.setup_data && data.setup_data.stack) || 'unknown';
  return {
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
    [`${RESULTS_DIR}/summary-${stack}.json`]: JSON.stringify(data, null, 2),
  };
}
```
Criar `perf/results/.gitkeep`. O k6 roda com o banco zerado (`down -v` entre rodadas), então `cards?limit=50`
devolve exatamente os 50 produtos do setup.

## Testes
- Java: JUnit 5. `@WebMvcTest` (pacote `org.springframework.boot.webmvc.test.autoconfigure`) para controllers com
  `@MockitoBean` do service. **Atenção:** os mappers MapStruct são `@Component` gerados: o slice `@WebMvcTest` NÃO os
  carrega (só controllers, advice, `Converter`... confira: o slice inclui beans `Converter`/`GenericConverter`, então
  os três `ProductXxxMapper` podem entrar sozinhos; o `ProductMapper` e o `CatalogEntryMapper` não). Use
  `@Import({ProductResponseMapperImpl.class, ...})` onde precisar e documente o que o slice pegou sozinho (é conteúdo).
  `@SpringBootTest` + `@AutoConfigureMockMvc` sem Mongo (repository de teste em memória com o nome
  `mongoProductRepository`, como nos posts 2 e 3; o `findCards` do fake usa o `ProductCardMapper`) para: showcase igual ao contrato
  (texto cru `"title":"Teclado mecânico"`), shapes (os 3 + desconhecido + 404, e o shape checado antes do 404),
  cards (3 chaves, limit), PATCH (só price; `null` ignorado; validação só do que veio; `{}`; 404; 401), escala
  `199.90`, OpenAPI. Unitários sem Spring: `CatalogEntryMapper` via `Mappers.getMapper(...)` NÃO funciona com
  `componentModel = spring` + injeção por construtor quando há `uses`; instancie o `Impl` com `new` (documente).
  Teste do `ObjectToObjectConverter` (peça 2) e da projeção (peça 3). Surefire com `-XX:+EnableDynamicAgentLoading`.
- .NET: xUnit + `WebApplicationFactory<Program>` com o repository Mongo substituído por um fake em memória
  (`InMemoryProductRepository`, cujo `GetCardsAsync` usa `ProductMapper.ProjectToCard` sobre `list.AsQueryable()`:
  o MESMO mapper gerado funciona em LINQ-to-Objects, é conteúdo). Testes equivalentes aos do Java, mais: unitários
  do `MapperRegistry` (par registrado, par não registrado → `InvalidOperationException`, `CanMap`), do
  `[NotBlankIfPresent]` (`null` ok, `""` e `"   "` inválidos), da MQL do `ProjectToCard` (peça 3), do `ApplyPatch`
  (`decimal?` null não zera o preço) e do `StringFormat` da data rodando com `CultureInfo.CurrentCulture = new("pt-BR")`
  (prova que a data não depende da cultura).
- Nenhum teste depende de Mongo real (o CI cobre o Mongo no job `docker-smoke`).

## README (CAPRICHADO, pt-BR) — mesma estrutura dos posts anteriores
1. Título + badges (Java 25 / Spring Boot 4.2 / MapStruct 1.6 ou .NET 10 / ASP.NET Core 10 / Mapperly 4.3) + parágrafo
   da série, link do repo irmão e do central (`https://github.com/LeaoSomogyi/lkd-java-vs-net-posts`).
2. O que este repo demonstra (as 5 peças em bullets).
3. Arquitetura: Mermaid das camadas + Mermaid mostrando **quando** o mapper nasce (`javac` + annotation processor →
   `ProductMapperImpl.java` → bean do Spring / Roslyn + source generator → `ProductMapper.g.cs` → método estático) e
   um `sequenceDiagram` do `GET /api/products/cards` (onde a projeção acontece: no Mongo no .NET; Java pede os campos à mão).
4. Como rodar (só Docker): `docker compose up --build`, curls de TODOS os endpoints (showcase, os 3 shapes + desconhecido,
   cards, POST, PATCH com price/null/inválido, POST sem api key → 401) e o Swagger (Authorize → `lkd-demo-key` → POST).
5. Tour pelo código: tabela "peça → arquivo → o que faz" com links relativos.
6. **"Regra por regra"**: a tabela da peça 1, do seu lado, com o trecho de código. (É a seção que o artigo mais cita.)
7. **"O código gerado"**: trecho real do `ProductMapperImpl.java` / `ProductMapper.g.cs` (o `applyPatch`/`ApplyPatch`) e
   onde encontrá-lo (`target/generated-sources/annotations` / `obj/Generated` com `EmitCompilerGeneratedFiles`).
8. **"Quebre o build de propósito"** (peça 5).
9. Pegadinhas (as do seu lado, lista abaixo).
10. Lado a lado com a outra stack: tabela de equivalências (`@Mapper` ↔ `[Mapper]`; `@Mapping(source, target)` ↔
    `[MapProperty]`; `ignore = true` ↔ `[MapperIgnoreTarget]`; `@ValueMapping` ↔ `[MapEnumValue]`; `dateFormat` ↔
    `StringFormat`; `qualifiedByName`/`@Named` ↔ `Use = nameof(...)`; `expression = "java(...)"` ↔
    `[MapPropertyFromSource(Use = ...)]`; `@MappingTarget` ↔ método `void` com o destino como 2º parâmetro;
    `NullValuePropertyMappingStrategy.IGNORE` ↔ `AllowNullPropertyAssignment = false`; `unmappedTargetPolicy = ERROR` ↔
    `RequiredMappingStrategy.Target` + `RMG012`; `componentModel = "spring"` ↔ classe estática (ou `AddSingleton` à mão);
    `@SubclassMapping` ↔ `[MapDerivedType]`; `@BeforeMapping`/`@AfterMapping` ↔ (não tem: método seu que chama o gerado);
    `ConversionService` ↔ (à mão); (não tem) ↔ projeção `IQueryable`; ModelMapper ↔ AutoMapper).
    Seções "O que o .NET não tem pronto (e tudo bem)" e "O que o Spring não tem pronto (e tudo bem)".
11. Repo -net: seção **"E o AutoMapper?"** (conteúdo acima). Repo -java: um parágrafo "E o ModelMapper?" com o mesmo raciocínio.
12. Testes: `mvn verify` / `dotnet test`.
13. Performance: como rodar o k6 e interpretar; seção "Resultados" com `_(preenchido após a validação local)_`.
14. Estrutura de pastas (tree). 15. Licença MIT (LICENSE, © 2026 Leão Somogyi). `.gitignore` adequado.

## Pegadinhas esperadas (incorporam as lições dos posts 1 a 3)
Java:
1. **`annotationProcessorPaths`** desliga a descoberta pelo classpath: todo processor precisa estar listado. Sem o
   `mapstruct-processor` lá, compila e o `ProductMapperImpl` não existe (falha só no contexto do Spring:
   "No qualifying bean of type ProductMapper").
2. **MapStruct 1.6.3 com JDK 25**: o processor pode avisar "supported source version" (warning, não erro). Anotar o que o CI mostrar.
3. **Achatamento não é automático** no MapStruct: `supplier.name` → `supplierName` precisa de `@Mapping`. Sem ele, com
   `unmappedTargetPolicy = ERROR`, o build quebra ("Unmapped target property: supplierName") — o que é bom.
4. **`ObjectToObjectConverter`** (peça 2): um `static from(Product)` num DTO faz o `ConversionService` converter
   "sozinho", passando por cima do MapStruct. Os DTOs não têm factory method por isso.
5. **`@WebMvcTest` e mappers**: o slice carrega beans `Converter`, mas não `@Component` comum (o `ProductMapperImpl`).
6. **Projeção à mão desalinha em silêncio**: incluir `name`/`price` e esquecer um campo novo do card = valor `null`
   na resposta, não erro. Por isso o teste que trava DTO + projeção.
7. **`@MappingTarget` exige setters** (entidade mutável). Com record como destino, o MapStruct não atualiza (cria
   outro): é por isso que o `Product` continua classe.
8. Lições dos posts 1 a 3: `@ApiResponse` 201/204, `@MockitoBean`, springdoc 3.2.1 fixo, `spring.mongodb.*`, sem `_class`,
   Maven Central 429 no CI (re-run), `HttpMessageNotReadableException` com 3 argumentos.

.NET:
1. **`DateOnly` → `string` sem `StringFormat`** chama `ToString()` com a cultura corrente (`15/12/2026` em pt-BR).
2. **`[RegularExpression]` aceita `""`** (só valida strings não vazias): o "não pode ser em branco se veio" precisa de atributo próprio.
3. **`AllowNullPropertyAssignment`** é por mapper: ligar no mapper inteiro muda também o POST/PUT. Isolar no `ProductPatchMapper` se preciso.
4. **Projeção LINQ3**: `record` posicional vira `NewExpression`; prefira `init`/`required` (`MemberInit`). E
   `ToListAsync` ambíguo no .NET 10 (`System.Linq.AsyncEnumerable` x driver): chamar a extensão do driver explicitamente.
5. **Diagnósticos do Mapperly são warnings por padrão**: sem o `.editorconfig`, destino sem origem compila (com
   warning) e o valor fica no default. `TreatWarningsAsErrors` NÃO está ligado na série; o `.editorconfig` resolve só os RMG.
6. **Mapper estático + DI**: o Mapperly não gera registro em DI (não precisa); o `IObjectMapper` à mão é que vai para o container.
7. **Acentos e enum no JSON** (lição do post 3): sem o encoder, `mecânico` sai escapado; sem o `JsonStringEnumConverter`, `availability` sai `1`.
8. Lições dos posts 1 a 3: `OpenApiSecuritySchemeReference` com `context.Document`, números `["integer","string"]`,
   `[ProducesResponseType]` 201/204, `Examples`, modelos em `Microsoft.OpenApi` 2.x.

Paridade (o orquestrador confere):
- `smoke.sh` e `load.js` byte a byte iguais (copiar desta spec).
- Showcase semanticamente igual e com os mesmos trechos crus; card, label e 400 de shape iguais.
- Textos de erro (inclusive os 4 do PATCH), `type`s, `correlationId` em todo ProblemDetails, header `X-Correlation-Id`.
- `/health` com `stack`. Cards com 3 chaves e o mesmo `limit`.
- Documento no Mongo idêntico ao dos posts anteriores (sem `_class`, `price` Decimal128 com a escala, `stock` int32).

## Qualidade
O ambiente dos agentes NÃO acessa Maven Central nem NuGet: não dá para compilar localmente. O build, os testes, o
Docker e o smoke rodam no GitHub Actions. Então:
- Código conservador, APIs que existem nas versões alvo; revise imports, pacotes e assinaturas duas vezes
  (principalmente as anotações do MapStruct 1.6 e os atributos/propriedades do Mapperly 4.3: `MapProperty`,
  `MapPropertyFromSource`, `MapperIgnoreTarget`, `MapEnumValue`, `RequiredMappingStrategy`, `AllowNullPropertyAssignment`,
  `StringFormat`, `Use`). Se não tiver certeza de um nome, escreva o plano B num comentário e na lista de incertezas.
- Deixe a lista de incertezas em `orquestracao/04-mapeamento/validacao-<stack>.md` (o orquestrador completa com o que quebrou no CI).
- Nada de `git init`/push: o orquestrador cuida do git.

## Fontes das versões e novidades (consultadas em 14/12/2026)
- Spring Boot 4.2.0 (doc da 4.2 em 4.2.0; 4.2.1 só SNAPSHOT): https://docs.spring.io/spring-boot/4.2/appendix/dependency-versions/
- MapStruct 1.6.3 (última estável; 1.7.0.Beta1/Beta2 em pré-release): https://github.com/mapstruct/mapstruct/releases e https://mapstruct.org/news/2024-11-09-mapstruct-1_6_3_bug-fix-released
- Riok.Mapperly 4.3.1 (22/12/2025; 5.0.0-next.14 de 18/11/2026 em pré-release): https://www.nuget.org/packages/Riok.Mapperly/
- AutoMapper releases (17.0.0 de 12/11/2026, 16.3.0 e 15.1.4 de 05/11): https://github.com/LuckyPennySoftware/AutoMapper/releases
- CVE-2026-32933 / GHSA-rvv3-g6hj-g44x (afeta < 15.1.1, inclusive a 14.0.0): https://github.com/advisories/GHSA-rvv3-g6hj-g44x
- MongoDB.Driver 3.14.1, springdoc 3.2.1, Microsoft.AspNetCore.OpenApi 10.0.15: validadas nos posts 2 e 3 (ver `orquestracao/03-serializacao-json/spec.md`).
