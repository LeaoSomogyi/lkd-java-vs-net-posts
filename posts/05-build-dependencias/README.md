# Post #5 — Build e dependências (Maven x NuGet)

| | |
|---|---|
| **Java** | [lkd-build-dependencias-5-java](https://github.com/LeaoSomogyi/lkd-build-dependencias-5-java) — Spring Boot 4.2 / Java 25 / Maven 3.9 |
| **.NET** | [lkd-build-dependencias-5-net](https://github.com/LeaoSomogyi/lkd-build-dependencias-5-net) — ASP.NET Core 10 / NuGet / MSBuild |
| **Swagger** | Java: http://localhost:8081/swagger · .NET: http://localhost:8082/swagger (Authorize → `lkd-demo-key`) |
| **Post** | [linkedin.md](linkedin.md) · carrossel: `carrossel.pdf` (_a produzir_) |
| **Status** | ✅ CI verde (build, testes, lock, conflito, auditoria, build reprodutível, Docker e smoke test) · ✅ k6 e tempo de build na máquina local (17/12/2026) |

## O problema

"De que o meu app é feito?" parece uma pergunta simples. O `pom.xml` e o `.csproj` listam 5 ou 6 nomes, mas o que roda em
produção é essa lista mais tudo o que veio de carona. Quem escolheu aquelas versões? O build de amanhã traz as mesmas? Tem
alguma com vulnerabilidade conhecida?

Os dois repos são a **mesma API**, e ela sabe responder sobre si mesma: o que está rodando, por que está ali, se bate com o
lock commitado e qual é o SBOM.

## A mesma API, duas listas

| Medido no CI (17/12/2026) | Spring Boot 4.2 | ASP.NET Core 10 |
|---|---|---|
| Pacotes de terceiros em execução | **82** (5 diretos) | **10** (4 diretos) |
| Tamanho do SBOM servido pela API | 214.293 bytes | 4.754 bytes |
| Artefato | 34,8 MB (`app.jar`) | 7,9 MB (pasta do `publish`) |
| **Imagem Docker final** | **149 MB** | **101 MB** |
| Vulnerabilidades conhecidas no dia | nenhuma | nenhuma |

Não é "o .NET tem menos código". É **onde o framework mora**:

- No **Java**, o Tomcat, o Spring e o Jackson vão **dentro do jar**. Você vê tudo na lista, e atualizar o framework é recompilar.
- No **.NET**, o ASP.NET Core fica no **framework compartilhado**, que vem na imagem base (`aspnet:10.0`) e não aparece na lista
  de pacotes. Atualizar é trocar a imagem base.

Nos dois, um CVE do framework precisa da sua ação. Em dezembro de 2026, por exemplo, o .NET 10.0.16 corrigiu falhas no próprio
ASP.NET Core: nenhuma ferramenta que olhe só os seus pacotes NuGet vai mostrar isso, é a imagem base que precisa subir.

Um detalhe do lado Java: o SBOM conta 82 pacotes, mas o jar tem 72 bibliotecas de terceiros. A diferença são os *starters*,
pacotes sem código nenhum, que só listam outras dependências.

## As peças lado a lado

| Peça | Maven + Spring Boot | NuGet + .NET |
|---|---|---|
| Versões num lugar só | **BOM curado**: o Boot entrega centenas de versões testadas juntas | **CPM** (`Directory.Packages.props`): a lista é sua |
| Configuração comum | parent + `<pluginManagement>` | `Directory.Build.props` (importado sozinho) |
| Versão + commit no artefato | goal `build-info` + `BuildProperties` | automático: o SDK grava `1.0.0+<sha>` |
| "Por que está aqui?" | `mvn dependency:tree -Dincludes=...` | `dotnet nuget why` |
| Conflito de versões | a **mais próxima** vence, em silêncio; o enforcer avisa, se você ligar | a direta vence, e um downgrade é **erro** (NU1605) |
| Build reprodutível | uma propriedade (`project.build.outputTimestamp`) | padrão (`Deterministic`) |

## O que um lado tem pronto e o outro precisa codar à mão

| Recurso | Tem pronto | Do outro lado, à mão |
|---|---|---|
| **SBOM servido pelo app** | **Spring Boot**: declarar o `cyclonedx-maven-plugin` (sem versão nem configuração) e expor o endpoint `sbom` do Actuator | **.NET**: uma classe que monta o CycloneDX a partir do `.deps.json` e um controller |
| **Lock file** | **NuGet**: uma propriedade gera o `packages.lock.json`, com hash, e o `--locked-mode` barra o restore | **Maven**: um teste que compara o SBOM com um `dependencies.lock` commitado (versão + SHA-256) e quebra o build |
| **Auditoria** | **NuGet**: roda em todo restore e, no .NET 10, cobre também as transitivas | **Maven**: um script que manda os pacotes do SBOM para a API do OSV.dev |

O contrato é o mesmo nos dois: `GET /api/build/sbom/application` e `GET /api/build/lock` respondem com o mesmo formato.

**O SBOM no Spring é isto:**

```xml
<plugin>
    <groupId>org.cyclonedx</groupId>
    <artifactId>cyclonedx-maven-plugin</artifactId>
</plugin>
```

**O lock no .NET é isto:**

```xml
<RestorePackagesWithLockFile>true</RestorePackagesWithLockFile>
```

**O lock à mão no Maven não é equivalente, e vale dizer por quê.** O do NuGet é conferido antes de compilar. O nosso só roda na
fase de testes, com tudo já baixado, e não cobre plugins nem dependências de teste. Ele pega o caso comum: a versão que mudou sem
ninguém perceber. Existe um plugin de terceiros, o [maven-lockfile](https://github.com/chains-project/maven-lockfile/), que vai
mais longe. E o Maven 4, que ainda está em release candidate, não traz lock file nas notas de versão.

## O mesmo conflito, duas reações

Nos dois repos, `demos/conflito` pede uma versão **antiga** do `bson` ao lado de um driver do MongoDB que exige uma mais nova.
O CI roda os dois modos e falha se o comportamento não for este:

```text
# Maven: passa, sem nenhum aviso
+- org.mongodb:bson:jar:5.5.0:compile
\- org.mongodb:mongodb-driver-sync:jar:5.5.1:compile
   +- (org.mongodb:bson:jar:5.5.1:compile - omitted for conflict with 5.5.0)

# NuGet: para no restore
error NU1605: Warning As Error: Detected package downgrade: MongoDB.Bson from 3.14.1 to 3.13.0.
```

No Maven, quem acusa é o `requireUpperBoundDeps` do enforcer. Ligado no app de verdade, ele achou **três rebaixamentos no nosso
próprio projeto**: o springdoc traz uma biblioteca que pede um Jackson mais novo do que o BOM do Boot permite. É a lista curada
fazendo o trabalho dela (o Boot só adota a linha LTS do Jackson). A diferença é que agora a exceção está escrita no `pom.xml`.

## Pegadinhas

1. **`dotnet restore --locked-mode` sem o lock file passa verde.** O modo travado recusa um lock *diferente*; se o arquivo não
   existe, o NuGet cria um e segue. Se alguém apagar o lock num PR, a proteção some sem aviso. O CI do repo confere a existência antes.
2. **`Version="3.14.1"` no NuGet quer dizer "3.14.1 ou maior".** No lock aparece como `[3.14.1, )`. É o lock que transforma isso em versão exata.
3. **`Accept: application/vnd.cyclonedx+json` no endpoint de SBOM do Actuator dá 406.** O tipo "certo" só aparece na resposta. Peça com `*/*`.
4. **`maven.deploy.skip=true` faz o SBOM sumir.** O plugin pula o módulo, com um simples `INFO` no log.
5. **`spring-boot-maven-plugin` no POM agregador quebra a biblioteca.** O `repackage` move as classes do módulo comum para `BOOT-INF`, e o app não as encontra mais.
6. **`DependencyContext.Default` nos testes do .NET é o do `testhost`**, não o da API. Carregue pelo assembly.
7. **O jar muda de SHA-256 a cada build** até você fixar o `project.build.outputTimestamp`.

## Pontos fortes de cada lado

**Maven + Spring Boot**
- A lista curada: 5 dependências diretas, quase nenhuma versão escrita, e 82 pacotes que o time do Spring testou juntos.
- SBOM completo, com licenças e hashes, servido pela própria aplicação sem uma linha de Java.
- O jar em camadas: no Docker, as bibliotecas ficam numa camada de 35,4 MB que quase nunca muda; o nosso código, numa de 139 kB.

**NuGet + .NET**
- Segurança no caminho padrão: auditoria em todo restore, downgrade como erro, build determinístico e lock com uma propriedade.
- Pouca coisa para manter: com o framework compartilhado, sobram 10 pacotes para acompanhar.
- O .NET 10 ainda **poda** do grafo os pacotes que o framework já traz. A Microsoft fala em 70% menos avisos de
  vulnerabilidade transitiva.

## Performance

### Tempo de build

`scripts/build-bench.sh`, idêntico nos dois repos, roda dentro do container do SDK com 2 CPUs e 3 GB. Cache de pacotes vazio no começo de cada rodada.

| Fase | Maven | .NET |
|---|---|---|
| Cache vazio (baixa tudo e compila) | 17,93 s | 4,33 s |
| Recompilar do zero, cache cheio | 2,75 s | 1,07 s |
| Rodar de novo sem mudar nada | 1,84 s | 0,66 s |
| Mudar um arquivo | 2,19 s | 0,72 s |

Mediana de 3 rodadas em 17/12/2026 (Apple M5, Docker 29.9.3): jar de 34,8 MB com 72 bibliotecas e cache de 100 MB no Maven; 7,9 MB com 10 bibliotecas e cache de 56 MB no .NET.

Prévia de **uma** rodada no runner do GitHub Actions, só ordem de grandeza: Maven 18,1 / 7,2 / 4,8 / 6,0 s; .NET 7,3 / 3,3 / 1,9 / 2,0 s.

> **Ressalva:** a imagem do SDK do .NET já traz o ASP.NET Core dentro. A do Maven não traz nem os plugins do próprio Maven, que são
> baixados junto. A primeira linha mede isso também.

### Carga (k6)

Build não muda o tempo de resposta. O k6 aqui mede o custo de **perguntar ao app de que ele é feito**: produto por id, dependências
(10 itens), `why` e `lock`, com 50 VUs por 30 s, 2 CPUs e 1 GB por app. A partir deste post, o Java roda com **G1 fixo**
([por quê](../04-mapeamento/README.md)).

| Stack | req/s (mín–máx) | p50 | p95 | p99 (mín–máx) |
|---|---|---|---|---|
| Spring Boot 4 | 24.232 (23.018–26.433) | 0,54 ms | 2,73 ms | 64,83 ms (62,14–67,06) |
| ASP.NET Core 10 | 58.349 (56.567–68.168) | 0,60 ms | 1,62 ms | 2,97 ms (2,43–3,26) |

Medianas das rodadas 2 a 5 (a 1 é warmup), 5 rodadas por stack alternando a ordem, `down -v` entre rodadas, 17/12/2026, Apple M5, Docker 29.9.3, k6 v2.4.0, 2 CPUs e 1 GB por app, Java 25 (G1) e .NET 10.0.16. Cada rodada começa com o container frio.

> **Como o req/s foi calculado:** requisições do cenário `app` ÷ 30 s. O `rate` que aparece nos summaries (15.756 e 37.926) é menor
> porque o k6 divide pela duração do teste inteiro (46 s), que inclui o cenário `sbom`. A proporção entre as stacks (2,4x) não muda.

As linhas acima são o cenário `app`. O SBOM é medido num cenário separado (`sbom`) e **não** entra na comparação: o documento do
Java é 45 vezes maior, e o Actuator o relê de dentro do jar a cada chamada, enquanto o nosso código em .NET guarda os bytes em memória.

## Como reproduzir

```bash
# na raiz deste repositório
POST=build-dependencias-5 POST_DIR=05-build-dependencias docker compose up --build
# Swagger: http://localhost:8081/swagger (Java) e http://localhost:8082/swagger (.NET)

curl -s http://localhost:8081/api/build/dependencies?limit=1 | jq '{total, direct}'
curl -s http://localhost:8082/api/build/dependencies?limit=1 | jq '{total, direct}'
curl -s 'http://localhost:8081/api/build/dependencies/why?name=org.mongodb:bson' | jq .path
curl -s 'http://localhost:8082/api/build/dependencies/why?name=MongoDB.Bson' | jq .path

# carga, um lado de cada vez
POST=build-dependencias-5 POST_DIR=05-build-dependencias docker compose --profile perf run --rm k6-java
POST=build-dependencias-5 POST_DIR=05-build-dependencias docker compose --profile perf run --rm k6-net

# tempo de build, dentro de cada repo de código (grava perf/results/build-<stack>.json)
./scripts/build-bench.sh
```

## Fontes

- [SBOM no Spring Boot](https://spring.io/blog/2024/05/24/sbom-support-in-spring-boot-3-3/) e [endpoint `sbom` do Actuator](https://docs.spring.io/spring-boot/4.2/api/rest/actuator/sbom.html)
- [Lock file do NuGet](https://devblogs.microsoft.com/dotnet/enable-repeatable-package-restores-using-a-lock-file/)
- [Poda de pacotes no .NET 10](https://devblogs.microsoft.com/dotnet/nuget-package-pruning-in-dotnet-10/) e [auditoria de transitivas](https://learn.microsoft.com/en-us/dotnet/core/compatibility/sdk/10.0/nugetaudit-transitive-packages)
- [.NET 10.0.16, dezembro de 2026](https://devblogs.microsoft.com/dotnet/dotnet-and-dotnet-framework-december-2026-servicing-updates/)
- [Maven 4.0.0-rc-7](https://maven.apache.org/docs/4.0.0-rc-7/release-notes.html)
