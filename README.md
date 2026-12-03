# ASP.NET Core vs Spring Boot — a série

![Java 25](https://img.shields.io/badge/Java-25-orange) ![Spring Boot 4](https://img.shields.io/badge/Spring%20Boot-4.1-6DB33F) ![.NET 10](https://img.shields.io/badge/.NET-10-512BD4) ![MongoDB 8](https://img.shields.io/badge/MongoDB-8-47A248) ![Docker](https://img.shields.io/badge/Docker-compose-2496ED)

Passei muitos anos como desenvolvedor .NET e, há um ano, migrei para Java como Tech Lead. Esta série é o meu
caderno de estudo em público: a cada semana pego **um tema** e implemento **a mesma API** nas duas stacks,
lado a lado, para entender como cada uma resolve o problema.

> **Não é uma disputa.** A ideia não é dizer qual é melhor, e sim mostrar o ponto forte de cada uma.
> Quem conhece só um lado sai sabendo como o outro pensa.

## Como a série funciona

- **Um post por semana** no LinkedIn, em formato carrossel.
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
| 2 | Injeção de dependência | `lkd-injecao-dependencia-2-java` _(em breve)_ | `lkd-injecao-dependencia-2-net` _(em breve)_ | `posts/02-injecao-dependencia` |
| 3 | Serialização JSON (Jackson 3 x System.Text.Json x Newtonsoft) | `lkd-serializacao-json-3-java` _(em breve)_ | `lkd-serializacao-json-3-net` _(em breve)_ | `posts/03-serializacao-json` |
| 4 | Mapeamento de objetos (MapStruct x AutoMapper x Mapperly) | `lkd-mapeamento-4-java` _(em breve)_ | `lkd-mapeamento-4-net` _(em breve)_ | `posts/04-mapeamento` |
| 5 | Build e dependências (Maven x NuGet) | `lkd-build-dependencias-5-java` _(em breve)_ | `lkd-build-dependencias-5-net` _(em breve)_ | `posts/05-build-dependencias` |
| 6 | Validação e tratamento de erros | `lkd-validacao-erros-6-java` _(em breve)_ | `lkd-validacao-erros-6-net` _(em breve)_ | `posts/06-validacao-erros` |
| 7 | Acesso a dados no MongoDB | `lkd-acesso-dados-7-java` _(em breve)_ | `lkd-acesso-dados-7-net` _(em breve)_ | `posts/07-acesso-dados` |
| 8 | Concorrência (virtual threads x async/await) | `lkd-concorrencia-8-java` _(em breve)_ | `lkd-concorrencia-8-net` _(em breve)_ | `posts/08-concorrencia` |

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

## Estrutura

```
lkd-java-vs-net-posts/
├── docker-compose.yml        # mongo + java + net (+ k6 no profile "perf")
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
