# Post #4 — Mapeamento de objetos (MapStruct x Mapperly) e o AutoMapper na comparação

| | |
|---|---|
| **Java** | [lkd-mapeamento-4-java](https://github.com/LeaoSomogyi/lkd-mapeamento-4-java) — Spring Boot 4.2 / Java 25 / MapStruct 1.6.3 |
| **.NET** | [lkd-mapeamento-4-net](https://github.com/LeaoSomogyi/lkd-mapeamento-4-net) — ASP.NET Core 10 / Riok.Mapperly 4.3.1 (padrão) e AutoMapper 16.3.0 (`APP_MAPPER=automapper`) |
| **Swagger** | Java: http://localhost:8081/swagger · .NET: http://localhost:8082/swagger (Authorize → `lkd-demo-key`) |
| **Post** | [linkedin.md](linkedin.md) · carrossel: `carrossel.pdf` (**um slide a mais** neste post: "E o AutoMapper?") |
| **Status** | ✅ CI verde (build, 82 testes Java / 162 testes .NET nos dois modos, Docker, smoke test e Swagger) · ⏳ validação local e k6 |

## O problema

Até o post #3, os dois lados convertiam entidade ↔ DTO **à mão**: `new ProductResponse(p.getId(), p.getName(), ...)`.
Funciona, até alguém adicionar um campo e esquecer de mapear. Aí não dá erro: dá `null` em produção.

As duas stacks têm a mesma resposta moderna: **gerar o mapper na compilação**.

- **MapStruct (Java):** um *annotation processor* do `javac`. Você escreve uma interface com `@Mapper` e ele escreve o
  `ProductMapperImpl.java` em `target/generated-sources`, com `@Component` para o Spring injetar.
- **Mapperly (.NET):** um *source generator* do Roslyn. Você escreve um método `partial` com `[Mapper]` e ele escreve o
  corpo em `ProductMapper.g.cs`. Sem reflection, sem dependência em runtime.

Nos dois, o código gerado é **código comum e legível**, e um campo de destino sem origem **quebra o build**.

E o **AutoMapper**, o mapper que a maioria dos times .NET conhece? Ele faz o mesmo trabalho de outro jeito
(convenção + expressões compiladas **no runtime**), e ganhou o slide extra do post: o mesmo objeto complexo mapeado
nos três, e a pergunta que sempre aparece, **"o AutoMapper consome muita RAM?"**, respondida com número.

## As 6 peças lado a lado

| Peça | Spring Boot 4.2 (MapStruct) | ASP.NET Core 10 (Mapperly) |
|---|---|---|
| 1. Mapeamento de objeto complexo (`GET /api/mapping/showcase`) | `@Mapping`, `@ValueMapping`, `dateFormat`, `qualifiedByName` | `[MapProperty]`, `[MapEnumValue]`, `StringFormat`, `Use = nameof(...)` |
| 2. Shapes escolhidos em runtime (`GET /api/products/{id}?shape=detail\|card\|label`) | **pronto**: `ConversionService` do Spring (os mappers são `Converter<Product, X>`) | **à mão**: `IObjectMapper` + `MapperRegistry` (~40 linhas) |
| 3. Projeção no banco (`GET /api/products/cards`) | **à mão**: `Query.fields().include("name").include("price")` + teste que trava DTO e projeção | **pronto**: o Mapperly gera `IQueryable<ProductCard>` e o driver traduz para `$project` |
| 4. Atualização parcial (`PATCH /api/products/{id}`) | `@MappingTarget` + `NullValuePropertyMappingStrategy.IGNORE` | método `void` + `AllowNullPropertyAssignment = false` |
| 5. Campo de destino sem origem | build quebra (`unmappedTargetPolicy = ERROR`) | build quebra (`RMG012` como erro no `.editorconfig`) |
| 6. Consumo de RAM (`/api/diagnostics/memory` e `/mapping-cost`) | RSS, heap, GC e bytes por mapeamento | o mesmo, medido igual, com Mapperly **e** com AutoMapper |

O smoke test (idêntico nos dois repos) exige o **mesmo JSON** do showcase dos dois lados:

```json
{"id":"665f1c2e8a1b2c3d4e5f6a7b","title":"Teclado mecânico","sku":"KB-001","price":199.90,
 "availability":"LOW_STOCK","releaseDate":"2026-12-15","supplierName":"ACME Periféricos Ltda",
 "supplierCountry":"BR","totalStock":7,"variants":[{"color":"preto","stock":5},{"color":"branco","stock":2}]}
```

## Regra por regra

| Regra | MapStruct | Mapperly |
|---|---|---|
| mesmo nome (`id`, `sku`, `price`) | automático | automático |
| renomear `name` → `title` | `@Mapping(target = "title", source = "name")` | `[MapProperty(nameof(CatalogEntry.Name), nameof(CatalogEntryView.Title))]` |
| achatar `supplier.name` → `supplierName` | **explícito**: `@Mapping(target = "supplierName", source = "supplier.name")` | **automático por convenção** (`Supplier` + `Name`) |
| enum → enum com nomes diferentes (`LOW` → `LOW_STOCK`) | `@ValueMapping(source = "LOW", target = "LOW_STOCK")` | `[MapEnumValue(StockStatus.Low, Availability.LowStock)]` |
| data → texto com formato | `dateFormat = "yyyy-MM-dd"` | `StringFormat = "yyyy-MM-dd"` (sem ele, `ToString()` usa a cultura: `15/12/2026` em pt-BR) |
| lista aninhada com renomeação | método `toView(Variant)` reaproveitado na lista | método `ToVariantView(Variant)` reaproveitado na lista |
| campo calculado (`totalStock`) | `qualifiedByName = "sumStock"` + `@Named` | `Use = nameof(SumStock)` |
| campo da origem que não vai para o DTO (`internalCode`) | nada a fazer | nada a fazer |

A diferença de estilo aparece no achatamento: **o MapStruct quer que você diga, o Mapperly deduz pelo nome**. Os
dois param o build se ficar campo de destino sem origem.

## O código gerado

O PATCH (peça 4) é o melhor exemplo: os dois geradores escreveram **o mesmo código** (copiado dos logs do CI).

```java
// MapStruct 1.6.3 — target/generated-sources/annotations/.../ProductMapperImpl.java
public void applyPatch(ProductPatch patch, Product product) {
    if ( patch == null ) {
        return;
    }
    if ( patch.name() != null ) {
        product.setName( patch.name() );
    }
    // ... sku, price, stock iguais; id e createdAt nem aparecem (ignore = true)
}
```

```csharp
// Mapperly 4.3.1 — obj/Release/net10.0/generated/Riok.Mapperly/.../ProductPatchMapper.g.cs
public static partial void ApplyPatch(ProductPatch patch, Product product)
{
    if (patch.Name != null)
    {
        product.Name = patch.Name;
    }
    // ... Sku, Price (patch.Price.Value), Stock iguais; Id e CreatedAt nem aparecem ([MapperIgnoreTarget])
}
```

É o `if` que você escreveria, só que ninguém esquece um campo.

## O que um lado tem pronto e o outro precisa codar à mão

| Recurso | Tem pronto | No outro lado, à mão | Onde fica observável |
|---|---|---|---|
| **Conversão genérica "objeto → tipo escolhido em runtime"** | **Spring:** o `ConversionService` é do próprio framework. Cada mapper MapStruct estende `Converter<Product, X>`, vira bean e o Boot o registra sozinho no `mvcConversionService`. O controller faz `conversionService.convert(product, shapeType)` | **.NET com Mapperly:** não existe conversor genérico no ASP.NET Core. O repo escreve `IObjectMapper` + `MapperRegistry`: um `FrozenDictionary<(Type, Type), Func<object, object>>` preenchido no startup com os métodos gerados. (Quem usa AutoMapper tem o equivalente pronto: `IMapper.Map(obj, tipoOrigem, tipoDestino)`) | `GET /api/products/{id}?shape=card` e `?shape=label` (mesmo JSON nos dois) |
| **Projeção no banco derivada do mapper** (ler do Mongo só os campos que o DTO usa, com a renomeação do mapper) | **.NET:** o Mapperly gera `ProjectToCard(this IQueryable<Product>)` como árvore de expressão, reaproveitando a regra `Name → Title` do `ToCard`; o driver traduz para `$project` (o AutoMapper faz o mesmo com `ProjectTo<T>`) | **Spring:** o MapStruct só mapeia objetos em memória. O repo escreve `Query.fields().include("name").include("price")` à mão e um teste que quebra se o `ProductCard` ganhar um campo que a projeção não busca | `GET /api/products/cards` (mesmo JSON) + testes que mostram a projeção |

A projeção gerada pelo Mapperly, como saiu no CI:

```csharp
return global::System.Linq.Queryable.Select(
    query,
    x => new global::Lkd.Mapeamento.Api.Dtos.ProductCard()
    {
        Id = x.Id!,       // método do usuário INLINADO pelo Mapperly
        Title = x.Name,   // a regra do ToCard, reaproveitada
        Price = x.Price,
    }
);
```

Nenhum dos dois lados está "faltando" algo. O Spring tem um modelo de conversão de tipos que atravessa o framework,
e o MapStruct se encaixa nele; o .NET aposta em `IQueryable` e árvores de expressão desde o LINQ, e o Mapperly gera
exatamente isso.

## E o AutoMapper? (o slide extra)

O AutoMapper continua no repo .NET como alternativa (`APP_MAPPER=automapper`), com a mesma API e os mesmos testes. O
showcase, escrito nos três:

```java
// MapStruct — mapping/CatalogEntryMapper.java (gerado na compilação)
@Mapping(target = "title", source = "name")
@Mapping(target = "supplierName", source = "supplier.name")
@Mapping(target = "supplierCountry", source = "supplier.country")
@Mapping(target = "availability", source = "status")
@Mapping(target = "releaseDate", dateFormat = "yyyy-MM-dd")
@Mapping(target = "totalStock", source = "variants", qualifiedByName = "sumStock")
CatalogEntryView toView(CatalogEntry entry);
```

```csharp
// Mapperly — Mapping/Mapperly/CatalogEntryMapper.cs (gerado na compilação; supplierName/Country por convenção)
[MapProperty(nameof(CatalogEntry.Name), nameof(CatalogEntryView.Title))]
[MapProperty(nameof(CatalogEntry.Status), nameof(CatalogEntryView.Availability))]
[MapProperty(nameof(CatalogEntry.ReleaseDate), nameof(CatalogEntryView.ReleaseDate), StringFormat = "yyyy-MM-dd")]
[MapProperty(nameof(CatalogEntry.Variants), nameof(CatalogEntryView.TotalStock), Use = nameof(SumStock))]
public static partial CatalogEntryView ToView(CatalogEntry entry);
```

```csharp
// AutoMapper — Mapping/AutoMapper/CatalogProfile.cs (montado no runtime; supplierName/Country por convenção)
CreateMap<CatalogEntry, CatalogEntryView>()
    .ForCtorParam(nameof(CatalogEntryView.Title), o => o.MapFrom(s => s.Name))
    .ForCtorParam(nameof(CatalogEntryView.Availability), o => o.MapFrom(s => s.Status))
    .ForCtorParam(nameof(CatalogEntryView.ReleaseDate),
        o => o.MapFrom(s => s.ReleaseDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)))
    .ForCtorParam(nameof(CatalogEntryView.TotalStock), o => o.MapFrom(s => s.Variants.Sum(v => v.Stock)));
```

| | MapStruct | Mapperly | AutoMapper |
|---|---|---|---|
| Quando o mapper nasce | compilação (`javac`) | compilação (Roslyn) | startup/1ª chamada (expressões compiladas em memória) |
| Campo de destino sem origem | build quebra | build quebra | só se você chamar `AssertConfigurationIsValid()` (o repo chama num teste e no startup do modo `automapper`) |
| Achatamento `supplier.name` | explícito | convenção | convenção |
| Enum com nomes diferentes | `@ValueMapping` | `[MapEnumValue]` | `ConvertUsing(...)` (sem ele, casa por nome e depois pelo **valor numérico**) |
| Onde dá para ler o código | `target/generated-sources` | `obj/.../generated` | não há arquivo (dá para inspecionar o plano em runtime) |
| Dependência em runtime | `mapstruct` (anotações) | nenhuma (o pacote nem vai para o `bin`) | a biblioteca inteira |
| Licença | Apache 2.0 | Apache 2.0 | comercial desde a 15 (Community gratuita) |

**Licença e segurança:** desde a **versão 15** (02/07/2025) o AutoMapper tem licença dupla, RPL 1.5 ou comercial,
com uma edição **Community gratuita** (receita anual abaixo de US$ 5 milhões, uso educacional, ambientes não
produtivos), que pede o registro de uma chave. Sem chave nada muda no comportamento, só aparece um warning no log
(texto real, do container no CI): `You do not have a valid license key for the Lucky Penny software AutoMapper. This
is allowed for development and testing scenarios. If you are running in production you are required to have a
licensed version.` A **14.0.0** (a última MIT) é afetada pelo [CVE-2026-32933](https://github.com/advisories/GHSA-rvv3-g6hj-g44x)
(DoS por recursão sem limite, CVSS 7,5), corrigido só nas linhas novas; o repo usa a 16.3.0.

**Duas pegadinhas do AutoMapper que o repo documenta:**
- No PATCH, `ForAllMembers(o => o.Condition((src, dest, srcMember) => srcMember != null))` funciona, mas a mesma
  condição **por membro** (`ForMember(d => d.Price, ...)`) recebe o valor já convertido para `decimal` (`0`) e zera o preço.
- `ForCtorParam` compara o nome **exato** do parâmetro do construtor (`Title`, não `title`).

## Peça 6: e a RAM?

Dois endpoints, com a **mesma fonte** nos dois repos:

- `GET /api/diagnostics/memory`: RSS e pico de RSS (`/proc/self/status`), heap usado e reservado, total alocado,
  número de coletas e uptime.
- `GET /api/diagnostics/mapping-cost?iterations=N`: mapeia o showcase N vezes na thread da requisição e devolve
  **bytes alocados e nanossegundos por mapeamento**.

O k6 grava a memória ociosa, a memória depois da carga e o `mapping-cost` com 100 mil iterações. No .NET, o mesmo app
roda duas vezes: com Mapperly (padrão) e com `APP_MAPPER=automapper`. Essa é a comparação **justa** do custo do
AutoMapper: mesmo runtime, mesmo GC, só o mapper muda. No modo Mapperly, a configuração do AutoMapper nem é montada.

**O que o CI já mostrou** (smoke com só 1.000 iterações e o JIT frio, em runs separados: só ordem de grandeza; os
números do post vêm do k6):

| | MapStruct | Mapperly | AutoMapper |
|---|---|---|---|
| RSS do processo depois do smoke | 219 MiB | 108 MiB | 111 MiB |
| bytes por mapeamento do showcase | 576 | 312 | 424 |
| tempo por mapeamento do showcase | ~2,7 µs | ~0,8 µs | ~2,2 µs |

**A descoberta que veio de graça: o Java está rodando com SerialGC.** Os apps logam no startup o que o runtime
decidiu dentro do container (`cpus: "2"`, `mem_limit: 1g`):

```text
Java: Memory: max heap = 778502144 bytes (742 MiB), GC = [Copy, MarkSweepCompact], availableProcessors = 2
.NET: Memória: heap máximo disponível 768 MiB (TotalAvailableMemoryBytes), Server GC True, ..., mapper mapperly
```

Os dois limitam o heap a ~75% do container. Mas `Copy` + `MarkSweepCompact` é o **SerialGC**: a JVM só se considera
"máquina servidor" (e escolhe o G1) com 2 CPUs **e** pelo menos 1792 MB. Com 1 GB, cai no coletor de uma thread só.
O .NET mantém o Server GC com as mesmas 2 CPUs. Isso vale para **todos os posts da série desde o #1** (mesmo
Dockerfile). Então rodei o mesmo app também com o G1, sem mexer no Dockerfile: `JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75.0
-XX:+UseG1GC"` no serviço `app` (override temporário do compose; o log passa a mostrar `G1 Young Generation, G1 Concurrent
GC, G1 Old Generation`). O heap máximo é o mesmo: o G1 reporta 768 MiB e o SerialGC 742 MiB, porque o Serial não soma um
dos survivor spaces; os dois são 75% de 1 GB. Mediana das rodadas 2 a 5 (cinco rodadas por coletor, alternando a ordem):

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

**Leitura:** o G1 **não reduziu a cauda de forma relevante**: o p99 caiu ~3 ms (de 101,9 para 98,8 ms, as faixas das
rodadas não se cruzam, mas é pouco) e o p95 ficou igual (~82 ms). Ele deu ~11% mais req/s, coletou 2,4x menos vezes
(190 contra 462) e **custou RAM**: +89 MiB de RSS depois da carga (514 contra 425 MiB) e quase o dobro de heap reservado (146 contra 75 MiB). Como o
mesmo p95 de ~80 ms aparece até no `showcase` (que nem toca no banco) e o .NET fica em ~7 ms, a cauda do Java nesta
carga é fila de CPU (50 VUs em 2 CPUs), não pausa de GC; o SerialGC explica pouco da distância para o .NET. Na rodada
quente (uma execução por coletor) o G1 foi muito melhor (14.634 contra 8.674 req/s, p95 5,9 contra 53,6 ms), mas é um
só ponto: indício para medir de novo, não conclusão. Para reproduzir a rodada G1, veja o README do repo -java.

**Como ler:** entre stacks, a RAM é dominada pelo runtime (JVM x CLR, heap, JIT, GC), não pelo mapper. O custo do
AutoMapper de verdade é **AutoMapper x Mapperly no mesmo app**.

## Pegadinhas

1. **O `ConversionService` converte "sozinho" se você deixar.** O `ObjectToObjectConverter` do Spring usa
   `static from(Product)`, `valueOf`, `of` ou um construtor que receba `Product`, passando por cima do MapStruct.
2. **`annotationProcessorPaths` é tudo ou nada.** Esqueceu o `mapstruct-processor` lá? Compila, e o
   `ProductMapperImpl` não existe: o erro só aparece ao subir o contexto.
3. **Os diagnósticos do Mapperly são warnings por padrão.** Sem `dotnet_diagnostic.RMG012.severity = error` no
   `.editorconfig`, campo sem origem compila e fica no valor padrão. E o `Dockerfile` precisa copiar o `.editorconfig`.
4. **`string?` → `string` quebraria a projeção.** O Mapperly gera `x.Id ?? ""` e o LINQ do driver recusa o coalesce
   (`_id` é ObjectId). A saída: um método `ObjectIdOf(string? id) => id!` que o Mapperly **inlina** na expressão.
5. **`@MappingTarget` precisa de setters.** Com record como destino, não há o que atualizar. Por isso o `Product`
   continua classe mutável nos dois lados.
6. **PATCH ignorando `null` não é JSON Merge Patch.** Na RFC 7396, `null` apaga o campo. O nome certo aqui é
   "atualização parcial".

## Pontos fortes de cada lado

**Spring Boot 4.2 + MapStruct**
- Mapper vira bean do Spring sem configuração extra e se pluga no `ConversionService` do framework.
- Tudo explícito: cada renomeação e cada achatamento estão numa anotação, fáceis de revisar.
- Maduro e estável (1.6.3 é a versão de produção; a 1.7 traz `Optional` e JSpecify, ainda em beta).
- `@BeforeMapping`/`@AfterMapping`/`@DecoratedWith` para ganchos (o Mapperly não tem: você escreve um método que chama o gerado).

**ASP.NET Core 10 + Mapperly**
- Achatamento por convenção: menos atributos para o caso comum.
- Um mapper, dois usos: o mesmo `ToCard` vira projeção `IQueryable` que o banco executa.
- Zero dependência em runtime e compatível com trimming e Native AOT.
- Diagnósticos do Roslyn configuráveis no `.editorconfig`, como qualquer analyzer.

## Performance e memória

Mesmo script k6 nos dois repos ([`perf/load.js`](https://github.com/LeaoSomogyi/lkd-mapeamento-4-java/blob/main/perf/load.js)):
o setup grava a memória ociosa e cria 50 produtos, depois roda 50 VUs por 30s, por iteração: `GET /api/products/{id}`,
`GET /api/products/{id}?shape=label`, `GET /api/products/cards?limit=50`, `GET /api/mapping/showcase` e
`PATCH /api/products/{id}`. O teardown grava a memória depois da carga e o `mapping-cost` com 100 mil iterações. Cada
app tem 2 CPUs e 1 GB.

> O objetivo é medir o **custo do mapeamento e a memória**, não fazer um benchmark definitivo entre as stacks.
> Lição do post #3: medir também com o container **aquecido**, além das rodadas com o app recém-iniciado.

| Stack | req/s | p50 | p95 | p99 | req/s (mín–máx) | p99 (mín–máx) |
|---|---|---|---|---|---|---|
| Spring Boot 4.2 + MapStruct (SerialGC) | 2.949 | 3,7 ms | 83,2 ms | 101,9 ms | 2.783–3.017 | 99,8–103,3 ms |
| Spring Boot 4.2 + MapStruct (G1) | 3.282 | 3,2 ms | 82,0 ms | 98,8 ms | 3.062–3.464 | 96,9–99,5 ms |
| ASP.NET Core 10 + Mapperly | 13.681 | 2,5 ms | 7,6 ms | 38,2 ms | 13.250–13.861 | 34,5–39,2 ms |
| ASP.NET Core 10 + AutoMapper | 13.408 | 2,5 ms | 7,4 ms | 40,4 ms | 13.058–13.609 | 39,9–45,1 ms |

**Memória (mediana das rodadas 2 a 5):**

| Stack | RSS ocioso | RSS depois da carga | pico de RSS | heap usado depois | bytes por mapeamento (showcase) | ns por mapeamento |
|---|---|---|---|---|---|---|
| Spring Boot 4.2 + MapStruct (SerialGC) | 258 MiB | 425 MiB | 425 MiB | 57 MiB | 552 B | 332 ns |
| Spring Boot 4.2 + MapStruct (G1) | 279 MiB | 514 MiB | 515 MiB | 67 MiB | 552 B | 319 ns |
| ASP.NET Core 10 + Mapperly | 86 MiB | 173 MiB | 180 MiB | 22 MiB | 312 B | 90 ns |
| ASP.NET Core 10 + AutoMapper | 89 MiB | 186 MiB | 188 MiB | 25 MiB | 424 B | 332 ns |

Entre stacks, a RAM é do runtime (JVM x CLR), não do mapper. O custo do AutoMapper de verdade está nas duas últimas
linhas: **AutoMapper x Mapperly no mesmo app**, mesmo runtime e mesmo GC. O AutoMapper aloca **424 B** por mapeamento do
showcase contra **312 B** do Mapperly (+36%) e leva **332 ns** contra **90 ns** (~3,7x); no app inteiro, isso virou
+3 MiB de RSS ocioso, +13 MiB depois da carga e ~2% menos req/s, uma diferença pequena perto do que o runtime
(JVM x CLR) pesa. O MapStruct fica nos 552 B e 332 ns por mapeamento do showcase.

**Por endpoint (mediana das rodadas 2 a 5; p50 / p95 / p99):**

| Endpoint | Spring Boot 4.2 (SerialGC) | Spring Boot 4.2 (G1) | ASP.NET Core 10 (Mapperly) | ASP.NET Core 10 (AutoMapper) |
|---|---|---|---|---|
| `GET /api/products/{id}` | 3,5 / 79,9 / 96,0 ms | 3,0 / 79,4 / 93,9 ms | 2,4 / 7,5 / 35,9 ms | 2,4 / 7,3 / 39,9 ms |
| `GET /api/products/{id}?shape=label` | 3,3 / 79,6 / 93,7 ms | 2,8 / 78,8 / 91,7 ms | 2,4 / 7,6 / 36,1 ms | 2,4 / 7,3 / 38,8 ms |
| `GET /api/products/cards` | 4,2 / 87,4 / 116,2 ms | 3,5 / 83,9 / 104,3 ms | 3,1 / 8,8 / 41,3 ms | 3,1 / 8,7 / 44,9 ms |
| `GET /api/mapping/showcase` | 2,0 / 74,7 / 87,7 ms | 1,7 / 74,8 / 87,2 ms | 1,7 / 5,3 / 16,8 ms | 1,7 / 5,1 / 27,6 ms |
| `PATCH /api/products/{id}` | 6,8 / 91,0 / 113,0 ms | 5,8 / 89,2 / 105,6 ms | 2,7 / 8,1 / 42,8 ms | 2,7 / 8,1 / 46,1 ms |

### Frio x quente

"Frio" é a mediana das rodadas 2 a 5 (cada uma com o app recém-iniciado e o banco zerado). "Quente" é a **segunda**
execução do k6 no mesmo container, sem `down -v` entre elas (uma medição só por configuração).

| Stack | req/s frio | req/s quente | Variação |
|---|---|---|---|
| Spring Boot 4.2 + MapStruct (SerialGC) | 2.949 | 8.674 | +194% |
| Spring Boot 4.2 + MapStruct (G1) | 3.282 | 14.634 | +346% |
| ASP.NET Core 10 + Mapperly | 13.681 | 17.532 | +28% |
| ASP.NET Core 10 + AutoMapper | 13.408 | 14.960 | +12% |

Na rodada quente, o p95 do Java foi de 83,2 ms para 53,6 ms (SerialGC) e de 82,0 ms para 5,9 ms (G1); o do .NET, de
7,6 ms para 4,7 ms (Mapperly) e de 7,4 ms para 5,5 ms (AutoMapper). O JIT do Java ainda estava aquecendo durante os 30 s
da rodada fria: **comparar fria com fria e quente com quente** (lição do post #3). E, com uma medição quente por
configuração, a diferença quente entre SerialGC e G1 é um indício, não uma conclusão.

_Medido em 14/12/2026, num Apple M5 (macOS 27.2.1), com os apps em containers do Docker 29.9.3 (VM de 10 CPUs e
7,7 GiB; cada app limitado a 2 CPUs e 1 GB), k6 v2.4.0, Java 25 + Spring Boot 4.2.0 + MapStruct 1.6.3, .NET 10.0.16 +
Riok.Mapperly 4.3.1 + AutoMapper 16.3.0, MongoDB 8. Mediana das rodadas 2 a 5 (a rodada 1 de cada configuração é
warmup), cinco rodadas por configuração com a ordem alternada, `docker compose down -v` entre as rodadas. Todos os
summaries do k6 estão em [`perf/results`](perf/results)._

## Como reproduzir

```bash
# na raiz deste repositório
POST=mapeamento-4 POST_DIR=04-mapeamento docker compose up --build
# Swagger: http://localhost:8081/swagger (Java) e http://localhost:8082/swagger (.NET)
diff <(curl -s http://localhost:8081/api/mapping/showcase | jq -S .) <(curl -s http://localhost:8082/api/mapping/showcase | jq -S .)
curl -s http://localhost:8081/api/diagnostics/memory | jq
curl -s http://localhost:8082/api/diagnostics/memory | jq
POST=mapeamento-4 POST_DIR=04-mapeamento docker compose --profile perf run --rm k6-java
POST=mapeamento-4 POST_DIR=04-mapeamento docker compose --profile perf run --rm k6-net
```

A rodada do .NET com o AutoMapper usa o `docker-compose.yml` do próprio repo -net:
`APP_MAPPER=automapper docker compose up --build -d --wait mongo app` e
`APP_MAPPER=automapper STACK=aspnetcore-10-automapper docker compose --profile perf run --rm k6` (detalhes no README dele).

## Fontes

- [MapStruct releases](https://github.com/mapstruct/mapstruct/releases) (1.6.3 estável)
- [Riok.Mapperly no NuGet](https://www.nuget.org/packages/Riok.Mapperly/) (4.3.1 estável)
- [AutoMapper releases](https://github.com/LuckyPennySoftware/AutoMapper/releases) e [AutoMapper no NuGet](https://www.nuget.org/packages/AutoMapper)
- [AutoMapper: configuração da licença](https://docs.automapper.io/en/stable/License-configuration.html)
- [AutoMapper and MediatR Commercial Editions Launch Today](https://www.jimmybogard.com/automapper-and-mediatr-commercial-editions-launch-today/) (02/07/2025)
- [GHSA-rvv3-g6hj-g44x / CVE-2026-32933](https://github.com/advisories/GHSA-rvv3-g6hj-g44x)
