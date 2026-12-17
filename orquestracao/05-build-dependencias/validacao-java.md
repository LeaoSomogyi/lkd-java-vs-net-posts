# validacao-java: pontos para validar no primeiro build (lkd-build-dependencias-5-java)

Escrito SEM Maven Central e SEM Docker Hub: nada foi compilado contra o Spring nem testado com JUnit, e nenhum container subiu.
O GitHub estava acessível, então várias dúvidas foram resolvidas **lendo o código-fonte** nas tags exatas: Spring Boot 4.2.0
(parent, BOM, `SbomEndpoint`, `BuildInfoMojo`, jarmode `extract`), `cyclonedx-maven-plugin` 2.9.3, enforcer 3.6.3, springdoc
3.2.1 e swagger-core 3.0.0.

Checagens feitas aqui:
- `javac` (JDK 21, sem classpath, `-proc:none`) em todo o código: só símbolos/pacotes ausentes e `@Override` de supertipos ausentes.
- `core` compilado de verdade; BFS e `LockVerifier` exercitados com um `main` descartável. `LockFile` e `Sbom` também (com
  as anotações do Jackson em stub).
- Os quatro POMs passaram pelo *model builder* do Maven 3.9.11 (validação estrita), com um parent **falso** no lugar do Boot: sem
  problemas; execuções e `<resources>` efetivos como esperado.
- `audit.sh` contra um OSV falso (com achado, sem achado, `--strict`, sem SBOM); `conflito/run.sh` e `reproducible.sh` com um `mvn` falso
  (caminho feliz e caminho de falha). Formatos de saída do enforcer e do `dependency:tree` tirados do código-fonte deles.
- XML, YAML e `bash -n` (inclusive de cada `run:` do CI). `smoke.sh` confere byte a byte com a spec.

## Esperado no 1º ciclo (NÃO é defeito)

`build-test` vermelho **só** pelo `DependencyLockTest` ("api/dependencies.lock não existe..."). `BuildApiTest.whatIsRunningMatchesTheLock`
aparece como *skipped*. O passo "Lock que o CI geraria" imprime o conteúdo entre `-----BEGIN api/dependencies.lock-----` e
`-----END api/dependencies.lock-----`: commitar em **`api/dependencies.lock`** (com as duas linhas de comentário do topo).
O `docker-smoke` roda mesmo assim (`!cancelled()`) e deve parar na peça 5 ("o que está rodando difere do lock"), depois de
validar a imagem, o info, as dependências, o why e o SBOM. `build-bench` fica *skipped*.

## Incertezas (da mais para a menos provável de quebrar)

1. **`requireUpperBoundDeps`: a lista de `<excludes>`.** Prevista lendo os POMs, não rodando: `jackson-databind` e
   `jackson-dataformat-yaml` (swagger-core 3.0.0 pede 3.2.3, o Boot 4.2.0 impõe 3.1.8) e `jackson-annotations` (2.22 x 2.21). Se aparecer
   outro, o build morre em `validate`; mesmo assim o passo do lock roda de novo com `-Denforcer.skip=true` e o ciclo mostra
   testes e lock. Plano B: acrescentar o `<exclude>` com o motivo e ajustar "O enforcer achou três" no README. Conferir no log os três
   `Ignoring requireUpperBoundDeps in ...` (se algum não aparecer, remover o exclude correspondente).
2. **Build reprodutível.** Fontes conhecidas de variação cobertas (jar, build-info, SBOM sem timestamp e com serial
   determinístico). Se diferir, o script mostra a entrada. Plano B: se for o SBOM, comparar os dois arquivos.
3. **Teste do 406** (`askingForTheCycloneDxTypeInTheAcceptHeaderIs406`): deduzido do `RequestPredicateFactory` (o endpoint produz
   `application/octet-stream`). Plano B: remover o teste e a pegadinha 5 do README.
4. **Camada de dependências do Dockerfile**: `mvn package` só com os `pom.xml` e `-Dspring-boot.repackage.skip=true`. Plano B: apagar esse
   `RUN` (o segundo baixa tudo).
5. **`extract --layers`**: pelo código, as quatro pastas são sempre criadas (duas vazias), o SBOM/lock/build-info vão em `META-INF` do
   `app.jar` e o `core` cai na camada `application`. O smoke confere.
6. **`BuildApiTest.directMeansDeclaredInThePom`** fixa as 5 diretas por nome. Se o plugin do SBOM trouxer outra aresta da raiz, ajustar.
7. **SHA-256 no SBOM para todo componente de terceiros** (`LockFile.from` falha com mensagem clara se faltar).
8. **`JsonMapper.readValue(InputStream|byte[], Class)`** do Jackson 3 com records aninhados e `@JsonProperty("bom-ref")`.
9. **`/api/build/health` e `/api/build` → 404** no MockMvc (`noOtherActuatorEndpointIsExposed`).
10. **`demos/conflito`**: baixa plugins e driver 5.5.x do Central (fora do cache na 1ª vez; 429 possível, re-run).
11. **OSV.dev**: formato do `querybatch` de memória da documentação. Informativo (`continue-on-error`), não derruba o CI.
12. **`jar` e `awk` na imagem do Maven** (build-bench): `jar` vem com o JDK. Job não bloqueia.

## README: marcadores _(conferir no CI)_ e de onde tirar

| Marcador | Passo do CI |
|---|---|
| total de pacotes, SBOM (componentes, bytes) | `smoke` (linhas `dependencies ->` e `sbom ->`) |
| caminho do `bson` | não sai no smoke (ele testa o 1º transitivo da lista); usar o curl do README, ou citar o caminho que o smoke imprime |
| `libraries` (jars em `BOOT-INF/lib`) x total | "Resumo do SBOM" (esse número inclui o `core`: subtrair 1) ou o `build-bench` |
| os três `Ignoring requireUpperBoundDeps` | `mvn verify`, módulo api |
| auditoria | "Auditoria de vulnerabilidades" |
| SHA-256 | "Build reprodutível" |
| camadas e imagem | "Tamanho e camadas da imagem" |
| linha do G1 | "Coletor de lixo" |

## Divergências conscientes da spec (lado Java)

- **Dockerfile sem `--mount=type=cache`**: as dependências ficam numa camada própria, invalidada só quando um `pom.xml` muda (par do
  `restore --locked-mode` do .NET). Com o cache mount, copiar os POMs primeiro não teria efeito.
- **`docker-smoke` roda mesmo com o `build-test` vermelho** (`if: !cancelled()`), para economizar ciclos.
- **`dependencies.lock` embutido por uma execução `copy-resources`**, não por `<resource>` (que apagaria os do parent).
- **`scripts/reproducible.sh`** em vez de script embutido no YAML (dá para rodar na máquina).
- **`-Dlock.update=true` também regrava a cópia em `target/classes`**: senão o jar daquele mesmo build sairia com o lock velho.
- `audit.sh` não envia os módulos próprios e remove o `?type=jar` do `purl`.
- `/actuator/health` deixou de existir (só o `sbom` está exposto, em `/api/build`).

## Pontos de PARIDADE para o orquestrador conferir com o .NET

- Ordem das chaves: info `name, version, commit, stack, buildTool, runtime`; dependencies `total, direct, items[{name, version, direct}]`;
  why `name, version, path`; lock `inSync, locked, resolved, drift[{name, locked, resolved}]` (`locked: null` presente quando ausente do lock).
- `limit`: ausente ou vazio (`?limit=`) → 500; `0` e negativos → 1; `9999` → 500; não numérico → 400 padrão da stack com `correlationId`.
- `why`: 404 `Dependency not found` / `Dependency '<X>' was not found.`; 400 `Missing parameter` / `Query parameter 'name' is required.`
  para ausente, vazio e só espaços (sem trim do nome). `core`, o próprio app e nome com outra caixa → 404. `instance` =
  `/api/build/dependencies/why` (sem query string). Item conhecido mas inalcançável a partir da raiz → 404.
- Lista, contagem e relatório do lock calculados uma vez, no startup; a BFS do `why` também (alterado pelo orquestrador, por paridade com o .NET).
- Sem lock embutido o app sobe e responde `inSync: false`, `locked: 0`, tudo em `drift`.
- SBOM: 404 de id desconhecido com corpo vazio e `X-Correlation-Id` presente. `GET /api/build/sbom` (sem id) responde a lista de ids no
  Java (`{"ids":["application"]}`), fora do contrato.
- Testes do core com os mesmos casos e nomes (`DependencyGraphTest`, `LockVerifierTest`).
- Erros do CRUD, 401, correlation id e `/health` (sem `mapper`): iguais ao post #4, sem PATCH.

## O que quebrou no CI (preenchido pelo orquestrador)

**Nada além do lock ausente, que era esperado.** 2 ciclos até o verde, mais 1 só de README.

- **1º ciclo** (https://github.com/LeaoSomogyi/lkd-build-dependencias-5-java/actions/runs/50049463839): vermelho só no `DependencyLockTest` (sem `api/dependencies.lock`) e, por
  consequência, na peça 5 do smoke. Os outros 62 testes rodaram (15 no core, 47 no api, 1 pulado por falta do lock).
  O lock impresso pelo passo "Lock que o CI geraria" foi commitado sem edição.
- **2º ciclo** (https://github.com/LeaoSomogyi/lkd-build-dependencias-5-java/actions/runs/50049909701): verde. 15 + 48 testes, smoke completo, G1 confirmado no log.
- **`main`** (https://github.com/LeaoSomogyi/lkd-build-dependencias-5-java/actions/runs/50051033634): verde.

Confirmado pelo CI (incertezas que NÃO quebraram):
- Os 3 `<exclude>` do `requireUpperBoundDeps` estavam certos: `Ignoring requireUpperBoundDeps in ...` para `jackson-annotations`,
  `jackson-dataformat-yaml` e `jackson-databind`, e nenhum outro conflito.
- `makeAggregateBom` no módulo filho: raiz = `lkd-build-dependencias-5-java`, 83 componentes (82 + core), CycloneDX 1.6, 214.293 bytes.
- `base-path: /api/build` convive com o `BuildController`; `/api/build/sbom/outro` deu 404; `Accept` com o tipo do CycloneDX dá 406.
- SBOM e lock continuam no classpath depois do `extract --layers`. Camadas: `dependencies` 35,4 MB, `application` 139 kB. Imagem: 149 MB.
- Jar reprodutível (mesmo SHA-256 nos dois builds). `audit.sh`: nenhuma vulnerabilidade em 82 pacotes.
- build-bench (1 rodada no runner): cold 18,14 s, clean 7,18, noop 4,80, incremental 5,95; 72 bibliotecas no jar.

Mudança do orquestrador antes do 1º push: a BFS do `why` passou a rodar uma vez, no construtor do `DependencyGraph`, como no
.NET. Calculada a cada requisição de um lado só, ela distorceria o k6.


## Validação local (17/12/2026, Apple M5, Docker 29.9.3)
Só validação local e k6, sem push. Build local das duas imagens, smoke nos dois (8081 e 8082) OK, `load.js` e `smoke.sh` idênticos (`cmp`).
Interop Java↔.NET: JSON igual, exceto `createdAt` (Java `.470Z`, .NET `.47Z`: mesmo instante, zeros finais cortados no .NET).
k6 (5 rodadas/stack, mediana das 2–5): Java 15.756 req/s, p99 64,8 ms; .NET 37.926 req/s, p99 3,0 ms. Resultados em `posts/05-build-dependencias/perf/results/`.
