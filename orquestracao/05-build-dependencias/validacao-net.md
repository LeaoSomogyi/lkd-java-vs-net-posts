# validacao-net: post #5, build e dependências (lkd-build-dependencias-5-net)

Escrito SEM .NET SDK, NuGet ou Docker Hub: **nada foi compilado nem testado aqui**. Build, testes, Docker e smoke rodam no
GitHub Actions. O que deu para validar localmente: XML, JSON e YAML por parser, `bash -n` em todos os scripts e em cada
`run:` do CI, links e âncoras do README, e `smoke.sh`/`load.js`/`build-bench.sh` iguais aos blocos da spec.

**Compensação:** o GitHub estava acessível. Li o código-fonte do NuGet.Client (`release/7.9.x`, a linha do SDK 10.0.405),
do SDK (`v10.0.405`), do runtime e do arcade (`release/10.0`), do aspnetcore (`v10.0.16`) e do driver (`v3.14.1`).

## Conferido no código-fonte (não é mais incerteza)

- **`--locked-mode` sem `packages.lock.json` NÃO falha**: `EvaluatePackagesLockFileAsync` só valida se o arquivo existe;
  sem ele, o NuGet gera um. O `NU1004` é só para lock diferente. Por isso o passo do CI confere os três arquivos antes, e o
  Dockerfile cita cada lock no `COPY` (a ausência derruba o `docker build` no `COPY`, não no restore).
- **`DependencyContext.Load` mescla o `.deps.json` do framework compartilhado** (`DependencyContextLoader.Load`), mesmo para
  um assembly que não é o de entrada. A library do framework tem `Type == "package"` e hash vazio
  (`GenerateSharedFrameworkDepsFile`, no arcade). Só com o filtro da spec (`Type == "package"`) haveria drift falso e o
  smoke falharia. Filtro adicional: alcançável a partir da raiz.
- **Formato do lock**: chave `net10.0`, `"version": 2` com CPM. O projeto aparece em minúsculas e sem `resolved`. Projeto
  sem pacotes (Core) também ganha arquivo. A versão 3 do formato só aparece com TFMs duplicados.
- **Hash**: `contentHash` do lock e hash do `.deps.json` saem do mesmo campo (`Sha512` do assets); no `.deps.json` ganha o
  prefixo `sha512-`.
- **Runner x Docker**: `sdk:10.0` é o 10.0.405, igual ao último SDK 10.0. A poda usa o patch 32767, então um patch diferente
  do SDK não muda o lock.
- `Microsoft.Extensions.DependencyModel` **não** está no framework compartilhado: sem `NU1510`.
- As tags `v10.0.16` (aspnetcore) e `v3.13.0`/`v3.14.1` (driver) existem. Não consegui ver o nuget.org.
- `dotnet list package` faz um restore antes de listar (SDK 10). Com os locks no disco, o modo travado do CI não atrapalha.

## Incertezas (da mais para a menos provável de quebrar)

1. **1º ciclo falha por definição** (sem locks): o passo "Restore travado" fica vermelho e o `docker-smoke` é pulado. Build,
   testes, conflito e reprodutibilidade devem passar no mesmo ciclo, com os locks regenerados no disco. Ação: commitar os
   TRÊS arquivos impressos entre BEGIN/END (Core, Api, Tests). Há uma linha em branco extra antes do END que não faz parte
   do arquivo (inofensiva se entrar).
2. **`Items_are_exactly_the_packages_of_the_deps_json_file`**: exige que todo pacote do `.deps.json` seja alcançável a partir
   da raiz. Se o SDK cortar um metapacote do meio, sobra um órfão. Plano B: em `RuntimeInventory`, trocar a regra por
   `Type != "package" || Hash não vazio`.
3. **Conflito**: `run.sh` procura `error NU1605` na saída e `"MongoDB.Bson/3.13.0"` no `project.assets.json`. Se a mensagem
   mudar, o script imprime o log inteiro.
4. **Reprodutibilidade**: `dotnet clean` + `--no-incremental`, sem apagar `obj/`. Se os hashes diferirem, comparar com
   `ContinuousIntegrationBuild` desligado.
5. **`Direct_dependencies_are_the_PackageReferences_of_the_api`**: espera exatamente 4 diretas. Plano B: `Assert.Contains`.
6. **Versões 10.0.16 no nuget.org** (plano B da spec: 10.0.15 nas três linhas do `Directory.Packages.props`, e locks novos).
7. **Chave `limit` em `errors`** no 400 de `?limit=abc`, e o `commit` com 40 caracteres hexadecimais no runner.
8. **Registros privados aninhados no SBOM** serializados por reflexão pelo System.Text.Json. Plano B: `internal`.
9. **Imagem `sdk:10.0` no build-bench** precisa de `tar`, `awk` e `du`. O job não bloqueia.

## Divergências conscientes da spec

- Filtro de "alcançável a partir da raiz" além de `Type == "package"` (motivo acima).
- A peça 8 usa `dotnet clean` + `--no-incremental` em vez de apagar `bin/obj`: recompila tudo do mesmo jeito.
- O resultado do lock é calculado uma vez, na criação do `DependencyService`. O caminho do `why` também sai de uma BFS única.
- Log de startup com a identidade do build, e um WARNING se o lock estiver fora de sincronia (não pedido).
- `.gitattributes` com `eol=lf`: o lock vai dentro da dll, e CRLF mudaria o SHA-256 dela.
- CI: passos extras `dotnet nuget why` (informativo) e "Dependências em execução" (lista real, para o README e o artigo).
- README: `_(conferir no CI)_` em 3 pontos (auditoria e os 2 hashes).

## Paridade com o Java (o orquestrador confere)

- `/api/build/info`, nesta ordem: `name`, `version`, `commit`, `stack`, `buildTool`, `runtime`.
- `/dependencies`: `total`, `direct`, `items[name, version, direct]`. `limit` ausente ou vazio → 500; `0` e negativo → 1;
  9999 → 500; `abc` → 400 de validação. `total` e `direct` não mudam com o `limit`.
- `/why`: `name`, `version`, `path`. Sem `name`, vazio ou só espaços → 400. Core, o próprio app ou outra caixa → 404.
- `/lock`: `inSync`, `locked`, `resolved`, `drift[name, locked, resolved]`, com `locked: null` escrito. Drift em ordem ordinal.
- 400/404 do `why`: `application/problem+json`, `instance` sem a query string, `correlationId`; sem `errors`.
- `/sbom/outro` → 404 ProblemDetails (`Not Found`); corpo livre pela spec.

## O que quebrou no CI (preenchido pelo orquestrador)

**Nada além dos locks ausentes, que era esperado.** 2 ciclos até o verde, mais 1 só de README.

- **1º ciclo** (https://github.com/LeaoSomogyi/lkd-build-dependencias-5-net/actions/runs/50049467065): vermelho só no "Restore travado" (faltavam os 3 `packages.lock.json`). Com os
  locks gerados no próprio ciclo, build, 74 testes, conflito, auditoria e reprodutibilidade já passaram.
- **2º ciclo** (https://github.com/LeaoSomogyi/lkd-build-dependencias-5-net/actions/runs/50049914131): verde, com smoke completo.
- **`main`** (https://github.com/LeaoSomogyi/lkd-build-dependencias-5-net/actions/runs/50051039628): verde.

Confirmado pelo CI (incertezas que NÃO quebraram):
- As versões 10.0.16 existem no nuget.org; runtime em execução: `.NET 10.0.16`.
- O lock gerado no runner serviu para o `restore --locked-mode` só da API dentro do Docker.
- `total` 10, `direct` 4; os itens batem com o `.deps.json`; SBOM com 11 componentes (10 + core), 4.754 bytes. Imagem: 101 MB.
- `error NU1605` com o texto esperado pelo `demos/conflito/run.sh`; com `-p:Estrito=false`, resolve `MongoDB.Bson/3.13.0`.
- Mesmo SHA-256 nas duas compilações. Nenhum pacote vulnerável nos 3 projetos.
- build-bench (1 rodada no runner): cold 7,30 s, clean 3,28, noop 1,93, incremental 2,01.

**Prova extra, para a afirmação que vai no post** (https://github.com/LeaoSomogyi/lkd-build-dependencias-5-net/actions/runs/50051473766, branch temporário `ci/prova-lock`; o ambiente recusou apagá-lo com 403: `git push origin --delete ci/prova-lock`): com os locks
removidos, `dotnet restore --locked-mode` saiu com **exit 0 e criou o arquivo**; trocando o `MongoDB.Driver` para 3.14.0, saiu com
exit 1 e NU1004.

