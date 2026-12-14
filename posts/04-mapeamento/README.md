# Post #4 — Mapeamento de objetos (MapStruct x AutoMapper) e o consumo de RAM

| | |
|---|---|
| **Java** | [lkd-mapeamento-4-java](https://github.com/LeaoSomogyi/lkd-mapeamento-4-java) — Spring Boot 4.2 / Java 25 / MapStruct 1.6.3 |
| **.NET** | [lkd-mapeamento-4-net](https://github.com/LeaoSomogyi/lkd-mapeamento-4-net) — ASP.NET Core 10 / AutoMapper 16.3.0 (Mapperly 4.3.1 como baseline opcional) |
| **Swagger** | Java: http://localhost:8081/swagger · .NET: http://localhost:8082/swagger (Authorize → `lkd-demo-key`) |
| **Post** | [linkedin.md](linkedin.md) · carrossel: `carrossel.pdf` |
| **Status** | ✅ CI verde no 1º ciclo (build, 82 testes Java / 162 testes .NET, Docker, smoke test e Swagger) · ⏳ validação local e k6 |

## O problema

Até o post #3, os dois lados convertiam entidade ↔ DTO **à mão**: `new ProductResponse(p.getId(), p.getName(), ...)`.
Funciona, mas esquecer um campo novo não dá erro: dá `null` em produção. Cada ecossistema tem a sua resposta
"de mercado", e elas pensam de jeitos opostos:

- **MapStruct (Java):** um *annotation processor* do `javac`. Você escreve uma interface com `@Mapper` e ele escreve o
  `ProductMapperImpl.java` **na compilação**, com `@Component` para o Spring injetar. Mapeamento errado = build quebrado.
- **AutoMapper (.NET):** **convenção + configuração** (`Profile`) que vira planos de execução (árvores de expressão
  compiladas) **no runtime**. Você descreve só o que foge da convenção; o resto ele deduz pelo nome.

E a pergunta que sempre aparece quando o assunto é AutoMapper, **"isso não consome muita RAM?"**, virou uma peça do
post: os dois repos expõem a memória do processo e o custo de cada mapeamento, medidos da mesma forma.

## As 6 peças lado a lado

| Peça | Spring Boot 4.2 (MapStruct) | ASP.NET Core 10 (AutoMapper) |
|---|---|---|
| 1. Mapeamento rico sem banco (`GET /api/mapping/showcase`) | `@Mapping`, `@ValueMapping`, `dateFormat`, `qualifiedByName` | `Profile` com `ForCtorParam`/`MapFrom`, `ConvertUsing` |
| 2. Shapes escolhidos em runtime (`GET /api/products/{id}?shape=detail\|card\|label`) | **pronto**: `ConversionService` do Spring (os mappers são `Converter<Product, X>`) | **pronto**: `IMapper.Map(obj, tipoOrigem, tipoDestino)` |
| 3. Projeção no banco (`GET /api/products/cards`) | **à mão**: `Query.fields().include("name").include("price")` + teste que trava DTO e projeção | **pronto**: `ProjectTo<ProductCard>(config)` vira `$project` no Mongo |
| 4. Atualização parcial (`PATCH /api/products/{id}`) | `@MappingTarget` + `NullValuePropertyMappingStrategy.IGNORE` | `mapper.Map(patch, product)` + `ForAllMembers(Condition(... != null))` |
| 5. Campo de destino sem origem | **pronto**: o build quebra (`unmappedTargetPolicy = ERROR`) | **à mão**: `AssertConfigurationIsValid()` num teste e no startup |
| 6. Consumo de RAM (`/api/diagnostics/memory` e `/mapping-cost`) | RSS, heap, GC e bytes alocados por mapeamento | a mesma coisa, medida igual |

O smoke test (idêntico nos dois repos) exige o **mesmo JSON** do showcase dos dois lados:

```json
{"id":"665f1c2e8a1b2c3d4e5f6a7b","title":"Teclado mecânico","sku":"KB-001","price":199.90,
 "availability":"LOW_STOCK","releaseDate":"2026-12-15","supplierName":"ACME Periféricos Ltda",
 "supplierCountry":"BR","totalStock":7,"variants":[{"color":"preto","stock":5},{"color":"branco","stock":2}]}
```

## Regra por regra

| Regra | MapStruct | AutoMapper |
|---|---|---|
| mesmo nome (`id`, `sku`, `price`) | automático | automático |
| renomear `name` → `title` | `@Mapping(target = "title", source = "name")` | `.ForCtorParam(nameof(CatalogEntryView.Title), o => o.MapFrom(s => s.Name))` |
| achatar `supplier.name` → `supplierName` | **explícito**: `@Mapping(target = "supplierName", source = "supplier.name")` | **automático por convenção** (`Supplier` + `Name`), inclusive em parâmetro de construtor |
| enum → enum com nomes diferentes (`LOW` → `LOW_STOCK`) | `@ValueMapping(source = "LOW", target = "LOW_STOCK")` | `CreateMap<StockStatus, Availability>().ConvertUsing(s => ToAvailability(s))` |
| data → texto com formato | `dateFormat = "yyyy-MM-dd"` | `MapFrom(s => s.ReleaseDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture))` |
| lista aninhada com renomeação | método `toView(Variant)` reaproveitado na lista | `CreateMap<Variant, VariantView>()` reaproveitado na lista |
| campo calculado (`totalStock`) | `qualifiedByName = "sumStock"` + `@Named` | `MapFrom(s => s.Variants.Sum(v => v.Stock))` |
| campo da origem que não vai para o DTO (`internalCode`) | nada a fazer | nada a fazer |

Repare no estilo: **o MapStruct quer que você diga, o AutoMapper deduz pelo nome**. A conta chega na hora do erro:
no MapStruct ela vem no `mvn compile`; no AutoMapper, só se alguém chamar a validação (peça 5).

## O que um lado tem pronto e o outro precisa codar à mão

| Recurso | Tem pronto | No outro lado, à mão | Onde fica observável |
|---|---|---|---|
| **Erro de mapeamento detectado antes de rodar** (campo de destino sem origem) | **Spring/MapStruct:** `unmappedTargetPolicy = ReportingPolicy.ERROR` quebra o **build**. Não existe "mapper inválido rodando" | **.NET/AutoMapper:** a configuração só é validada se **você** chamar `AssertConfigurationIsValid()`. O repo chama em dois lugares escritos à mão: no startup (`App:ValidateMappings`) e num teste. Sem isso, o campo novo fica com o valor padrão e ninguém percebe | READMEs: "Quebre o build de propósito" (Java) e "Quebre a configuração de propósito" (.NET) + testes |
| **Projeção no banco derivada do mapper** (ler do Mongo só os campos que o DTO usa, com a renomeação do mapper) | **.NET/AutoMapper:** `ProjectTo<ProductCard>(mapper.ConfigurationProvider)` transforma a mesma regra (`Title ← Name`) num `Select` que o driver traduz para `$project` | **Spring:** o MapStruct só mapeia objetos em memória. O repo escreve `Query.fields().include("name").include("price")` à mão e um teste que quebra se o `ProductCard` ganhar um campo que a projeção não busca | `GET /api/products/cards` (mesmo JSON) + testes que mostram a projeção |

E a peça 2 (shapes) mostra o outro lado da moeda: **os dois têm pronto**. O `IMapper` do AutoMapper é, na prática,
o `ConversionService` do .NET: `mapper.Map(product, typeof(Product), shapeType)` ↔ `conversionService.convert(product, shapeType)`.

Nenhum dos dois lados está "faltando" algo. O MapStruct troca flexibilidade em runtime por garantia na compilação;
o AutoMapper troca garantia na compilação por convenção e por integração com `IQueryable`. Cada repo tem uma seção
**"O que o <stack> não tem pronto (e tudo bem)"**.

## Peça 6: e a RAM?

Dois endpoints, com a **mesma fonte** nos dois lados:

- `GET /api/diagnostics/memory`: RSS e pico de RSS (`/proc/self/status`, igual nos dois), heap usado e reservado,
  total alocado desde o startup, número de coletas e uptime.
- `GET /api/diagnostics/mapping-cost?iterations=N`: mapeia o showcase (o grafo mais rico do post) N vezes na thread da
  requisição e devolve **bytes alocados e nanossegundos por mapeamento**.

O k6 grava a memória ociosa (antes da carga), a memória depois da carga e o `mapping-cost` com 100 mil iterações
como métricas no summary JSON. No .NET, o mesmo app roda também com `App__Mapper=mapperly` (um gerador em
compile-time, como o MapStruct), que é a comparação **justa** do custo do AutoMapper: mesmo runtime, mesmo GC, só o
mapper muda.

**O que o CI já mostrou** (uma medição no smoke, com só 1.000 iterações e o JIT ainda frio: só ordem de grandeza;
os números do post vêm do k6):

| | Spring Boot 4.2 + MapStruct | ASP.NET Core 10 + AutoMapper |
|---|---|---|
| RSS logo depois do smoke | 219 MiB | 111 MiB |
| heap usado | 44 MiB | 5 MiB |
| mapeamento do showcase | 576 B e ~2,7 µs por operação | 424 B e ~2,2 µs por operação |

**A descoberta que veio de graça: o Java está rodando com SerialGC.** Os dois apps logam no startup o que o runtime
decidiu dentro do container (`cpus: "2"`, `mem_limit: 1g`):

```text
Java: Memory: max heap = 778502144 bytes (742 MiB), GC = [Copy, MarkSweepCompact], availableProcessors = 2
.NET: Memória: heap máximo disponível 768 MiB (TotalAvailableMemoryBytes), Server GC True, ...
```

Os dois limitam o heap a ~75% do container. Mas `Copy` + `MarkSweepCompact` é o **SerialGC**: a JVM só se considera
"máquina servidor" (e escolhe o G1) com 2 CPUs **e** pelo menos 1792 MB. Com 1 GB, cai no coletor de uma thread só.
O .NET mantém o Server GC com as mesmas 2 CPUs. Isso vale para **todos os posts da série desde o #1** (mesmo
Dockerfile) e pode explicar parte da cauda de latência do Java que apareceu nos posts 2 e 3. Fica a sugestão de
uma rodada extra com `-XX:+UseG1GC`.

**Como ler:** entre stacks, a RAM é dominada pelo runtime (JVM x CLR, heap, JIT, GC), não pelo mapper. O "custo do
AutoMapper" de verdade é **AutoMapper x Mapperly no mesmo app**. E as duas pegadinhas de RAM clássicas do AutoMapper
estão no README do repo .NET: criar `MapperConfiguration` por requisição (recompila os planos a cada vez) e usar
`Map<List<T>>` sobre o resultado de um `Find` em vez do `ProjectTo` (traz o documento inteiro do banco para mapear 3 campos).

## Licença e segurança do AutoMapper

- Desde a **versão 15** (julho de 2025) o AutoMapper tem licença dupla: RPL 1.5 ou a licença comercial da Lucky Penny
  Software, com uma edição **Community gratuita** (receita anual abaixo de US$ 5 milhões, uso educacional e ambientes
  não produtivos), que pede o registro de uma chave para auditoria.
- **Sem chave, nada muda no comportamento**: só um warning no log, que aparece no app deste repo:
  `You do not have a valid license key for the Lucky Penny software AutoMapper. This is allowed for development and testing scenarios. ...`
  A chave entra pela variável `AUTOMAPPER_LICENSE_KEY` (nunca commitada).
- A **14.0.0** (a última MIT) é afetada pelo [CVE-2026-32933](https://github.com/advisories/GHSA-rvv3-g6hj-g44x) (DoS por
  recursão sem limite, CVSS 7,5), corrigido só nas linhas novas. O repo usa a **16.3.0**, com essa e mais duas correções de DoS.

## Pegadinhas

### 1. A `Condition` do AutoMapper e o `decimal?`

No PATCH, `ForAllMembers(o => o.Condition((src, dest, srcMember) => srcMember != null))` funciona: o `srcMember` chega
como `object` e ainda é o `decimal?` da origem (`null` quando o campo não veio). A armadilha clássica é a mesma
condição **por membro** (`ForMember(d => d.Price, o => o.Condition(...))`): ali o valor já chega convertido para
`decimal` (`0`), a condição passa e o PATCH zera o preço. Os testes cobrem os dois casos.

### 2. `ForCtorParam` compara o nome exato do parâmetro

Num record posicional, o parâmetro do construtor se chama `Title`, não `title`. Com a minúscula, a configuração falha
na montagem. O repo usa `nameof(CatalogEntryView.Title)`.

### 3. O `ConversionService` converte "sozinho" se você deixar

O conversion service padrão do Spring tem o `ObjectToObjectConverter`: se o DTO tiver `static from(Product)`,
`valueOf(Product)`, `of(Product)` ou um construtor que receba `Product`, ele converte por reflection, **passando por
cima do MapStruct**. Os DTOs do repo não têm factory method por isso, e um teste prova o comportamento.

### 4. `annotationProcessorPaths` é tudo ou nada

Declarado no `maven-compiler-plugin`, ele desliga a descoberta de processors pelo classpath. Esqueceu o
`mapstruct-processor` lá? Compila, e o `ProductMapperImpl` não existe: o erro só aparece ao subir o contexto.

### 5. `@MappingTarget` precisa de setters

O MapStruct atualiza um objeto existente chamando setters. Com record como destino, não há o que atualizar. Por isso o
`Product` continua classe mutável nos dois lados.

### 6. PATCH ignorando `null` não é JSON Merge Patch

Ausente ou `null` mantém o valor atual. Na RFC 7396, `null` apaga o campo. O nome certo aqui é "atualização parcial".

## Pontos fortes de cada lado

**Spring Boot 4.2 + MapStruct**
- Erro de mapeamento é erro de compilação: não existe mapper inválido em produção.
- Código gerado legível em `target/generated-sources`, debugável como qualquer classe.
- Mapper vira bean do Spring sem configuração e se pluga no `ConversionService` do framework.
- Tudo explícito: cada renomeação e cada achatamento estão numa anotação, fáceis de revisar.

**ASP.NET Core 10 + AutoMapper**
- Convenção forte: achatamento e nomes iguais sem uma linha de configuração.
- `ProjectTo<T>`: a mesma regra do mapper vira consulta no banco.
- `IMapper.Map(obj, origem, destino)`: conversão genérica em runtime, sem registry à mão.
- Ecossistema conhecido: é o mapper que a maioria dos times .NET já leu, e a validação com `AssertConfigurationIsValid()` é um teste de uma linha.

## Performance e memória

Mesmo script k6 nos dois repos ([`perf/load.js`](https://github.com/LeaoSomogyi/lkd-mapeamento-4-java/blob/main/perf/load.js)):
o setup grava a memória ociosa e cria 50 produtos, depois roda 50 VUs por 30s, por iteração: `GET /api/products/{id}`
(entidade → DTO), `GET /api/products/{id}?shape=label` (conversão escolhida em runtime), `GET /api/products/cards?limit=50`
(projeção no banco), `GET /api/mapping/showcase` (grafo rico, sem banco) e `PATCH /api/products/{id}`. O teardown grava
a memória depois da carga e o `mapping-cost` com 100 mil iterações. Cada app tem 2 CPUs e 1 GB.

> O objetivo é medir o **custo do mapeamento e a memória**, não fazer um benchmark definitivo entre as stacks.
> Lição do post #3: medir também com o container **aquecido**, além das rodadas com o app recém-iniciado.

| Stack | req/s | p50 | p95 | p99 | req/s (mín–máx) | p99 (mín–máx) |
|---|---|---|---|---|---|---|
| Spring Boot 4.2 + MapStruct | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ |
| ASP.NET Core 10 + AutoMapper | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ |
| ASP.NET Core 10 + Mapperly (baseline) | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ |

**Memória (mediana das rodadas):**

| Stack | RSS ocioso | RSS depois da carga | pico de RSS | heap usado depois | bytes por mapeamento (showcase) | ns por mapeamento |
|---|---|---|---|---|---|---|
| Spring Boot 4.2 + MapStruct | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ |
| ASP.NET Core 10 + AutoMapper | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ |
| ASP.NET Core 10 + Mapperly (baseline) | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ |

**Por endpoint (p50 / p95 / p99):**

| Endpoint | Spring Boot 4.2 | ASP.NET Core 10 (AutoMapper) |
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
| ASP.NET Core 10 (AutoMapper) | _a preencher_ | _a preencher_ | _a preencher_ |

_(preenchido após a validação local: mediana das rodadas 2 a 5, data, máquina e versões)_

## Como reproduzir

```bash
# na raiz deste repositório
POST=mapeamento-4 POST_DIR=04-mapeamento docker compose up --build
# Swagger: http://localhost:8081/swagger (Java) e http://localhost:8082/swagger (.NET)
diff <(curl -s http://localhost:8081/api/mapping/showcase | jq -S .) <(curl -s http://localhost:8082/api/mapping/showcase | jq -S .)
curl -s http://localhost:8081/api/diagnostics/memory | jq
curl -s http://localhost:8082/api/diagnostics/memory | jq
curl -s "http://localhost:8082/api/diagnostics/mapping-cost?iterations=100000" | jq
POST=mapeamento-4 POST_DIR=04-mapeamento docker compose --profile perf run --rm k6-java
POST=mapeamento-4 POST_DIR=04-mapeamento docker compose --profile perf run --rm k6-net
```

Para a rodada do .NET com o Mapperly (baseline), use o `docker-compose.yml` do próprio repo -net:
`APP_MAPPER=mapperly STACK=aspnetcore-10-mapperly docker compose --profile perf run --rm k6` (detalhes no README dele).

## Fontes

- [MapStruct releases](https://github.com/mapstruct/mapstruct/releases) (1.6.3 estável)
- [AutoMapper releases](https://github.com/LuckyPennySoftware/AutoMapper/releases) e [AutoMapper no NuGet](https://www.nuget.org/packages/AutoMapper)
- [AutoMapper: configuração da licença](https://docs.automapper.io/en/stable/License-configuration.html)
- [AutoMapper and MediatR Commercial Editions Launch Today](https://www.jimmybogard.com/automapper-and-mediatr-commercial-editions-launch-today/) (02/07/2025)
- [GHSA-rvv3-g6hj-g44x / CVE-2026-32933](https://github.com/advisories/GHSA-rvv3-g6hj-g44x)
- [Riok.Mapperly no NuGet](https://www.nuget.org/packages/Riok.Mapperly/) (baseline)
