# ASP.NET Core vs Spring Boot — a série

![Java 25](https://img.shields.io/badge/Java-25-orange) ![Spring Boot 4](https://img.shields.io/badge/Spring%20Boot-4.1-6DB33F) ![.NET 10](https://img.shields.io/badge/.NET-10-512BD4) ![MongoDB 8](https://img.shields.io/badge/MongoDB-8-47A248) ![Docker](https://img.shields.io/badge/Docker-compose-2496ED)

Passei muitos anos como desenvolvedor .NET e, há um ano, migrei para Java como Tech Lead. Esta série é o meu
caderno de estudo em público: a cada semana pego **um tema** e implemento **a mesma API** nas duas stacks,
lado a lado, para entender como cada uma resolve o problema.

> **Não é uma disputa.** A ideia não é dizer qual é melhor, e sim mostrar o ponto forte de cada uma.
> Quem conhece só um lado sai sabendo como o outro pensa.

## Como a série funciona

- **Dois posts por semana** no LinkedIn (terças e sextas), em formato carrossel.
- **Dois repositórios por post**, com código rodável: `lkd-[tema]-[n]-java` e `lkd-[tema]-[n]-net`.
- **Mesma arquitetura nos dois lados:** MVC + Repository, MongoDB compartilhado, Docker Compose pronto.
- **Mesmo domínio em toda a série** (catálogo de produtos), para você focar no tema e não no negócio.
- **Swagger nos dois lados** (`/swagger`), com a API key configurada no botão Authorize.
- **Mesmo teste de carga (k6)** nos dois lados, com os mesmos limites de CPU e memória.
- **Este repositório** reúne os artigos, os textos dos posts, os carrosséis e um `docker-compose.yml` que sobe as duas APIs ao mesmo tempo, apontando para o mesmo banco.

## Posts

| # | Tema | Java (Spring Boot 4) | .NET (ASP.NET Core 10) | Material |
|---|---|---|---|---|
| 1 | Pipeline de middlewares | [lkd-middlewares-1-java](https://github.com/LeaoSomogyi/lkd-middlewares-1-java) | [lkd-middlewares-1-net](https://github.com/LeaoSomogyi/lkd-middlewares-1-net) | [posts/01-middlewares](posts/01-middlewares) |
| 2 | Injeção de dependência | [lkd-injecao-dependencia-2-java](https://github.com/LeaoSomogyi/lkd-injecao-dependencia-2-java) | [lkd-injecao-dependencia-2-net](https://github.com/LeaoSomogyi/lkd-injecao-dependencia-2-net) | [posts/02-injecao-dependencia](posts/02-injecao-dependencia) |
| 3 | Serialização JSON (Jackson 3 x System.Text.Json) | [lkd-serializacao-json-3-java](https://github.com/LeaoSomogyi/lkd-serializacao-json-3-java) | [lkd-serializacao-json-3-net](https://github.com/LeaoSomogyi/lkd-serializacao-json-3-net) | [posts/03-serializacao-json](posts/03-serializacao-json) |
| 4 | Mapeamento de objetos (MapStruct x AutoMapper x Mapperly) | [lkd-mapeamento-4-java](https://github.com/LeaoSomogyi/lkd-mapeamento-4-java) | [lkd-mapeamento-4-net](https://github.com/LeaoSomogyi/lkd-mapeamento-4-net) | [posts/04-mapeamento](posts/04-mapeamento) |
| 5 | Build e dependências (Maven x NuGet) | [lkd-build-dependencias-5-java](https://github.com/LeaoSomogyi/lkd-build-dependencias-5-java) | [lkd-build-dependencias-5-net](https://github.com/LeaoSomogyi/lkd-build-dependencias-5-net) | [posts/05-build-dependencias](posts/05-build-dependencias) |
| 6 | Validação e tratamento de erros | [lkd-validacao-erros-6-java](https://github.com/LeaoSomogyi/lkd-validacao-erros-6-java) | [lkd-validacao-erros-6-net](https://github.com/LeaoSomogyi/lkd-validacao-erros-6-net) | [posts/06-validacao-erros](posts/06-validacao-erros) |
| 7 | Acesso a dados no MongoDB (Spring Data x MongoDB.Driver) | [lkd-acesso-dados-7-java](https://github.com/LeaoSomogyi/lkd-acesso-dados-7-java) | [lkd-acesso-dados-7-net](https://github.com/LeaoSomogyi/lkd-acesso-dados-7-net) | [posts/07-acesso-dados](posts/07-acesso-dados) |
| 8 | Concorrência (virtual threads x async/await) | [lkd-concorrencia-8-java](https://github.com/LeaoSomogyi/lkd-concorrencia-8-java) | [lkd-concorrencia-8-net](https://github.com/LeaoSomogyi/lkd-concorrencia-8-net) | [posts/08-concorrencia](posts/08-concorrencia) |
| 9 | Autenticação JWT (Spring Security Resource Server x JwtBearer) | [lkd-autenticacao-jwt-9-java](https://github.com/LeaoSomogyi/lkd-autenticacao-jwt-9-java) | [lkd-autenticacao-jwt-9-net](https://github.com/LeaoSomogyi/lkd-autenticacao-jwt-9-net) | [posts/09-autenticacao-jwt](posts/09-autenticacao-jwt) |
| 10 | Autorização (@PreAuthorize x policies e requirements) | `lkd-autorizacao-10-java` _(em breve)_ | `lkd-autorizacao-10-net` _(em breve)_ | `posts/10-autorizacao` |
| 11 | Gestão de usuários (Spring Security + UserDetailsService x ASP.NET Core Identity) | `lkd-identidade-11-java` _(em breve)_ | `lkd-identidade-11-net` _(em breve)_ | `posts/11-identidade` |
| 12 | Testes de integração (Testcontainers x WebApplicationFactory) | `lkd-testes-integracao-12-java` _(em breve)_ | `lkd-testes-integracao-12-net` _(em breve)_ | `posts/12-testes-integracao` |
| 13 | Observabilidade (Micrometer x OpenTelemetry .NET) | `lkd-observabilidade-13-java` _(em breve)_ | `lkd-observabilidade-13-net` _(em breve)_ | `posts/13-observabilidade` |
| 14 | Configuração e perfis (profiles x appsettings.{env}) | `lkd-configuracao-14-java` _(em breve)_ | `lkd-configuracao-14-net` _(em breve)_ | `posts/14-configuracao` |
| 15 | Startup e imagem nativa (GraalVM x Native AOT) | `lkd-imagem-nativa-15-java` _(em breve)_ | `lkd-imagem-nativa-15-net` _(em breve)_ | `posts/15-imagem-nativa` |
| 16 | HTTP clients e resiliência (@HttpExchange + Resilience4j x HttpClientFactory + Polly) | `lkd-http-clients-16-java` _(em breve)_ | `lkd-http-clients-16-net` _(em breve)_ | `posts/16-http-clients` |
| 17 | API Gateway (Spring Cloud Gateway WebFlux e MVC x Ocelot e YARP): rotas pelo nome do serviço no Docker e no Kubernetes | `lkd-api-gateway-17-java` _(em breve)_ | `lkd-api-gateway-17-net` _(em breve)_ | `posts/17-api-gateway` |

## Rodando as duas stacks lado a lado

Pré-requisito: só Docker (com BuildKit, o padrão nas versões atuais).

```bash
git clone https://github.com/LeaoSomogyi/lkd-java-vs-net-posts.git
cd lkd-java-vs-net-posts
docker compose up --build
```

| Serviço | API | Swagger |
|---|---|---|
| Spring Boot 4 | http://localhost:8081 | http://localhost:8081/swagger |
| ASP.NET Core 10 | http://localhost:8082 | http://localhost:8082/swagger |
| MongoDB (banco `lkd`) | mongodb://localhost:27017 | |

No Swagger, clique em **Authorize** e informe `lkd-demo-key` para testar as rotas de escrita.

As duas APIs gravam e leem a **mesma coleção**: crie um produto no Java e leia pelo .NET.

```bash
ID=$(curl -s -X POST http://localhost:8081/api/products \
  -H 'Content-Type: application/json' -H 'X-Api-Key: lkd-demo-key' \
  -d '{"name":"Teclado","sku":"KB-001","price":199.90,"stock":10}' | jq -r .id)

curl -s http://localhost:8082/api/products/$ID | jq
```

Teste de carga, **um lado de cada vez**:

```bash
docker compose --profile perf run --rm k6-java
docker compose --profile perf run --rm k6-net
```

Os resumos ficam em `posts/<post>/perf/results/`.

Para outro post, troque as variáveis:

```bash
POST=injecao-dependencia-2 POST_DIR=02-injecao-dependencia docker compose up --build
```

Do post #9 em diante as APIs validam tokens de um Keycloak, que sobe no profile `auth`:

```bash
POST=autenticacao-jwt-9 POST_DIR=09-autenticacao-jwt docker compose --profile auth up --build
```

## Estrutura

```
lkd-java-vs-net-posts/
├── docker-compose.yml        # mongo + java + net (+ k6 no profile "perf", Keycloak no "auth")
├── keycloak/                 # realm de estudo, do post #9 em diante
├── posts/
│   └── 01-middlewares/
│       ├── README.md         # o artigo completo
│       ├── linkedin.md       # o texto do post
│       ├── carrossel.pdf     # o carrossel publicado
│       └── perf/             # script k6 e resultados
└── orquestracao/             # como cada post é produzido (spec + prompts dos agentes)
```

## Bastidores

Cada post é produzido com ajuda de IA: um orquestrador escreve uma spec comum e dois agentes (um dev Java
e um dev .NET) implementam em paralelo. Depois eu valido tudo na minha máquina antes de publicar.
Os insumos ficam em [`orquestracao/`](orquestracao), abertos para quem quiser entender ou reaproveitar o fluxo.

## Licença

[MIT](LICENSE) © 2026 Leão Somogyi
