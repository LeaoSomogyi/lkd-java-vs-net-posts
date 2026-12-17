# Spec compartilhada — Post #5: Build e dependências (Maven x NuGet)

Série: "ASP.NET Core vs Spring Boot" (LinkedIn) do Leão Somogyi (GitHub: LeaoSomogyi).
Objetivo: NÃO dizer qual é melhor, e sim mostrar os pontos fortes de cada stack. Os dois repos implementam
EXATAMENTE o mesmo contrato HTTP e o mesmo comportamento observável. Onde a stack se comporta diferente
**de propósito** (é o conteúdo do post), a spec diz isso explicitamente.

Repos:
- `lkd-build-dependencias-5-java` → Java 25, **Spring Boot 4.2.0** (Spring MVC, NÃO WebFlux), **Maven 3.9**, 2 módulos
- `lkd-build-dependencias-5-net` → .NET 10, ASP.NET Core MVC com Controllers (SEM Minimal API), **NuGet 7 / MSBuild**, 2 projetos + testes

Escrita em 17/12/2026 (publicação prevista: sexta, 18/12/2026). Versões conferidas na web nesse dia (fontes no fim).
Base de código: partir dos repos do **post #4** (`../lkd-mapeamento-4-<stack>`, já com as lições dos posts 1 a 4) e
REMOVER tudo que é de mapeamento (mappers, shapes, cards, PATCH, showcase, diagnostics).

## Versões (pin)

| Item | Versão | Observação |
|---|---|---|
| Spring Boot (parent) | **4.2.0** | a 4.2.1 está no calendário para 17/12/2026, sem confirmação de publicação: ficar na 4.2.0 |
| Maven | 3.9.x (runner e imagem `maven:3.9-eclipse-temurin-25`) | o **Maven 4 ainda não é GA** (4.0.0-rc-7; o projeto diz que é a última RC): só README |
| cyclonedx-maven-plugin, git-commit-id, enforcer | **gerenciados pelo Boot parent** (sem `<version>`) | se o enforcer/cyclonedx não estiver gerenciado, o build avisa: aí fixar e documentar |
| springdoc-openapi-starter-webmvc-ui | **3.2.1** | compilada contra o Boot 4.2.0; fora do BOM do Boot |
| .NET SDK / runtime | 10.0.x (runtime 10.0.16, de 08/12/2026; SDK 10.0.116/10.0.405) | correções de segurança do ASP.NET Core |
| Microsoft.AspNetCore.OpenApi / Mvc.Testing | **10.0.16** | linha 10.x |
| Microsoft.Extensions.DependencyModel | **10.0.16** | lê o `.deps.json` em runtime |
| MongoDB.Driver | **3.14.1** | ainda a mais recente |
| Swashbuckle.AspNetCore.SwaggerUI | **11.0.1** | só a UI |
| xunit / runner / Test.Sdk | 2.9.3 / 3.1.4 / 17.14.1 | iguais aos posts anteriores |
| GitHub Actions | `checkout@v5`, `setup-java@v5`, `setup-dotnet@v5` | a v4 está deprecada (lição do post 4) |

Se uma versão 10.0.16 não existir no NuGet (NU1102/NU1603 no CI), voltar para 10.0.15 e documentar.

## O tema em uma frase
O `pom.xml` e o `.csproj` respondem à mesma pergunta ("de que o meu app é feito?"), com ênfases diferentes: o
**Maven + Spring Boot** entrega uma **lista curada** (BOM com centenas de versões testadas juntas) e um **SBOM pronto,
servido em runtime**; o **NuGet + .NET** entrega **restore reprodutível** (lock file com hash) e **auditoria de
vulnerabilidades dentro do restore**. O que falta em cada um dá para escrever em poucas linhas.

As peças (cada uma visível num endpoint, num teste ou num passo do CI):
1. **Identidade do build** (versão + commit dentro do artefato): `GET /api/build/info`.
2. **O que está realmente rodando**: `GET /api/build/dependencies` (diretas x transitivas). O Java empacota o framework
   inteiro; no .NET ele mora no runtime compartilhado. A contagem dos dois lados é conteúdo.
3. **"Por que este pacote está aqui?"**: `GET /api/build/dependencies/why?name=X` (`mvn dependency:tree -Dincludes` x `dotnet nuget why`).
4. **SBOM** (pronto no Spring, à mão no .NET): `GET /api/build/sbom/application`.
5. **Lock file** (pronto no .NET, à mão no Maven): `GET /api/build/lock` + build que quebra quando o lock não bate.
6. **Conflito de versões** (Maven "a mais próxima vence" x NuGet "a menor que serve" e NU1605): pasta `demos/conflito`, roda no CI.
7. **Auditoria de vulnerabilidades** (pronta no NuGet, à mão no Maven): passo do CI.
8. **Build reprodutível**: o CI compila duas vezes e compara o SHA-256.
9. **Tempo de build**: `scripts/build-bench.sh` (idêntico nos dois).

### Item obrigatório da série: "o que um lado tem pronto e o outro precisa codar à mão" (nos DOIS sentidos)
| Recurso | Tem pronto | No outro lado, à mão | Onde fica observável |
|---|---|---|---|
| **SBOM dentro do app, servido por HTTP** | **Spring Boot**: declarar o `cyclonedx-maven-plugin` (sem versão nem configuração: o parent já traz) + expor o endpoint `sbom` do Actuator | **.NET**: `CycloneDxDocument` escrito à mão a partir do `DependencyContext` (`.deps.json`) + controller. Existem ferramentas para gerar o arquivo no CI (`CycloneDX` dotnet tool, `Microsoft.Sbom.Targets` no `dotnet pack`), mas nenhuma é servida pelo framework | `GET /api/build/sbom/application` |
| **Lock file** | **NuGet**: `RestorePackagesWithLockFile=true` → `packages.lock.json` com versão e hash; `--locked-mode` quebra o restore (NU1004) | **Maven**: `api/dependencies.lock` gerado e conferido pelo teste `DependencyLockTest` a partir do SBOM (existe o plugin de terceiros `maven-lockfile`, do projeto chains: citar) | `GET /api/build/lock` (mesmo corpo) e o build que quebra |
| **Auditoria de vulnerabilidades** | **NuGet**: `NuGetAudit` roda em todo restore; no .NET 10 cobre também as transitivas (`NuGetAuditMode=all`), avisos NU1901 a NU1904 | **Maven**: `scripts/audit.sh`, que manda os `purl` do SBOM para a API do OSV.dev | passo "Auditoria" do CI |

README: **"O que o .NET não tem pronto (e tudo bem)"** no repo -net (SBOM em runtime; BOM curado) e
**"O que o Spring não tem pronto (e tudo bem)"** no repo -java (lock file; auditoria), cada um citando a seção do irmão
em uma linha. O artigo destaca a tabela.

**Honestidade do lock à mão (README -java):** ele NÃO é equivalente ao do NuGet. O `packages.lock.json` é conferido
antes de compilar; o nosso só é conferido na fase de testes, quando o Maven já baixou tudo. Não cobre plugins nem
dependências de teste. Ele pega a mudança silenciosa de versão, que é o caso comum.

## Domínio (reutilizado em toda a série)
Catálogo de produtos. Banco `lkd`, coleção `products`, documento IDÊNTICO ao dos posts anteriores:
`{ _id: ObjectId, name: string, sku: string, price: decimal128, stock: int32, createdAt: date (UTC, ms) }`, sem `_class`.
JSON: `{"id","name","sku","price":199.90,"stock","createdAt":"...Z"}` (escala do decimal preservada).
CRUD, validação (mensagens e títulos), API key, correlation id, 404 e 500: **iguais ao post #4** (copiar), sem PATCH.
Diferença intencional mantida: POST sem chave + corpo inválido → Java 401, .NET 400. O smoke não cobre.

## Arquitetura
```
ProductController ─> ProductService ─> ProductRepository ─> MongoDB
BuildController   ─> BuildInfoService / DependencyService ─> DependencyGraph, LockVerifier (módulo core, sem dependências)
```
Dois módulos, porque multi-módulo é parte do tema:
- **core**: biblioteca pura, ZERO dependências de runtime. `Dependency(name, version, direct)`, `DependencyGraph`
  (nós, arestas, raiz; `shortestPath(name)` por BFS, vizinhos em ordem ordinal) e `LockVerifier`. Testes unitários próprios.
- **api**: o app web.

Java: agregador `pom.xml` (`packaging` pom, parent `spring-boot-starter-parent`, artifactId
`lkd-build-dependencias-5-java-parent`, versão `1.0.0`) → `core/` (artifactId `lkd-build-core`) e `api/` (artifactId
**`lkd-build-dependencias-5-java`**, `finalName` `app`). Pacotes `br.com.leaosomogyi.lkd.builddependencias.{core|controller|service|...}`.
Versões fora do BOM do Boot (springdoc) e o `core` ficam no `<dependencyManagement>` do agregador; os filhos não
repetem versão. O core NÃO herda `spring-boot-maven-plugin` em execução (senão o `repackage` quebra a biblioteca).
.NET: `Lkd.BuildDependencias.sln`, `src/Lkd.BuildDependencias.Core`, `src/Lkd.BuildDependencias.Api`,
`tests/Lkd.BuildDependencias.Tests`; `Directory.Build.props` (com `<Version>1.0.0</Version>`), `Directory.Packages.props`
(CPM, `CentralPackageTransitivePinningEnabled=true`, comentado), `nuget.config` (`<clear/>` + nuget.org com
`packageSourceMapping`), `global.json` (`10.0.100`, `rollForward: latestFeature`).

## Endpoints

| Método | Rota | Auth | Resposta |
|---|---|---|---|
| GET | /health | não | 200 `{"status":"UP","stack":"spring-boot-4"}` / `"aspnetcore-10"` |
| GET | /api/products, /api/products/{id} | não | 200 / 404 |
| POST, PUT, DELETE | /api/products[/{id}] | X-Api-Key | 201 + Location / 200 / 204 / 400 / 401 / 404 |
| GET | /api/build/info | não | peça 1 |
| GET | /api/build/dependencies?limit=N | não | peça 2 |
| GET | /api/build/dependencies/why?name=X | não | peça 3 |
| GET | /api/build/sbom/application | não | peça 4 |
| GET | /api/build/lock | não | peça 5 |

### Peça 1 — `GET /api/build/info`
```json
{"name":"lkd-build-dependencias-5-java","version":"1.0.0","commit":"3c84ce4...","stack":"spring-boot-4","buildTool":"maven","runtime":"Java 25.0.5"}
```
.NET: `name` `lkd-build-dependencias-5-net`, `stack` `aspnetcore-10`, `buildTool` `"msbuild + nuget"`, `runtime` = `RuntimeInformation.FrameworkDescription`.
`commit` = o valor passado no build, ou `"unknown"`.
- **Java:** goal `build-info` do `spring-boot-maven-plugin` com `<additionalProperties><commit>${build.commit}</commit></additionalProperties>`,
  property `build.commit` = `unknown`, sobrescrita por `-Dbuild.commit=<sha>`. Lido do bean `BuildProperties`
  (`getName()` vem do `<name>` do módulo api: igual ao artifactId). Comentário: o `git-commit-id-maven-plugin` (também
  gerenciado pelo parent) faria isso lendo o `.git`; não usamos porque o `.git` não entra no contexto do Docker.
- **.NET:** nada a declarar. O SDK grava `AssemblyInformationalVersion` = `1.0.0+<sha>` (lê o `.git` sozinho desde o .NET 8;
  no Docker, `-p:SourceRevisionId=<sha>`). Ler o atributo e separar no `+`; sem `+` → `unknown`. `name` = `AssemblyProductAttribute`.
- Docker: `ARG SOURCE_COMMIT=unknown`, repassado pelo compose (`args: SOURCE_COMMIT: ${SOURCE_COMMIT:-unknown}`). O CI
  exporta `SOURCE_COMMIT=$GITHUB_SHA` no `compose up` e `EXPECTED_COMMIT=$GITHUB_SHA` no smoke. No Dockerfile do .NET,
  se `SOURCE_COMMIT` for `unknown`, o resultado tem de ser `commit: "unknown"` (`SourceRevisionId=unknown` já dá isso).

### Peça 2 — `GET /api/build/dependencies?limit=N`
```json
{"total":87,"direct":5,"items":[{"name":"ch.qos.logback:logback-classic","version":"1.5.x","direct":false}]}
```
- Só pacotes de TERCEIROS que vão para runtime, ordenados por `name` (comparação ordinal). O próprio app e o `core` ficam fora de
  `items`/`total`, mas são NÓS do grafo. `direct` = aresta saindo da raiz (módulo api).
- `limit`: padrão 500, ajustado para [1, 500]; corta só `items`. Não numérico → 400 padrão da stack.
- **Java:** lê o SBOM do classpath (`META-INF/sbom/application.cdx.json`) UMA vez, com o `JsonMapper` do Boot; `name` =
  `group:artifact`. Grafo: `dependencies[].ref/dependsOn`, raiz = `metadata.component.bom-ref`.
- **.NET:** `DependencyContext.Load(typeof(Program).Assembly)` (NÃO `DependencyContext.Default`: nos testes o assembly de
  entrada é o `testhost`); itens `Type == "package"`; arestas `RuntimeLibrary.Dependencies`; raiz = a library com o nome do assembly.
  Aresta para um nome que não existe nas libraries (pacote podado ou só de build) é ignorada.
- README (as duas): o **Java empacota Tomcat, Spring, Jackson** dentro do jar; o **.NET usa o framework
  compartilhado** (`Microsoft.AspNetCore.App`), que não aparece na lista. Não é "o .NET tem menos código": é onde ele mora e
  **quem atualiza** (rebuild do jar x troca da imagem base/runtime). Os dois precisam ser corrigidos num CVE.

### Peça 3 — `GET /api/build/dependencies/why?name=X`
`{"name":"org.mongodb:bson","version":"5.x","path":["lkd-build-dependencias-5-java","...","org.mongodb:bson"]}`
- `path` = caminho mais curto da raiz; `path[0]` = o `name` do `/api/build/info`; direta → 2 elementos.
- Nome comparado exatamente (case-sensitive nos dois). 404 ProblemDetails: title `"Dependency not found"`, detail
  `"Dependency '<X>' was not found."`. Sem `name` ou em branco → 400: title `"Missing parameter"`, detail
  `"Query parameter 'name' is required."`. `type`, `instance`, `correlationId` como nos demais erros da série. No .NET, o parâmetro é
  `string?` (senão o `[ApiController]` responde o 400 dele antes). O 400/404 vale também para o `core` (não é item).

### Peça 4 — SBOM: `GET /api/build/sbom/application`
CycloneDX JSON, `Content-Type: application/vnd.cyclonedx+json`. Id desconhecido → 404 (corpo livre).
- **Java (pronto):** `<plugin>` `org.cyclonedx:cyclonedx-maven-plugin` só no módulo `api`, sem configuração (o parent gera
  `target/classes/META-INF/sbom/application.cdx.json`); `management.endpoints.web.base-path: /api/build`,
  `management.endpoints.web.exposure.include: sbom`, `management.endpoints.web.discovery.enabled: false`. Zero código Java.
  Dependências de teste ficam fora (padrão do plugin). Comentar por que o base-path mudou (mesma rota nos dois lados).
- **.NET (à mão):** `Sbom/CycloneDxDocument.cs` monta, a partir do mesmo grafo da peça 2: `bomFormat`, `specVersion` `"1.6"`,
  `version` 1, `metadata.component` (`type` application, `name`, `version`, `bom-ref`), `components[]` (`type` library, `bom-ref` = purl,
  `name`, `version`, `purl` = `pkg:nuget/<Name>@<Version>`, `properties: [{name:"nuget:contentHash", value:<hash do .deps.json>}]`) e
  `dependencies[]` (`ref`, `dependsOn`). Serializado uma vez (bytes em cache, singleton). O `core` entra como nó de
  `dependencies` e em `components` com purl `pkg:nuget/...`. Sem `group` nos componentes. Sem licenças: o `.deps.json` não traz (o SBOM do Maven traz) → README.

### Peça 5 — Lock: `GET /api/build/lock`
`{"inSync":true,"locked":87,"resolved":87,"drift":[]}`
- Compara o lock EMBUTIDO no artefato com o que está em execução. `drift[]`: `{"name","locked":<versão|null>,"resolved":<versão>}` para
  cada pacote em execução ausente do lock ou com outra versão. `inSync` = `drift` vazio. Pacote que está no lock e não em execução
  NÃO é drift (no .NET há pacote podado/só de build). `LockVerifier` fica no core, com testes iguais nos dois lados.
- **.NET (pronto):** `RestorePackagesWithLockFile=true` no `Directory.Build.props`; um `packages.lock.json` por projeto, commitado;
  `RestoreLockedMode=true` quando `CI=true`; `dotnet restore --locked-mode` no CI e no Dockerfile. O da API é embutido como
  `EmbeddedResource` (com `Condition="Exists(...)"`). Ler `dependencies["net10.0"]`, ignorar `type: Project`.
- **Java (à mão):** `api/dependencies.lock`, uma linha por artefato, ordenado:
  `org.mongodb:bson:5.6.1 sha256:<hex>` (hash SHA-256 do próprio SBOM), comentário `#` no topo. Copiado para
  `META-INF/lkd/dependencies.lock` no jar. `DependencyLockTest` lê o SBOM de `target/classes`, grava SEMPRE
  `api/target/dependencies.lock` e falha se o conteúdo diferir do commitado (versão OU hash), com mensagem dizendo o que
  mudou e como aceitar: `mvn -B verify -Dlock.update=true` (aí ele sobrescreve `api/dependencies.lock` e passa; a property chega ao
  teste pelo `systemPropertyVariables` do Surefire). Fora do lock: os módulos do próprio projeto.
- **Como nasce o primeiro lock:** este ambiente não acessa os registries. Os dois repos sobem SEM lock; o CI falha e o passo
  "Lock que o CI geraria" imprime os arquivos; o orquestrador os commita. O passo fica para sempre: é assim que se aceita um lock novo pelo CI.

### Peça 6 — Conflito: `demos/conflito`
Mesmo conflito nos dois: o projeto pede uma versão ANTIGA do `bson` direto e o driver exige uma mais nova.
- **Java** (`demos/conflito/pom.xml`, fora do reactor, sem parent): `org.mongodb:bson:5.5.0` + `org.mongodb:mongodb-driver-sync:5.5.1`.
  O Maven resolve **5.5.0 em silêncio** ("a mais próxima vence"). Com `-Pestrito`, o enforcer (`requireUpperBoundDeps`, versão fixa) quebra.
- **.NET** (`demos/conflito/Conflito.csproj`, fora da solution): `MongoDB.Bson 3.13.0` + `MongoDB.Driver 3.14.1` → **NU1605** (erro por
  padrão). Com `-p:Estrito=false` (que põe `<NoWarn>NU1605</NoWarn>`/`WarningsNotAsErrors`), o restore passa com a 3.13.0. Isolar do repo:
  `Directory.Build.props`/`Directory.Packages.props` vazios na pasta do demo.
- `demos/conflito/run.sh` em cada repo: roda os dois modos, imprime o trecho relevante e FALHA se o comportamento não for o descrito. Passo do CI.
- O app de verdade liga a proteção: enforcer no agregador Java (`requireMavenVersion [3.9,)`, `requireJavaVersion [25,)`,
  `requireUpperBoundDeps`); no .NET ela é o padrão. Se `requireUpperBoundDeps` reclamar de algo do próprio Boot/springdoc, isso é
  conteúdo: resolver pelo `dependencyManagement` (ou `<excludes>` justificado) e documentar. NÃO usar `dependencyConvergence` (README diz por quê).

### Peça 7 — Auditoria
- **.NET:** `NuGetAudit=true`, `NuGetAuditMode=all`, `NuGetAuditLevel=low` explícitos no props (são os padrões do .NET 10, comentar). Passo do
  CI: `dotnet list Lkd.BuildDependencias.sln package --vulnerable --include-transitive` (imprime). Aviso, não erro; o README mostra como
  promover (`WarningsAsErrors` NU1903;NU1904) e por que um repo de estudo não faz isso (quebraria sozinho no próximo CVE).
- **Java (à mão):** `scripts/audit.sh`: lê o SBOM com `jq`, manda os `purl` para `https://api.osv.dev/v1/querybatch` (um POST) e imprime
  `<purl>: <ids>`; `--strict` sai com 1 se achar algo. Passo do CI, informativo (`continue-on-error`). Citar no README: OWASP dependency-check e o Dependabot.

### Peça 8 — Build reprodutível
Passo do CI: compila duas vezes do zero (sem apagar o cache) e compara o SHA-256 do artefato (`app.jar` / `Lkd.BuildDependencias.Api.dll`).
- **Java:** exige `<project.build.outputTimestamp>` fixo no agregador (o `build-info` e o CycloneDX respeitam). Sem isso o jar muda a cada build.
- **.NET:** `Deterministic=true` é o padrão; `ContinuousIntegrationBuild=true` no CI normaliza caminhos.
O passo imprime os dois hashes e falha se diferirem. Se o Java falhar por causa de algum arquivo, imprimir qual entrada difere.

### Peça 9 — `scripts/build-bench.sh`
IDÊNTICO nos dois; o que muda está em `scripts/build-bench.env` (próprio de cada repo):
| Variável | Java | .NET |
|---|---|---|
| `BENCH_STACK` | `spring-boot-4` | `aspnetcore-10` |
| `BENCH_IMAGE` | `maven:3.9-eclipse-temurin-25` | `mcr.microsoft.com/dotnet/sdk:10.0` |
| `BENCH_BUILD` | `mvn -B -ntp -DskipTests package` | `dotnet publish src/Lkd.BuildDependencias.Api -c Release -o out -p:UseAppHost=false` |
| `BENCH_CLEAN` | `rm -rf target core/target api/target` | `rm -rf out src/*/bin src/*/obj` |
| `BENCH_TOUCH` | um `.java` do core | um `.cs` do Core |
| `BENCH_CACHE` | `/root/.m2` | `/root/.nuget/packages` |
| `BENCH_ARTIFACT` | `api/target/app.jar` | `out` |
| `BENCH_LIBRARIES` | conta `BOOT-INF/lib/*.jar` do jar (menos o core) | conta `out/*.dll` (menos os nossos) |
| `BENCH_RUNTIME_IMAGE` | `lkd-build-dependencias-5-java:local` | `lkd-build-dependencias-5-net:local` |

Aspas simples nos valores com `$`/`*`. O CI roda `RUNS=1` num job próprio (`build-bench`, depois do build, sem bloquear) e imprime o JSON. Números oficiais:
os da máquina do Leão. Ressalva obrigatória no README: a imagem do SDK do .NET já traz o ASP.NET Core; a do Maven não traz nem os plugins. O `cold` mede isso também.

## Swagger / OpenAPI
Padrão `_padrao/swagger.md`, com as lições dos posts 1 a 4 (copiar do post #4). Documentar as 4 rotas do `BuildController`
(o SBOM do Actuator não aparece no springdoc: ok, não ligar `show-actuator`; no .NET pode aparecer).

## Configuração, Docker, logs
Igual ao post #4: envs `MONGODB_URI`/`APP_API_KEY` e `ConnectionStrings__MongoDb`/`Mongo__Database`/`App__ApiKey`; porta 8080 interna, 8081 Java, 8082 .NET;
`cpus: "2"`, `mem_limit: 1g`; `mongo:8`; k6 no profile `perf`. Compose/projeto = nome do repo; imagem `<repo>:local`; containers `lkd-build-java-*`/`lkd-build-net-*`.
- **Java: G1 fixo a partir deste post** (`.claude/agents/dev-java.md`): `ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75.0 -XX:+UseG1GC"`, com log de heap
  máximo e coletores no startup, conferido no CI.
- Dockerfile Java: copiar primeiro os três `pom.xml`, depois os fontes. **Mostrar camadas** (conteúdo do tema): `java -Djarmode=tools -jar app.jar extract --layers --destination extracted`
  e um `COPY` por camada (`dependencies`, `spring-boot-loader`, `snapshot-dependencies`, `application`), com `ENTRYPOINT ["java","-jar","app.jar"]`. O SBOM e o lock
  precisam continuar no classpath depois do extract (o smoke confere).
- Dockerfile .NET: copiar props, `nuget.config`, `global.json`, `.csproj` e `packages.lock.json` antes do `restore --locked-mode`.
- O build da imagem NÃO roda testes.

## CI (`.github/workflows/ci.yml`)
Gatilhos iguais aos anteriores (push em `main`, `feat/**`, `ci/**`; PR; dispatch). Jobs:
1. `build-test`: .NET `restore --locked-mode` → build → test; Java `mvn -B -ntp verify`. Depois: "Lock que o CI geraria" (`if: failure()`; no .NET:
   `dotnet restore --force-evaluate -p:RestoreLockedMode=false` e `cat` de cada `packages.lock.json`; no Java: `cat api/target/dependencies.lock`), cada arquivo entre as linhas
   `-----BEGIN <caminho>-----` e `-----END <caminho>-----`. No .NET, build e testes rodam mesmo se o restore travado falhar
   (`if: ${{ !cancelled() }}`, depois do passo do lock), para um ciclo mostrar todos os erros. Em seguida: conflito (peça 6), auditoria (7) e reprodutibilidade (8).
2. `docker-smoke`: igual ao post #4, com `SOURCE_COMMIT`/`EXPECTED_COMMIT`. Imprime 3 documentos do Mongo, logs do app e o tamanho da imagem.
3. `build-bench` (`needs: build-test`, `continue-on-error: true`).

## scripts/smoke.sh — IDÊNTICO nos dois repos (byte a byte)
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
ok "/health ($(curl -fsS "$BASE_URL/health" | jq -r .stack))"

hdr=$(mktemp); body=$(mktemp); sbom=$(mktemp); deps=$(mktemp)
ct='Content-Type: application/json'
get() { curl -s -o "$body" -D "$hdr" -w '%{http_code}' "$BASE_URL$1"; }

# --- Peça 1: identidade do build -------------------------------------------------------
code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -H 'X-Correlation-Id: smoke-123' "$BASE_URL/api/build/info")
[ "$code" = 200 ] || fail "info devolveu $code: $(cat "$body")"
grep -qi '^x-correlation-id: smoke-123' "$hdr" || fail "correlation id não voltou no header"
jq -e 'keys == ["buildTool","commit","name","runtime","stack","version"] and .version == "1.0.0" and (.commit | length > 0)' "$body" >/dev/null || fail "info inesperado: $(cat "$body")"
name=$(jq -r .name "$body")
if [ -n "${EXPECTED_COMMIT:-}" ]; then
  [ "$(jq -r .commit "$body")" = "$EXPECTED_COMMIT" ] || fail "commit diferente do build (esperado $EXPECTED_COMMIT): $(cat "$body")"
fi
ok "info -> $(jq -c . "$body")"

# --- Peça 2: dependências que estão REALMENTE em execução --------------------------------
code=$(get "/api/build/dependencies")
[ "$code" = 200 ] || fail "dependencies devolveu $code: $(cat "$body")"
cp "$body" "$deps"
jq -e '.total > 0 and .direct > 0 and .direct < .total and (.items | length) == .total' "$deps" >/dev/null || fail "dependencies com totais inesperados: $(head -c 600 "$deps")"
jq -e 'all(.items[]; keys == ["direct","name","version"])' "$deps" >/dev/null || fail "dependencies com formato inesperado: $(head -c 600 "$deps")"
jq -e '([.items[] | select(.direct)] | length) == .direct' "$deps" >/dev/null || fail "contagem de diretas não bate: $(head -c 600 "$deps")"
ok "dependencies -> $(jq -c '{total, direct}' "$deps")"

code=$(get "/api/build/dependencies?limit=3")
[ "$code" = 200 ] || fail "dependencies?limit=3 devolveu $code"
jq -e --slurpfile all "$deps" '(.items | length) == 3 and .total == $all[0].total' "$body" >/dev/null || fail "limit ignorado: $(cat "$body")"
ok "dependencies?limit=3 -> 3 itens, total preservado"

# --- Peça 3: "por que este pacote está aqui?" -------------------------------------------
direct=$(jq -r 'first(.items[] | select(.direct)) | .name' "$deps")
transitive=$(jq -r 'first(.items[] | select(.direct | not)) | .name' "$deps")
code=$(curl -s -G -o "$body" -w '%{http_code}' --data-urlencode "name=$direct" "$BASE_URL/api/build/dependencies/why")
[ "$code" = 200 ] || fail "why (direta) devolveu $code: $(cat "$body")"
jq -e --arg root "$name" --arg n "$direct" '.name == $n and .path == [$root, $n]' "$body" >/dev/null || fail "why de dependência direta inesperado: $(cat "$body")"
ok "why direta -> $(jq -c .path "$body")"
code=$(curl -s -G -o "$body" -w '%{http_code}' --data-urlencode "name=$transitive" "$BASE_URL/api/build/dependencies/why")
[ "$code" = 200 ] || fail "why (transitiva) devolveu $code: $(cat "$body")"
jq -e --arg root "$name" --arg n "$transitive" '.path[0] == $root and .path[-1] == $n and (.path | length) >= 3' "$body" >/dev/null || fail "why de transitiva inesperado: $(cat "$body")"
ok "why transitiva -> $(jq -c .path "$body")"

code=$(get "/api/build/dependencies/why?name=nao-existe")
[ "$code" = 404 ] || fail "why inexistente devolveu $code (esperado 404)"
jq -e '.title == "Dependency not found" and (.correlationId | length > 0)' "$body" >/dev/null || fail "404 do why inesperado: $(cat "$body")"
code=$(get "/api/build/dependencies/why")
[ "$code" = 400 ] || fail "why sem name devolveu $code (esperado 400)"
jq -e '.title == "Missing parameter"' "$body" >/dev/null || fail "400 do why inesperado: $(cat "$body")"
ok "why -> 404 para desconhecida, 400 sem name"

# --- Peça 4: SBOM CycloneDX (pronto no Spring, à mão no .NET) ------------------------------
code=$(curl -s -o "$sbom" -D "$hdr" -w '%{http_code}' "$BASE_URL/api/build/sbom/application")
[ "$code" = 200 ] || fail "sbom devolveu $code"
grep -qi '^content-type: application/vnd.cyclonedx+json' "$hdr" || fail "sbom com Content-Type errado: $(grep -i '^content-type' "$hdr")"
jq -e '.bomFormat == "CycloneDX" and (.specVersion | startswith("1.")) and (.dependencies | length) > 0' "$sbom" >/dev/null || fail "sbom não é CycloneDX: $(head -c 400 "$sbom")"
jq -e 'all(.components[]; (.purl | startswith("pkg:")) and (.version | length > 0))' "$sbom" >/dev/null || fail "componente sem purl/version no sbom"
jq -e --slurpfile d "$deps" '[.components[] | (if .group then .group + ":" + .name else .name end) + "@" + .version] as $c | all($d[0].items[]; (.name + "@" + .version) as $i | $c | index($i) != null)' "$sbom" >/dev/null || fail "há dependência em execução fora do sbom"
ok "sbom -> CycloneDX $(jq -r .specVersion "$sbom"), $(jq '.components | length' "$sbom") componentes, $(wc -c < "$sbom" | tr -d ' ') bytes"
code=$(get "/api/build/sbom/outro")
[ "$code" = 404 ] || fail "sbom desconhecido devolveu $code (esperado 404)"
ok "sbom desconhecido -> 404"

# --- Peça 5: lock file (pronto no .NET, à mão no Maven) --------------------------------------
code=$(get "/api/build/lock")
[ "$code" = 200 ] || fail "lock devolveu $code: $(cat "$body")"
jq -e --slurpfile d "$deps" '.inSync == true and .drift == [] and .resolved == $d[0].total and .locked >= .resolved' "$body" >/dev/null || fail "o que está rodando difere do lock: $(cat "$body")"
ok "lock -> $(jq -c . "$body")"

# --- CRUD + API key + validação ------------------------------------------------------
payload='{"name":"Teclado","sku":"KB-001","price":199.90,"stock":10}'
post() { curl -s -o "$body" -D "$hdr" -w '%{http_code}' -X POST -H "$ct" -H "X-Api-Key: $API_KEY" -d "$1" "$BASE_URL/api/products"; }
code=$(curl -s -o "$body" -w '%{http_code}' -X POST -H "$ct" -d "$payload" "$BASE_URL/api/products")
[ "$code" = 401 ] || fail "POST sem api key devolveu $code (esperado 401)"
ok "POST sem api key -> 401"

code=$(post '{"name":"","sku":"","price":0,"stock":-1}')
[ "$code" = 400 ] || fail "POST inválido devolveu $code (esperado 400)"
jq -e '.errors.name and .errors.price and .errors.stock' "$body" >/dev/null || fail "400 sem errors camelCase: $(cat "$body")"
ok "POST inválido -> 400 com errors"

code=$(post "$payload")
[ "$code" = 201 ] || fail "POST válido devolveu $code: $(cat "$body")"
grep -qi '^location:' "$hdr" || fail "201 sem header Location"
id=$(jq -r .id "$body")
ok "POST -> 201 (id $id)"

code=$(get "/api/products/$id")
[ "$code" = 200 ] || fail "GET por id devolveu $code"
jq -e '.name == "Teclado" and .stock == 10 and (.createdAt | endswith("Z"))' "$body" >/dev/null || fail "GET com formato inesperado: $(cat "$body")"
grep -q '"price":199.90' "$body" || fail "escala do decimal perdida (esperado 199.90): $(cat "$body")"
ok "GET por id -> 200"

code=$(curl -s -o "$body" -w '%{http_code}' -X PUT -H "$ct" -H "X-Api-Key: $API_KEY" -d '{"name":"Teclado 2","sku":"KB-001","price":149.90,"stock":5}' "$BASE_URL/api/products/$id")
[ "$code" = 200 ] || fail "PUT devolveu $code: $(cat "$body")"
jq -e '.name == "Teclado 2" and .stock == 5' "$body" >/dev/null || fail "PUT inesperado: $(cat "$body")"
ok "PUT -> 200"

code=$(get "/api/products/000000000000000000000000")
[ "$code" = 404 ] || fail "GET inexistente devolveu $code"
jq -e '.status == 404 and .title == "Product not found" and (.correlationId | length > 0)' "$body" >/dev/null || fail "404 não é ProblemDetails: $(cat "$body")"
ok "GET inexistente -> 404"

code=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -H "X-Api-Key: $API_KEY" "$BASE_URL/api/products/$id")
[ "$code" = 204 ] || fail "DELETE devolveu $code"
ok "DELETE -> 204"

# Deixa um produto gravado para o CI mostrar o documento real no Mongo
code=$(post '{"name":"Teclado mecânico","sku":"KB-KEEP","price":199.90,"stock":10}')
[ "$code" = 201 ] || fail "POST do produto mantido devolveu $code: $(cat "$body")"
ok "produto KB-KEEP mantido para inspeção"

# --- Swagger ----------------------------------------------------------------------------
code=$(get "/openapi/v1.json")
[ "$code" = 200 ] || fail "openapi devolveu $code"
jq -e '.paths["/api/products"] and .paths["/api/build/info"] and .paths["/api/build/dependencies"] and .paths["/api/build/dependencies/why"] and .paths["/api/build/lock"] and .components.securitySchemes.ApiKey' "$body" >/dev/null || fail "openapi sem as rotas ou sem esquema ApiKey"
ok "openapi"

code=$(curl -s -L -o /dev/null -w '%{http_code}' "$BASE_URL/swagger")
[ "$code" = 200 ] || fail "swagger ui devolveu $code"
ok "swagger ui"

echo "🎉 smoke test OK em $BASE_URL"
```

## perf/load.js — IDÊNTICO nos dois repos (byte a byte)
```javascript
// k6 - custo de perguntar ao app "de que você é feito?"
// -----------------------------------------------------------------------------
// Script IDÊNTICO nos repos lkd-build-dependencias-5-java e lkd-build-dependencias-5-net.
// Só muda o ambiente (variáveis):
//   BASE_URL    URL do app            (default http://localhost:8080)
//   API_KEY     chave para o setup    (default lkd-demo-key)
//   STACK       nome do arquivo final (default: o "stack" devolvido por /health)
//   RESULTS_DIR pasta do summary JSON (default perf/results)
//
// Dois cenários, um DEPOIS do outro:
//   app  (30s, 50 VUs) produto por id, dependências (10 itens), why e lock: respostas de
//        tamanho parecido nos dois lados. É este que entra na comparação.
//   sbom (10s, 20 req/s) o documento CycloneDX inteiro. O tamanho é MUITO diferente entre
//        as stacks (número de dependências), então ele é medido à parte e não se compara em req/s.
//
// Quem mede o TEMPO DE BUILD é scripts/build-bench.sh. NÃO é benchmark definitivo.
// -----------------------------------------------------------------------------
import http from 'k6/http';
import { check, sleep } from 'k6';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const API_KEY = __ENV.API_KEY || 'lkd-demo-key';
const RESULTS_DIR = (__ENV.RESULTS_DIR || 'perf/results').replace(/\/$/, '');
const PRODUCTS = 50;
const DEPENDENCIES = 10;

export const options = {
  setupTimeout: '120s',
  scenarios: {
    app: {
      executor: 'constant-vus',
      exec: 'app',
      vus: 50,
      duration: '30s',
      gracefulStop: '5s',
    },
    sbom: {
      executor: 'constant-arrival-rate',
      exec: 'sbom',
      startTime: '36s',
      rate: 20,
      timeUnit: '1s',
      duration: '10s',
      preAllocatedVUs: 20,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_reqs{scenario:app}': ['count>0'],
    'http_req_duration{scenario:app}': ['p(95)<500'],
    'http_req_duration{endpoint:get-product}': ['p(95)<500'],
    'http_req_duration{endpoint:dependencies}': ['p(95)<500'],
    'http_req_duration{endpoint:why}': ['p(95)<500'],
    'http_req_duration{endpoint:lock}': ['p(95)<500'],
    'http_req_duration{endpoint:sbom}': ['p(95)<1000'],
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

  const deps = http.get(`${BASE_URL}/api/build/dependencies?limit=${DEPENDENCIES}`, {
    tags: { endpoint: 'setup' },
  });
  if (deps.status !== 200) {
    throw new Error(`Falha ao listar dependências (${deps.status})`);
  }
  return { ids, stack, names: deps.json('items').map((d) => d.name) };
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function app(data) {
  const product = http.get(`${BASE_URL}/api/products/${pick(data.ids)}`, {
    tags: { endpoint: 'get-product', name: 'GET /api/products/{id}' },
  });
  check(product, { 'product 200': (r) => r.status === 200 });

  const deps = http.get(`${BASE_URL}/api/build/dependencies?limit=${DEPENDENCIES}`, {
    tags: { endpoint: 'dependencies', name: 'GET /api/build/dependencies' },
  });
  check(deps, { 'dependencies 200': (r) => r.status === 200 });

  const why = http.get(`${BASE_URL}/api/build/dependencies/why?name=${encodeURIComponent(pick(data.names))}`, {
    tags: { endpoint: 'why', name: 'GET /api/build/dependencies/why' },
  });
  check(why, { 'why 200': (r) => r.status === 200 });

  const lock = http.get(`${BASE_URL}/api/build/lock`, {
    tags: { endpoint: 'lock', name: 'GET /api/build/lock' },
  });
  check(lock, { 'lock in sync': (r) => r.status === 200 && r.json('inSync') === true });
}

export function sbom() {
  const res = http.get(`${BASE_URL}/api/build/sbom/application`, {
    tags: { endpoint: 'sbom', name: 'GET /api/build/sbom/application' },
  });
  check(res, { 'sbom 200': (r) => r.status === 200 });
}

export function handleSummary(data) {
  const stack = __ENV.STACK || (data.setup_data && data.setup_data.stack) || 'unknown';
  return {
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
    [`${RESULTS_DIR}/summary-${stack}.json`]: JSON.stringify(data, null, 2),
  };
}
```

## scripts/build-bench.sh — IDÊNTICO nos dois repos (byte a byte)
```bash
#!/usr/bin/env bash
# Tempo e tamanho do BUILD — IDÊNTICO nos repos -java e -net.
# O que muda entre as stacks (imagem, comandos) está em scripts/build-bench.env.
#
# Uso: ./scripts/build-bench.sh            (3 rodadas; RUNS=1 para uma passada rápida)
# Só precisa de Docker. Tudo roda DENTRO do container do SDK, com o cache de pacotes vazio
# no começo de cada rodada. O download da imagem do SDK não entra na conta.
#
# Fases medidas, em segundos:
#   cold         cache vazio: baixa as dependências e compila
#   clean        apaga os artefatos e recompila (cache de pacotes cheio)
#   noop         roda de novo sem mudar nada
#   incremental  muda UM arquivo-fonte e roda de novo
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck disable=SC1091
. scripts/build-bench.env
RUNS="${RUNS:-3}"
CPUS="${CPUS:-2}"
MEMORY="${MEMORY:-3g}"
OUT="perf/results/build-${BENCH_STACK}.json"
mkdir -p perf/results

# Roda dentro do container. O fonte entra somente leitura e é copiado sem os artefatos locais.
inner='
set -euo pipefail
mkdir -p /work && cd /src
tar --exclude=.git --exclude=target --exclude=bin --exclude=obj -cf - . | tar -xf - -C /work
cd /work
now() { date +%s%N; }
run() { # run <comando>: devolve segundos com 2 casas
  local start end
  start=$(now)
  bash -c "$1" >/tmp/build.log 2>&1 || { tail -60 /tmp/build.log >&2; exit 1; }
  end=$(now)
  awk -v ns=$((end - start)) "BEGIN { printf \"%.2f\", ns / 1e9 }"
}
cold=$(run "$BENCH_BUILD")
bash -c "$BENCH_CLEAN" >/dev/null 2>&1
clean=$(run "$BENCH_BUILD")
noop=$(run "$BENCH_BUILD")
printf "\n// build-bench\n" >> "$BENCH_TOUCH"
incremental=$(run "$BENCH_BUILD")
cache_kb=$(du -sk "$BENCH_CACHE" | cut -f1)
artifact_kb=$(du -sk "$BENCH_ARTIFACT" | cut -f1)
libraries=$(bash -c "$BENCH_LIBRARIES")
printf "{\"cold\":%s,\"clean\":%s,\"noop\":%s,\"incremental\":%s,\"packageCacheKb\":%s,\"artifactKb\":%s,\"libraries\":%s}\n" \
  "$cold" "$clean" "$noop" "$incremental" "$cache_kb" "$artifact_kb" "$libraries"
'

docker pull -q "$BENCH_IMAGE" >/dev/null
results=$(mktemp)
for i in $(seq 1 "$RUNS"); do
  echo "Rodada $i/$RUNS ($BENCH_STACK, $BENCH_IMAGE, $CPUS CPUs, $MEMORY) ..." >&2
  docker run --rm --cpus "$CPUS" --memory "$MEMORY" -v "$PWD":/src:ro \
    -e BENCH_BUILD="$BENCH_BUILD" -e BENCH_CLEAN="$BENCH_CLEAN" -e BENCH_TOUCH="$BENCH_TOUCH" \
    -e BENCH_CACHE="$BENCH_CACHE" -e BENCH_ARTIFACT="$BENCH_ARTIFACT" -e BENCH_LIBRARIES="$BENCH_LIBRARIES" \
    --entrypoint bash "$BENCH_IMAGE" -c "$inner" | tee -a "$results"
done

# Mediana por campo. A imagem final só entra se já existir (docker compose build).
image_bytes=$(docker image inspect -f '{{.Size}}' "$BENCH_RUNTIME_IMAGE" 2>/dev/null || echo null)
jq -s --arg stack "$BENCH_STACK" --arg image "$BENCH_IMAGE" --argjson cpus "$CPUS" --arg memory "$MEMORY" \
  --argjson runtimeImageBytes "$image_bytes" '
  def median: sort | if length % 2 == 1 then .[(length - 1) / 2] else (.[length / 2 - 1] + .[length / 2]) / 2 end;
  . as $runs
  | { stack: $stack, sdkImage: $image, cpus: $cpus, memory: $memory, runs: $runs,
      median: ($runs[0] | keys_unsorted | map(. as $k | { key: $k, value: ($runs | map(.[$k]) | median) }) | from_entries),
      runtimeImageBytes: $runtimeImageBytes }' "$results" > "$OUT"
echo "Resultado em $OUT" >&2
jq -c '{stack, median, runtimeImageBytes}' "$OUT"
```

## Testes
- **core, nos dois:** BFS (direta, transitiva, empate resolvido pela ordem ordinal, ciclo, inexistente) e `LockVerifier` (em dia, versão diferente, ausente, sobra no lock não é drift).
- **api, nos dois** (sem Mongo, repository em memória como no post #4): info; dependencies (ordem, totais, `limit` 0/1/9999, o `core` fora da lista); why (direta, transitiva, 404, 400);
  sbom (content type, toda dependência em `components`, 404); lock em dia; drift detectado com um lock adulterado (unitário no serviço); CRUD, 401, 400; OpenAPI.
- **Java:** `DependencyLockTest` (peça 5). **.NET:** teste de que `packages.lock.json` embutido tem `contentHash` em todo pacote.

## README (CAPRICHADO, pt-BR)
Estrutura dos posts anteriores: badges + links do irmão e do central; o que demonstra; arquitetura (Mermaid dos módulos + Mermaid "do arquivo de dependências ao artefato");
como rodar (curls de todos os endpoints + Swagger); tour "peça → arquivo"; **"Anatomia do arquivo de build"** (o `pom.xml`/`.csproj`+props comentado por blocos); pegadinhas;
lado a lado; pronto x à mão; testes; performance (k6 **e** build-bench, "Resultados" com `_(preenchido após a validação local)_`; no Java, a linha do G1 com link para `posts/04-mapeamento` do central);
estrutura de pastas; licença MIT.

Tabela lado a lado (mínimo): `pom.xml` ↔ `.csproj`; parent/`<pluginManagement>` ↔ `Directory.Build.props`/SDK; BOM/`dependencyManagement` ↔ `Directory.Packages.props` (CPM);
`<modules>` ↔ `.sln`/`ProjectReference`; `groupId:artifactId` ↔ package id; `~/.m2` ↔ `~/.nuget/packages`; `scope=test/provided/runtime/optional` ↔ projeto de teste/`PrivateAssets`/`ExcludeAssets`;
"mais próxima vence" ↔ "menor versão aplicável, a direta vence"; `SNAPSHOT` ↔ sufixo de pré-release; `settings.xml` mirrors ↔ `nuget.config` + source mapping; fases do ciclo de vida ↔ targets do MSBuild;
`dependency:tree` ↔ `dotnet nuget why`/`dotnet list package --include-transitive`; `versions:display-dependency-updates` ↔ `dotnet list package --outdated`; enforcer ↔ NU1605/`global.json`.
Seção curta "O que vem aí": Maven 4 (ainda RC: build POM 4.1.0 separado do consumer POM, `<subprojects>`, packaging `bom`; exige Java 17 para rodar; sem lock file) e, no .NET 10, **package pruning** ligado por padrão
(a Microsoft fala em 70% menos avisos de vulnerabilidade transitiva e restore até 50% mais rápido por projeto), auditoria de transitivas e `dotnet package update --vulnerable`.

## Pegadinhas esperadas
Java:
1. `requireUpperBoundDeps` pode reclamar de versões que o próprio BOM do Boot rebaixa.
2. O `repackage` no `core` quebra o módulo `api` (classes em `BOOT-INF`): o `spring-boot-maven-plugin` só no `api`.
3. `makeAggregateBom` num módulo filho: conferir que o SBOM do `api` tem `metadata.component` = o api e `dependencies` com a raiz. O `core` aparece como componente.
4. O SBOM é gerado em `generate-resources`: em `mvn test` o `core` ainda é uma pasta, não um jar. Use `mvn verify`.
5. Base-path do Actuator igual ao prefixo do controller (`/api/build`): conferir que não há choque de rotas e que `/api/build/sbom/outro` dá 404.
6. Filtragem de recursos do Boot parent usa `@...@`. O `dependencies.lock` não pode ser filtrado.
7. Lições dos posts anteriores: `@MockitoBean`, `@TestBean`, `@ApiResponse` 201/204, springdoc fixo, 429 do Maven Central no `docker build` (re-run do job).
.NET:
1. `DependencyContext.Default` nos testes é o do `testhost`.
2. O lock é por PROJETO; CPM com pinning de transitivas gera entradas `CentralTransitive`.
3. `packages.lock.json` fora do `COPY` do Docker → `--locked-mode` falha.
4. Pacote que o framework já traz é podado (some do grafo) e pode gerar **NU1510** se for referência direta.
5. O SDK reescreve um `packages.lock.json` que encontre no disco mesmo sem a property. Não deixar lock no demo.
6. `packageSourceMapping` + `<clear/>`: todo pacote precisa casar um padrão (`*`).
7. `TreatWarningsAsErrors` + NuGetAudit = build que quebra sozinho num CVE novo. Não ligar; README explica.
8. `AssemblyInformationalVersion` já traz `+sha` com `.git` presente; passar `SourceRevisionId` não pode duplicar.
9. Lições dos posts anteriores: `OpenApiSecuritySchemeReference` com `context.Document`, `[ProducesResponseType]`, `ToListAsync` do driver x .NET 10, STJ com acento sem escape.

## Qualidade
Código em inglês; comentários e README em pt-BR; comentários explicam o porquê e apontam o equivalente na outra stack. Nada fica por preencher além dos resultados de performance.
Nenhum número inventado no README: só os que saírem do CI ou do `build-bench`, com a origem.

## Fontes das versões e novidades (consultadas em 17/12/2026)
- Spring Boot 4.2.0: https://versionlog.com/spring-boot/ e https://ankurm.com/spring-boot-versions/
- springdoc 3.2.1: https://github.com/springdoc/springdoc-openapi/releases
- SBOM no Actuator: https://docs.spring.io/spring-boot/4.2/api/rest/actuator/sbom.html e https://spring.io/blog/2024/05/24/sbom-support-in-spring-boot-3-3/
- cyclonedx-maven-plugin: https://cyclonedx.github.io/cyclonedx-maven-plugin/makeBom-mojo.html
- Maven 4: https://maven.apache.org/docs/4.0.0-rc-7/release-notes.html e https://maven.apache.org/whatsnewinmaven4.html
- maven-lockfile: https://github.com/chains-project/maven-lockfile/
- .NET 10.0.16: https://versionsof.net/core/10.0/10.0.16/ e https://devblogs.microsoft.com/dotnet/dotnet-and-dotnet-framework-december-2026-servicing-updates/
- MongoDB.Driver 3.14.1: https://www.nuget.org/packages/mongodb.driver
- Pruning e auditoria: https://devblogs.microsoft.com/dotnet/nuget-package-pruning-in-dotnet-10/, https://learn.microsoft.com/nuget/release-notes/nuget-7.0 e https://learn.microsoft.com/en-us/dotnet/core/compatibility/sdk/10.0/nugetaudit-transitive-packages
- Lock file do NuGet: https://devblogs.microsoft.com/dotnet/enable-repeatable-package-restores-using-a-lock-file/ e https://learn.microsoft.com/en-my/nuget/reference/errors-and-warnings/nu1004
