# Post #4 — Mapeamento de objetos (MapStruct x Mapperly, e o AutoMapper)

| | |
|---|---|
| **Java** | [lkd-mapeamento-4-java](https://github.com/LeaoSomogyi/lkd-mapeamento-4-java) — Spring Boot 4.2 / Java 25 / MapStruct 1.6.3 |
| **.NET** | [lkd-mapeamento-4-net](https://github.com/LeaoSomogyi/lkd-mapeamento-4-net) — ASP.NET Core 10 / Riok.Mapperly 4.3.1 |
| **Swagger** | Java: http://localhost:8081/swagger · .NET: http://localhost:8082/swagger (Authorize → `lkd-demo-key`) |
| **Post** | [linkedin.md](linkedin.md) · carrossel: `carrossel.pdf` |
| **Status** | ✅ CI verde no 1º ciclo (build, 70 testes Java / 89 testes .NET, Docker, smoke test e Swagger) · ⏳ validação local e k6 |

## O problema

Até o post #3, os dois lados convertiam entidade ↔ DTO **à mão**: um `ProductMapper.java` e um `ProductMappings.cs`
com `new ProductResponse(p.getId(), p.getName(), ...)`. Funciona, mas é código que ninguém quer escrever, e esquecer
um campo novo não dá erro: dá `null` em produção.

As duas stacks têm a mesma resposta moderna: **gerar o mapper em tempo de compilação**.

- **MapStruct (Java):** um *annotation processor* do `javac`. Você escreve uma interface com `@Mapper`, ele escreve o
  `ProductMapperImpl.java` em `target/generated-sources`, com `@Component` para o Spring injetar.
- **Mapperly (.NET):** um *source generator* do Roslyn. Você escreve um método `partial` com `[Mapper]`, ele escreve o
  corpo em `ProductMapper.g.cs`. Sem reflection, sem dependência em runtime (o pacote nem vai para o `bin`).

Nos dois, o código gerado é **código comum e legível**, e um campo de destino sem origem **quebra o build**.

E o elefante na sala do .NET: o **AutoMapper**. Ele faz o mesmo trabalho em **runtime** (convenção + reflection +
expressões compiladas), virou **comercial na versão 15**, e a 14.0.0 (a última MIT) é afetada pelo
[CVE-2026-32933](https://github.com/advisories/GHSA-rvv3-g6hj-g44x) (DoS por recursão sem limite, CVSS 7,5), corrigido
só nas linhas pagas. O repo .NET explica, na seção "E o AutoMapper?", por que não o usa. (O primo Java dele é o
ModelMapper, também por reflection: mesma conversa.)

## As 5 peças lado a lado

| Peça | Spring Boot 4.2 (MapStruct) | ASP.NET Core 10 (Mapperly) |
|---|---|---|
| 1. Mapeamento rico sem banco (`GET /api/mapping/showcase`) | `@Mapping`, `@ValueMapping`, `dateFormat`, `qualifiedByName` | `[MapProperty]`, `[MapEnumValue]`, `StringFormat`, `Use = nameof(...)` |
| 2. Shapes escolhidos em runtime (`GET /api/products/{id}?shape=detail\|card\|label`) | **pronto**: mappers são `Converter<Product, X>` e o Boot os pluga no `ConversionService` | **à mão**: `IObjectMapper` + `MapperRegistry` (~40 linhas) |
| 3. Projeção no banco (`GET /api/products/cards`) | **à mão**: `Query.fields().include("name").include("price")` + teste que trava DTO e projeção | **pronto**: o Mapperly gera `IQueryable<ProductCard>` e o driver traduz para `$project` |
| 4. Atualização parcial (`PATCH /api/products/{id}`) | `@MappingTarget` + `NullValuePropertyMappingStrategy.IGNORE` | método `void` + `AllowNullPropertyAssignment = false` |
| 5. Erro de mapeamento = erro de compilação | `unmappedTargetPolicy = ReportingPolicy.ERROR` | `RequiredMappingStrategy.Target` + `RMG012` como erro no `.editorconfig` |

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
| lista aninhada com renomeação | método `toView(Variant)` reaproveitado na lista | método `ToView(Variant)` reaproveitado na lista |
| campo calculado (`totalStock`) | `qualifiedByName = "sumStock"` + `@Named` | `Use = nameof(SumStock)` |
| campo da origem que não vai para o DTO (`internalCode`) | nada a fazer | nada a fazer |

A diferença de estilo aparece no achatamento: **o MapStruct quer que você diga, o Mapperly deduz pelo nome**. Os dois
param o build se a dedução (ou a falta dela) deixar um campo de destino sem origem.

## O código gerado

O `PATCH` (peça 4) é o melhor exemplo, porque os dois geradores escreveram **o mesmo código** (copiado dos logs do CI):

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

Nada de reflection, nada de "mágica": é o `if` que você escreveria, só que ninguém esquece um campo.

## O que um lado tem pronto e o outro precisa codar à mão

| Recurso | Tem pronto | No outro lado, à mão | Onde fica observável |
|---|---|---|---|
| **Conversão genérica "objeto → tipo escolhido em runtime"** | **Spring:** o `ConversionService` é do próprio framework. Cada mapper MapStruct estende `Converter<Product, X>`, vira bean (`componentModel = "spring"`) e o Boot o registra sozinho no `mvcConversionService`. O controller faz `conversionService.convert(product, shapeType)` | **.NET:** não existe conversor genérico no ASP.NET Core (o `IMapper.Map<T>(object)` que todo mundo conhece era do AutoMapper). O repo escreve `IObjectMapper` + `MapperRegistry`: um `FrozenDictionary<(Type, Type), Func<object, object>>` preenchido no startup com os métodos gerados | `GET /api/products/{id}?shape=card` e `?shape=label` (mesmo JSON nos dois) |
| **Projeção no banco derivada do mapper** (ler do Mongo só os campos que o DTO usa, com a renomeação do mapper) | **.NET:** o Mapperly gera `IQueryable<ProductCard> ProjectToCard(this IQueryable<Product>)` como árvore de expressão; o LINQ do driver traduz para `$project` com `title ← $name`. A regra `Name → Title` vive **só** no `ToCard` e a projeção a herda | **Spring:** o MapStruct só mapeia objetos em memória. O repo escreve `Query.fields().include("name").include("price")` à mão e um teste que quebra se o `ProductCard` ganhar um campo que a projeção não busca. (O Spring Data tem projeção por DTO, mas casa por **nome** e não sabe que `title` vem de `name`) | `GET /api/products/cards` (mesmo JSON) + testes que mostram a projeção gerada |

A projeção gerada pelo Mapperly, como saiu no CI:

```csharp
return global::System.Linq.Queryable.Select(
    query,
    x => new global::Lkd.Mapeamento.Api.Dtos.ProductCard()
    {
        Id = x.Id!,       // método do usuário INLINADO pelo Mapperly (ver pegadinha 4)
        Title = x.Name,   // a regra do ToCard, reaproveitada
        Price = x.Price,
    }
);
```

Nenhum dos dois lados está "faltando" algo. O Spring tem um modelo de conversão de tipos que atravessa o framework
inteiro (binding, formatação, conversão), e o MapStruct se encaixa nele; o .NET aposta em `IQueryable` e árvores de
expressão desde o LINQ, e o Mapperly gera exatamente isso. Cada repo tem uma seção **"O que o <stack> não tem pronto
(e tudo bem)"**.

## Pegadinhas

### 1. O `ConversionService` converte "sozinho" se você deixar

O conversion service padrão do Spring tem o `ObjectToObjectConverter`: se o DTO tiver `static from(Product)`,
`valueOf(Product)`, `of(Product)` ou um construtor que receba `Product`, ele converte por reflection, **passando por
cima do MapStruct**. Os DTOs do repo não têm factory method por isso, e um teste prova o comportamento com um record
de exemplo.

### 2. `annotationProcessorPaths` é tudo ou nada

Declarado no `maven-compiler-plugin`, ele desliga a descoberta de processors pelo classpath. Esqueceu o
`mapstruct-processor` lá? Compila, e o `ProductMapperImpl` não existe: o erro só aparece ao subir o contexto
("No qualifying bean of type ProductMapper"). E desde o JDK 23 o processor achado só no classpath já não roda por
padrão: declarar o caminho é o certo. (MapStruct 1.6.3 no JDK 25.0.5: nenhum warning de versão no CI.)

### 3. Os diagnósticos do Mapperly são warnings por padrão

Sem o `.editorconfig` (`dotnet_diagnostic.RMG012.severity = error`), um campo de destino sem origem **compila** com
um warning e o valor fica no default. Com record posicional, o erro já é outro (`RMG013`, sem construtor mapeável) e
já sai como erro. E o `Dockerfile` precisa copiar o `.editorconfig`, senão a imagem compila com a regra frouxa.

### 4. `string?` → `string` quebraria a projeção

O `Product.Id` é `string?` e o `ProductCard.Id` é `string`. Por padrão o Mapperly gera `x.Id ?? ""`, inclusive
dentro da projeção, e o LINQ do driver recusa o coalesce (o `_id` é ObjectId; a constante `""`, não). A saída: um
método `ObjectIdOf(string? id) => id!` com `[UserMapping(Default = false)]`, que o Mapperly **inlina** na expressão.

### 5. PATCH ignorando `null` não é JSON Merge Patch

Nos dois lados, ausente ou `null` mantém o valor atual. Na RFC 7396 (`application/merge-patch+json`), `null` apaga o
campo. Para um catálogo em que nenhum campo pode ficar vazio, ignorar `null` é o que se quer; mas o nome certo é
"atualização parcial", não "merge patch". E no .NET, `[RegularExpression]` considera `""` válido: o "não pode ser
em branco se veio" precisou de um atributo próprio (`[NotBlankIfPresent]`).

### 6. `@MappingTarget` precisa de setters

O MapStruct atualiza um objeto existente chamando setters. Com um record como destino, não há o que atualizar (ele
criaria outro). É por isso que o `Product` continua uma classe mutável nos dois lados, como nos posts anteriores.

## Pontos fortes de cada lado

**Spring Boot 4.2 + MapStruct**
- Mapper vira bean do Spring sem configuração extra, e se pluga no `ConversionService` do framework.
- Tudo explícito: cada renomeação e cada achatamento estão escritos numa anotação, fáceis de revisar.
- Maduro e estável (1.6.3 é de 2024 e continua a versão de produção; a 1.7 traz `Optional` e JSpecify, ainda em beta).
- `@BeforeMapping`/`@AfterMapping`/`@DecoratedWith` para ganchos (o Mapperly não tem: você escreve um método que chama o gerado).

**ASP.NET Core 10 + Mapperly**
- Achatamento por convenção: menos atributos para o caso comum.
- Um mapper, dois usos: o mesmo `ToCard` vira projeção `IQueryable` que o banco executa.
- Zero dependência em runtime (o pacote nem vai para o `bin`) e compatível com trimming e Native AOT.
- Diagnósticos do Roslyn configuráveis no `.editorconfig`, como qualquer analyzer.

## Performance

Mesmo script k6 nos dois repos ([`perf/load.js`](https://github.com/LeaoSomogyi/lkd-mapeamento-4-java/blob/main/perf/load.js)):
o setup cria 50 produtos e depois roda 50 VUs por 30s, por iteração: `GET /api/products/{id}` (entidade → DTO),
`GET /api/products/{id}?shape=label` (`ConversionService` x registry à mão), `GET /api/products/cards?limit=50`
(projeção no banco), `GET /api/mapping/showcase` (grafo rico, sem banco) e `PATCH /api/products/{id}` (atualização
parcial + escrita). Cada app tem 2 CPUs e 1 GB.

> O objetivo é medir o **custo do mapeamento por requisição**, não fazer um benchmark definitivo entre as stacks.
> Lição do post #3: medir também com o container **aquecido**, além das rodadas com o app recém-iniciado.

| Stack | req/s | p50 | p95 | p99 | req/s (mín–máx) | p99 (mín–máx) |
|---|---|---|---|---|---|---|
| Spring Boot 4.2 | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ |
| ASP.NET Core 10 | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ |

**Por endpoint (p50 / p95 / p99):**

| Endpoint | Spring Boot 4.2 | ASP.NET Core 10 |
|---|---|---|
| `GET /api/products/{id}` | _a preencher_ | _a preencher_ |
| `GET /api/products/{id}?shape=label` | _a preencher_ | _a preencher_ |
| `GET /api/products/cards` | _a preencher_ | _a preencher_ |
| `GET /api/mapping/showcase` | _a preencher_ | _a preencher_ |
| `PATCH /api/products/{id}` | _a preencher_ | _a preencher_ |

### Frio x quente

| Stack | req/s frio | req/s quente | Variação |
|---|---|---|---|
| Spring Boot 4.2 | _a preencher_ | _a preencher_ | _a preencher_ |
| ASP.NET Core 10 | _a preencher_ | _a preencher_ | _a preencher_ |

_(preenchido após a validação local: mediana das rodadas 2 a 5, data, máquina e versões)_

## Como reproduzir

```bash
# na raiz deste repositório
POST=mapeamento-4 POST_DIR=04-mapeamento docker compose up --build
# Swagger: http://localhost:8081/swagger (Java) e http://localhost:8082/swagger (.NET)
diff <(curl -s http://localhost:8081/api/mapping/showcase | jq -S .) <(curl -s http://localhost:8082/api/mapping/showcase | jq -S .)
ID=$(curl -s -X POST http://localhost:8081/api/products -H 'Content-Type: application/json' -H 'X-Api-Key: lkd-demo-key' \
  -d '{"name":"Teclado","sku":"KB-001","price":199.90,"stock":10}' | jq -r .id)
curl -s "http://localhost:8082/api/products/$ID?shape=label"   # criado no Java, convertido no .NET
curl -s "http://localhost:8082/api/products/cards?limit=5"
POST=mapeamento-4 POST_DIR=04-mapeamento docker compose --profile perf run --rm k6-java
POST=mapeamento-4 POST_DIR=04-mapeamento docker compose --profile perf run --rm k6-net
```

## Fontes

- [MapStruct releases](https://github.com/mapstruct/mapstruct/releases) (1.6.3 estável; 1.7.0.Beta2)
- [Riok.Mapperly no NuGet](https://www.nuget.org/packages/Riok.Mapperly/) (4.3.1 estável; 5.0 em `next`)
- [AutoMapper releases](https://github.com/LuckyPennySoftware/AutoMapper/releases) (17.0.0 de 12/11/2026)
- [GHSA-rvv3-g6hj-g44x / CVE-2026-32933](https://github.com/advisories/GHSA-rvv3-g6hj-g44x)
- [Spring Boot 4.2: versões de dependências](https://docs.spring.io/spring-boot/4.2/appendix/dependency-versions/)
