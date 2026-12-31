# Post #9 — Autenticação JWT (Spring Security Resource Server x JwtBearer)

| | |
|---|---|
| **Java** | [lkd-autenticacao-jwt-9-java](https://github.com/LeaoSomogyi/lkd-autenticacao-jwt-9-java) — Spring Boot 4.2.1 / Spring Security 7.2 |
| **.NET** | [lkd-autenticacao-jwt-9-net](https://github.com/LeaoSomogyi/lkd-autenticacao-jwt-9-net) — ASP.NET Core 10 / JwtBearer |
| **Swagger** | Java: http://localhost:8081/swagger · .NET: http://localhost:8082/swagger (Authorize → `lkd-admin` / `lkd-admin-secret`) |
| **Post** | [linkedin.md](linkedin.md) · carrossel: `carrossel.pdf` (_a produzir_) |
| **Status** | ✅ CI verde (174 testes Java / 226 testes .NET, Docker, Keycloak, Swagger e smoke test) · ⏳ validação local e k6 |

## O problema

Nos posts anteriores, quem conhecia a chave de API podia tudo. Aqui ela sai e entra um **token assinado**: ele diz quem o emitiu, para
qual API, até quando vale e **o que o portador pode fazer** (os *scopes*). A API não cria token nenhum. Quem emite é um servidor de
identidade, o [Keycloak](https://www.keycloak.org/), o mesmo para as duas stacks.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant K as Keycloak
    participant A as API (Java ou .NET)
    C->>K: client_id + client_secret
    K-->>C: token assinado, com os scopes
    C->>A: POST /api/products + Bearer token
    A->>K: chaves públicas (só na primeira vez)
    K-->>A: JWKS
    Note over A: confere assinatura, iss, aud e exp
    Note over A: confere o scope da rota
    A-->>C: 201, ou 401 (quem é você?), ou 403 (você não pode)
```

## Configurar: um endereço no host, dois no Docker

As duas stacks validam o token **só com configuração**. Assinatura, emissor, audiência e validade já vêm conferidos:

```yaml
spring.security.oauth2.resourceserver.jwt:
  issuer-uri: http://localhost:8180/realms/lkd
  audiences: [lkd-api]
```

```json
"Authentication": { "Schemes": { "Bearer": {
  "Authority": "http://localhost:8180/realms/lkd",
  "ValidAudiences": [ "lkd-api" ] } } }
```

> O repo .NET tem mais duas linhas nessa seção: `RequireHttpsMetadata: false`, porque o Keycloak de estudo é http, e `MapInboundClaims: false`,
> para o `sub` não virar uma URL.

No Docker, isso quebra: o token diz `iss = http://localhost:8180/...`, mas de dentro do container `localhost` é o próprio container. São
**dois endereços**, o que se compara e o que se acessa. No Spring, `issuer-uri` + `jwk-set-uri`. No .NET, `ValidIssuer` + `MetadataAddress`.
O documento que o CI leu de dentro da rede mostra os dois:

```json
{ "issuer": "http://localhost:8180/realms/lkd",
  "jwks_uri": "http://keycloak:8080/realms/lkd/protocol/openid-connect/certs" }
```

## Do scope à permissão

O token do cliente `lkd-writer`, como saiu no CI (só os claims que importam):

```json
{ "iss": "http://localhost:8180/realms/lkd", "aud": "lkd-api", "azp": "lkd-writer", "scope": "products:write", "exp": 1798719998 }
```

O Spring lê o `scope`, separa por espaço e cria as permissões. A regra é uma linha:

```java
.requestMatchers(POST, "/api/products").hasAuthority("SCOPE_products:write")
```

O .NET entrega o claim como veio. O caminho que parece óbvio tem uma armadilha:

```csharp
policy.RequireClaim("scope", "products:write");   // funciona... até o cliente ganhar um segundo scope
```

Com `"products:write products:delete"`, a comparação é com o texto inteiro, e **quem tem mais permissão passa a levar 403**. O repo tem um
teste que prova isso, e um helper pequeno que separa os scopes.

## O que um lado tem pronto e o outro precisa codar à mão

| Recurso | Tem pronto | Do outro lado, à mão |
|---|---|---|
| **Scope vira permissão** | **Spring**: `SCOPE_products:write`, sozinho | **.NET**: `ScopeClaims` + uma policy por scope |
| **403 com `error="insufficient_scope"`** (RFC 6750) | **Spring**: `BearerTokenAccessDeniedHandler` | **.NET**: o evento `OnForbidden` escreve o header |
| **Corpo ProblemDetails no 401 e no 403** | **.NET**: `UseStatusCodePages` + `AddProblemDetails` | **Spring**: o erro nasce num filtro, fora do alcance do `@RestControllerAdvice`. São dois handlers à mão |
| **Endereço dos metadados no 401** (RFC 9728) | **Spring**: `resource_metadata` e o endpoint, sem configurar nada | **.NET**: não tem (ficou como diferença) |
| **Token para desenvolver, sem servidor** | **.NET**: `dotnet user-jwts create` | **Spring**: não há equivalente no Boot |
| **Token de mentira nos testes** | **Spring**: `with(jwt())` | **.NET**: gerar um token assinado e trocar a chave no teste |

Nos quatro primeiros, dá para ver a diferença com um `curl`. O header do 403 é idêntico nos dois lados, caractere por caractere:

```
WWW-Authenticate: Bearer error="insufficient_scope", error_description="The request requires higher privileges than provided by the access token.", error_uri="https://tools.ietf.org/html/rfc6750#section-3.1"
```

## O mesmo token ruim, duas respostas

`GET /api/products` é público. E se alguém mandar um token inválido nele?

| | Sem token | Com token inválido |
|---|---|---|
| Spring Boot | 200 | **401** |
| ASP.NET Core | 200 | **200** |

O filtro do Spring Security confere **todo token que aparece**, antes de saber qual é a rota. O .NET também confere, mas só anota a falha:
quem decide é a rota, e ela aceita anônimos. Nenhum dos dois está errado. Mas um front que manda um token vencido em toda chamada vê a
página pública quebrar num e funcionar no outro.

## Os padrões que não combinam

| | Spring | .NET | Nos repos |
|---|---|---|---|
| Tolerância depois do vencimento | 60 segundos | **5 minutos** | 60 s nos dois |
| Token **sem** `exp` | **aceito** | recusado | padrão de cada um |
| Keycloak fora do ar, sem chaves em cache | **500** | 401 | 401 nos dois |
| Algoritmos aceitos | só RS256, com `jwk-set-uri` | o que a chave suportar | só RS256 |

Ou seja: no .NET, um token vencido há 3 minutos ainda entra. No Spring, um token sem data de validade nunca vence. O Keycloak sempre põe o
`exp`; se o seu emissor não garante, exija.

## Pegadinhas

1. **Sem `audiences`, no Spring, entra qualquer token do mesmo Keycloak**, inclusive o emitido para outra API.
2. **Trocar o scope no payload não adianta**: a assinatura deixa de conferir. O smoke test faz esse ataque nos dois lados e leva 401.
3. **No .NET, a mensagem da audiência errada engana**: `The audience '(null)' is invalid`, mesmo com `aud` no token. A biblioteca oculta o valor.
4. **No .NET, a política padrão pega até rota que não existe**: sem token, `/api/nada` é 401, e o Swagger também, se vier depois do `UseAuthorization`.
5. **No Spring, `getAuthorities()` traz um `FACTOR_BEARER`** que não é scope: novidade do Spring Security 7.
6. **No .NET, `sub` some** com o mapeamento padrão: vira `http://schemas.xmlsoap.org/.../nameidentifier`.
7. **Rotação de chaves**: com uma chave nova, o Spring a busca na mesma requisição. No .NET a busca é em segundo plano, e a primeira leva 401.

## Pontos fortes de cada lado

**Spring Security**
- Do scope à regra da rota sem código no meio, com todas as permissões numa tabela só.
- Segue as RFCs de ponta a ponta, inclusive a descoberta por metadados.
- Testar uma regra é declarar o scope: `with(jwt())`.

**ASP.NET Core**
- O corpo do erro já sai no padrão da API, venha de onde vier.
- A regra fica em cima da action, e a rota decide se um token ruim importa.
- `dotnet user-jwts` dá um token de desenvolvimento sem subir nada.

## Performance

Um cenário de 30 s com 50 usuários, 2 CPUs e 1 GB por app. Cada volta faz quatro chamadas: uma pública sem token (`anon`, a linha de base,
que vai ao Mongo), uma com token válido (`me`, sem Mongo), uma barrada no scope (`forbidden`) e uma com o token adulterado (`forged`).
O Keycloak só entrega os tokens no começo. O que se mede é a API conferindo a assinatura, com as chaves já em cache.

| Stack | req/s | anon p50 / p95 / p99 | me p50 / p95 / p99 | forbidden p50 / p95 / p99 | forged p50 / p95 / p99 |
|---|---|---|---|---|---|
| Spring Boot 4 | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ |
| ASP.NET Core 10 | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ | _a preencher_ |

> **Ressalva:** `anon` consulta o banco e `me` não. A diferença entre os dois não é, sozinha, o custo do token.

## Como reproduzir

```bash
# na raiz deste repositório
docker compose down -v
export POST=autenticacao-jwt-9 POST_DIR=09-autenticacao-jwt
docker compose --profile auth up --build -d

# o token vem do Keycloak; as duas APIs aceitam o mesmo
TOKEN=$(curl -s -X POST http://localhost:8180/realms/lkd/protocol/openid-connect/token \
  -d grant_type=client_credentials -d client_id=lkd-writer -d client_secret=lkd-writer-secret | jq -r .access_token)
for p in 8081 8082; do curl -s http://localhost:$p/api/auth/me -H "Authorization: Bearer $TOKEN" | jq; done

# o mesmo token ruim numa rota pública: 401 no Java, 200 no .NET
for p in 8081 8082; do curl -s -o /dev/null -w '%{http_code}\n' http://localhost:$p/api/products -H 'Authorization: Bearer lixo'; done

# carga, um lado de cada vez
docker compose --profile auth --profile perf run --rm --no-deps k6-java
docker compose --profile auth --profile perf run --rm --no-deps k6-net
```

**Os segredos do realm são públicos e só servem para estudo.**

## Fontes

- Código-fonte nas versões usadas: [Spring Security 7.2.1](https://github.com/spring-projects/spring-security/tree/7.2.1), [Spring Boot 4.2.1](https://github.com/spring-projects/spring-boot/tree/v4.2.1), [ASP.NET Core 10.0.16](https://github.com/dotnet/aspnetcore/tree/v10.0.16), [IdentityModel 8.19.2](https://github.com/AzureAD/azure-activedirectory-identitymodel-extensions-for-dotnet/tree/8.19.2), [Keycloak 26.8.4](https://github.com/keycloak/keycloak/tree/26.8.4)
- [Spring Security: metadados do recurso protegido](https://docs.spring.io/spring-security/reference/7.2/servlet/oauth2/resource-server/protected-resource-metadata.html)
- [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750) (Bearer e `WWW-Authenticate`) e [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728.html) (metadados do recurso protegido)
- [Keycloak 26.8.4](https://www.keycloak.org/2026/12/keycloak-2684-released) e [hostname no Keycloak](https://www.keycloak.org/server/hostname)
