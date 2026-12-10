---
name: lkd-post
description: Produz ou valida um post da série lkd (ASP.NET Core vs Spring Boot). Use quando o Leão pedir para implementar, validar ou finalizar um post, ex. "/lkd-post 02-injecao-dependencia" ou "valida o post 1".
---

# Fluxo de um post da série lkd

Argumento: a pasta do post, ex. `02-injecao-dependencia` (número com 2 dígitos + tema). Daí saem:
`<tema>` = parte depois do número, `<n>` = número sem zero à esquerda, repos `lkd-<tema>-<n>-java` / `-net`.

## 0. Pré-checagem (pare e avise se faltar algo)
- `java -version` (25), `mvn -v`, `dotnet --list-sdks` (10.x), `docker info`, `gh auth status`, `jq --version`, `k6 version` (opcional: dá pra rodar o k6 pelo Docker).
- `orquestracao/<pasta>/spec.md` existe neste repo (`git pull` antes). Se não existir, peça ao Leão para gerar a spec no chat do Claude.

## 1. Repositórios
- Se os repos ainda não existem: `gh repo create LeaoSomogyi/<repo> --public -d "<descrição>"` e clone como irmão deste repo (`..`).
- Se existem: clone ou `git pull`. Trabalhe na branch `feat/<tema>`.

## 2. Implementação em paralelo
Dispare os agentes **dev-java** e **dev-net** em paralelo, cada um com: caminho da spec, caminho do repo, número/tema do post.
Quando o primeiro terminar, compare a resposta dele com a spec e mande ao outro os pontos de paridade (textos de erro, formatos de header, nomes de steps, `load.js` byte a byte igual).

## 3. Revisão de paridade (você, orquestrador)
- `cmp` dos dois `perf/load.js` e dos dois `scripts/smoke.sh` (precisam ser idênticos).
- Suba os DOIS apps contra o MESMO Mongo usando o `docker-compose.yml` deste repo com build local:
  crie um override temporário apontando `build.context` para `../<repo>` e rode o smoke nos dois (`:8081` e `:8082`).
- Teste de interoperabilidade: crie um produto pelo Java e leia pelo .NET, e vice-versa. Os JSONs devem bater.

## 4. Performance
- 5 rodadas por stack, alternando a ordem (Java, .NET, .NET, Java...), um app de cada vez, `docker compose down -v` entre rodadas.
- A rodada 1 de cada stack é warmup e não entra na conta.
- Salve TODAS as rodadas: `posts/<pasta>/perf/results/summary-<stack>-run<N>.json`.
- Preencha a tabela de performance em `posts/<pasta>/README.md` com a **mediana das rodadas 2 a 5** (req/s, p50, p95, p99) e a variação (mín–máx) do req/s e do p99, com data, máquina (`sysctl -n machdep.cpu.brand_string` no Mac) e versões.
- Atualize **sempre** o `README.md` dos DOIS repos de código, na seção de performance ("Resultados"): tabela de rodada fria e rodada quente (mesmo container, `down -v` antes da fria) e a mediana usada no artigo, com data, máquina e versões. Confira também se a seção de testes do README continua batendo com o que existe no repo.

## 5. Push
- Push das branches `feat/<tema>` (incluindo o README atualizado); espere o CI do GitHub Actions ficar verde (`gh run watch`).
- Merge na `main` (`gh pr create --fill && gh pr merge --squash`).
- Commit neste repo com `orquestracao/<pasta>/validacao-*.md` e os resultados de performance.

## 6. Entrega ao Leão
Resumo curto: o que foi implementado, o que quebrou e foi corrigido, números do k6 e as 3 descobertas mais interessantes para o post.
O carrossel e o texto do LinkedIn são feitos no chat do Claude, que lê este repositório.
