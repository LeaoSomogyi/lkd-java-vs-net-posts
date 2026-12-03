# lkd-java-vs-net-posts — instruções para o Claude Code

Este repositório é o hub da série "ASP.NET Core vs Spring Boot" do Leão Somogyi (LinkedIn).
Cada post tem dois repositórios de código irmãos e uma pasta aqui.

## Convenções que nunca mudam
- Repos de código: `lkd-<tema>-<n>-java` e `lkd-<tema>-<n>-net`, públicos, em github.com/LeaoSomogyi.
- Ficam clonados como **irmãos** deste repo (ex.: `~/Projects/lkd-middlewares-1-java`).
- Java 25 + Spring Boot 4 (Spring MVC, Maven) | .NET 10 + ASP.NET Core MVC com Controllers (SEM Minimal API).
- MVC + Repository, MongoDB compartilhado (banco `lkd`, coleção `products`), Docker Compose, mesmo `perf/load.js` (k6) e mesmo `scripts/smoke.sh` nos dois lados.
- Swagger/OpenAPI obrigatório nos dois lados: UI em `/swagger`, JSON em `/openapi/v1.json`, esquema ApiKey (ver `orquestracao/_padrao/swagger.md`).
- READMEs em pt-BR, caprichados (estrutura em `orquestracao/01-middlewares/spec.md`, seção README).
- Objetivo da série: mostrar o ponto forte de cada stack, nunca eleger vencedor.

## Onde está cada coisa
- `orquestracao/<NN-tema>/spec.md` — o contrato do post (escrito no chat do Claude, toda segunda).
- `orquestracao/<NN-tema>/validacao-*.md` — incertezas e o que foi corrigido no build.
- `posts/<NN-tema>/` — artigo (`README.md`), texto do LinkedIn (`linkedin.md`), carrossel e `perf/results/`.
- `.claude/agents/` — os agentes dev-java e dev-net. `.claude/skills/lkd-post/` — o fluxo completo.

## Git
- Commits em pt-BR. Trabalhe em branch `feat/<tema>` nos repos de código; só faça merge na `main` com CI verde.
- Nunca publique nada no LinkedIn: isso é sempre o Leão.
