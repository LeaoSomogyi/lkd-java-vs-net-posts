# Spec compartilhada — Post #9: Autenticação JWT (Spring Security Resource Server x JwtBearer)

Série: "ASP.NET Core vs Spring Boot" (LinkedIn) do Leão Somogyi (GitHub: LeaoSomogyi).
Objetivo: NÃO dizer qual é melhor, e sim mostrar os pontos fortes de cada stack. Os dois repos implementam
EXATAMENTE o mesmo contrato HTTP e aceitam EXATAMENTE os mesmos tokens. Onde a stack se comporta diferente
**de propósito** (é o conteúdo do post), a spec diz isso explicitamente.

Repos (já criados, privados e vazios em 27/12/2026; o Leão torna públicos no dia da publicação):
- `lkd-autenticacao-jwt-9-java` → Java 25, **Spring Boot 4.2.x** (Spring MVC, NÃO WebFlux), Maven, **Spring Security 7 OAuth2 Resource Server** (JWT)
- `lkd-autenticacao-jwt-9-net` → .NET 10, ASP.NET Core MVC com Controllers (SEM Minimal API), **`Microsoft.AspNetCore.Authentication.JwtBearer`**

Escrita em 27/12/2026, no chat, antes da produção de quinta (31/12, 8h38). Publicação prevista: **sexta, 01/01/2027** (Ano Novo:
o Leão decide o dia, como fez no #7 no Natal). A rotina reaproveita este arquivo: só confere versões e complementa o que faltar,
preservando o que está aqui.

> **Conferência da rotina (31/12/2026), contra o código-fonte das tags exatas** (Boot 4.2.1, Spring Security 7.2.1, aspnetcore 10.0.16, Keycloak 26.8.4).
> O que mudou na spec: (a) o 401 do Spring Security 7 **sempre** leva `resource_metadata="..."` (RFC 9728): o `WWW-Authenticate` sem token não é `Bearer` puro no Java
> (diferença conhecida 4, smoke por stack); (b) o Swagger UI do .NET tem de vir **antes** do `UseAuthorization`; (c) 404 de rota e 405 sem token dão **401 nos dois**;
> (d) Keycloak fora do ar = **500 no Spring** por padrão, 401 no .NET: alinhar no Java; (e) o `FACTOR_BEARER` entre as authorities; (f) smoke com espera do `/health` e
> `base64` sem `-w0` (macOS); (g) `keycloak/lkd-realm.json` e `perf/load.js` prontos no repo central: copiar, não reescrever.

> **Input do Leão (27/12/2026):** "Sobre a parte do jwt a ideia é mostrar como configurar, gerar o token, middlewares de validacao dos
> scopes e tal". Ele aprovou o resumo da prévia da semana: config (`issuer-uri` no Spring x `Authority` no `AddJwtBearer`), scopes que
> viram authorities sozinhos no Spring x claim `scope` separado à mão no .NET, 401 x 403 e o header `WWW-Authenticate` nos dois.
> Daí as três frentes do post: **configurar** (peça 1), **gerar o token** (peça 2) e **onde e como os scopes são validados** (peças 3 e 4).

**Fronteira com os próximos posts (não invadir):** #10 Autorização (`@PreAuthorize`, method security, requirements e handlers, autorização
por recurso) e #11 Gestão de usuários (login, senha, `UserDetailsService` x ASP.NET Core Identity). Aqui a regra de scope fica **na rota**
(Spring: `requestMatchers` no `SecurityFilterChain`; .NET: policy nomeada no `[Authorize]`), e o token vem de um **servidor de identidade**
(Keycloak), não de um endpoint de login da API. O README cita os dois próximos posts em uma linha onde o assunto encosta.

Base de código: partir dos repos do **post #7** (`../lkd-acesso-dados-7-<stack>`, com ProblemDetails, correlation id, G1 no container Java,
paginação, `version` e auditoria) e REMOVER: busca (`/search`), `by-sku`, `low-stock`, `stats`, `stock-movements` e **a chave de API inteira**
(interceptor / authorization filter `[RequireApiKey]`, `app.api-key`/`App:ApiKey`, esquema `ApiKey` do Swagger): o JWT substitui a chave.
Manter o documento do #7 (com `updatedAt` e `version`) para o volume do compose central continuar legível. Do **post #8** trazer só o que a
spec/validação do #8 marcar como padrão da série daqui para frente (se marcar algo); o resto do #8 não entra.

## Versões (pin; a rotina confere na web no dia e atualiza se houver patch novo)

| Item | Versão | Observação |
|---|---|---|
| Spring Boot (parent) | **4.2.x** (4.2.1 validada no #7) | traz Spring Security 7.x |
| **spring-boot-starter-security-oauth2-resource-server** | gerenciado pelo Boot | nome do Boot 4 (o antigo `spring-boot-starter-oauth2-resource-server` ficou como alias depreciado). Teste: **`spring-boot-starter-security-oauth2-resource-server-test`** (existe no Boot 4.2.1; traz o `spring-security-test`, que tem o `jwt()`) |
| springdoc-openapi-starter-webmvc-ui | **3.3.1** | validada no #7 |
| .NET SDK / runtime | 10.0.x (runtime **10.0.16**) | |
| **Microsoft.AspNetCore.Authentication.JwtBearer** | **10.0.16** | mesma versão do runtime; traz `Microsoft.IdentityModel.JsonWebTokens` (usado nos testes para gerar token) |
| Microsoft.AspNetCore.OpenApi / Mvc.Testing | **10.0.16** | |
| MongoDB.Driver | **3.14.2** | |
| Swashbuckle.AspNetCore.SwaggerUI | **11.0.1** | só a UI |
| **Keycloak** (`quay.io/keycloak/keycloak`) | **26.8.4** (21/12/2026) | tag exata; **nunca `latest`** |
| xunit / runner / Test.Sdk | 2.9.3 / 3.1.4 / 17.14.1 | |
| GitHub Actions | `checkout@v5`, `setup-java@v5`, `setup-dotnet@v5` | |
| ~~Spring Authorization Server~~ / ~~Duende IdentityServer~~ / ~~OpenIddict~~ | **NÃO usar** | o emissor é o Keycloak, comum aos dois lados. README cita em uma linha que cada stack tem o seu servidor de autorização, se a pessoa quiser emitir token na própria app |
| ~~Microsoft.Identity.Web~~ | **NÃO usar** | é voltado ao Entra ID; tem `RequireScope`/`[RequiredScope]` prontos. README -net cita como "o pronto que existe, mas amarrado ao Entra" |

## O tema em uma frase
As duas stacks validam um JWT de um emissor OIDC **só com configuração** (Spring: `issuer-uri`; .NET: `Authority`) e devolvem 401 com o
`WWW-Authenticate: Bearer` da RFC 6750 sem você escrever nada. A diferença está no **depois**: o **Spring** transforma o claim `scope` em
permissões (`SCOPE_products:write`) e já responde o 403 com `error="insufficient_scope"`; o **.NET** entrega o claim cru (uma string com os
scopes separados por espaço) e pede código para separar o scope e para sinalizar o 403, mas já preenche o corpo de 401/403 com
ProblemDetails, que no Spring é à mão (a segurança roda num filtro, antes do `@ControllerAdvice`).

As peças (cada uma visível num endpoint, num teste ou no CI):
1. **Configurar** o resource server: emissor, audiência, algoritmo, tolerância de relógio; e por que no Docker são **dois endereços** (peça 1).
2. **Gerar o token**: client credentials no Keycloak (curl, Swagger, smoke, k6) e **em código, nos testes**: `NimbusJwtEncoder` x `JsonWebTokenHandler`, e o
   `jwt()` pronto do `spring-security-test` (peça 2).
3. **Onde a validação roda** (o "middleware"): `BearerTokenAuthenticationFilter` + `AuthorizationFilter` no Spring x `UseAuthentication` + `UseAuthorization` no .NET (peça 3).
4. **Scopes → permissão por rota**: `hasAuthority("SCOPE_...")` x policy nomeada com o scope separado à mão (peça 4).
5. **401 x 403**: `WWW-Authenticate` (RFC 6750) e ProblemDetails (RFC 9457) nos dois (peça 5).
6. **`GET /api/auth/me`**: o que cada API leu do token (peça 6).

### Item obrigatório da série: "o que um lado tem pronto e o outro precisa codar à mão" (nos DOIS sentidos)

| Recurso | Tem pronto | No outro lado, à mão | Onde fica observável |
|---|---|---|---|
| **Scope do token → permissão** | **Spring**: `JwtGrantedAuthoritiesConverter` lê `scope` (ou `scp`), separa por espaço e cria `SCOPE_products:write`; a regra é `hasAuthority("SCOPE_products:write")` | **.NET**: o claim chega como UMA string (`"products:write products:delete"`). `RequireClaim("scope", "products:write")` **não funciona** (compara a string inteira). `ScopeClaims.Has(user, scope)` (~15 linhas: lê `scope` e `scp`, separa por espaço) + `RequireAssertion` em cada policy | `/api/auth/me` devolve a MESMA lista `scopes` nos dois; teste no .NET que prova que o `RequireClaim` falha com dois scopes |
| **403 com `WWW-Authenticate: Bearer error="insufficient_scope"`** (RFC 6750 §3.1) | **Spring**: `BearerTokenAccessDeniedHandler` | **.NET**: o JwtBearer só põe header no 401. `JwtBearerEvents.OnForbidden` escreve o MESMO header, texto idêntico ao do Spring | smoke compara o header do 403 **byte a byte** |
| **ProblemDetails no corpo do 401 e do 403** | **.NET**: o `UseStatusCodePages()` + `AddProblemDetails()` do post 6 preenchem a resposta vazia do challenge/forbid; o `CustomizeProblemDetails` põe `detail` e `correlationId` | **Spring**: o 401/403 nasce no filtro de segurança, fora do `DispatcherServlet`, então o `ResponseEntityExceptionHandler` não vê. `ProblemDetailsAuthenticationEntryPoint` e `ProblemDetailsAccessDeniedHandler` **delegam** para os do Bearer (para manter o header) e escrevem o `ProblemDetail` | smoke: `application/problem+json`, `title`, `detail`, `correlationId` iguais |
| **Token de desenvolvimento sem servidor** | **.NET**: `dotnet user-jwts create --scope products:write` (CLI do SDK, chave guardada no user-secrets) | **Spring**: não há equivalente no Boot (o Spring Authorization Server é um servidor completo). Só citar; neste repo os dois usam o Keycloak | README (as duas seções "Como gerar o token") |
| **Token pronto nos testes** | **Spring**: `mockMvc.perform(post(...).with(jwt().authorities(new SimpleGrantedAuthority("SCOPE_products:write"))))`, sem assinatura nem servidor | **.NET**: não existe `WithJwt` no `Mvc.Testing`: o teste gera um token **assinado** (`JsonWebTokenHandler` + chave RSA de teste) e o `WebApplicationFactory` troca a configuração do JwtBearer | testes dos dois (ver "Testes"); o Java também tem o teste com token assinado, para comparar |
| **Só RS256 aceito** | **Spring**: o `NimbusJwtDecoder` montado a partir do JWKS aceita só `RS256` por padrão | **.NET**: aceita o algoritmo que a chave permitir. À mão: `ValidAlgorithms = [RS256]` | teste com token HS256 → 401 nos dois |

README: **"O que o .NET não tem pronto (e tudo bem)"** no repo -net (scope → permissão, header do 403, algoritmo, token pronto no teste) e
**"O que o Spring não tem pronto (e tudo bem)"** no repo -java (ProblemDetails no 401/403, token de dev pela CLI), cada um citando a seção do irmão
em uma linha. O artigo destaca a tabela.

### Diferenças conhecidas MANTIDAS (README e artigo citam; o smoke confere cada lado)
1. **Token inválido numa rota PÚBLICA** (`GET /api/products` com `Authorization: Bearer lixo`): **401 no Spring, 200 no .NET.** O
   `BearerTokenAuthenticationFilter` tenta autenticar todo token que aparece e falha na hora; o `UseAuthentication` do .NET marca a
   autenticação como falha e a requisição segue anônima, e o `[AllowAnonymous]` deixa passar. Nenhum dos dois está errado: é a melhor
   linha do post para o LinkedIn. README mostra como inverter cada um (Spring: `BearerTokenResolver` que ignora o header nas rotas públicas;
   .NET: policy que exige "autenticado OU sem header"), sem implementar.
2. **`error_description` do 401** com token inválido: cada stack escreve a sua (ex.: Spring `An error occurred while attempting to decode the Jwt: ...`;
   .NET `The signature key was not found` / `The token expired at '...'`). O smoke confere só `Bearer error="invalid_token"`.
3. `traceId` no ProblemDetails do .NET (post 6).
4. **`resource_metadata` no 401 (RFC 9728), conferido na fonte:** o `BearerTokenAuthenticationEntryPoint` do Spring Security 7 SEMPRE acrescenta
   `resource_metadata="http://host/.well-known/oauth-protected-resource"` ao `WWW-Authenticate`, e o `oauth2ResourceServer()` já publica esse endpoint (público, 200, JSON com `resource`),
   sem configuração. O JwtBearer do .NET 10 não tem nada disso: sem token, o header é `Bearer` puro e a rota responde 401 pela fallback policy. É o mecanismo de descoberta que clientes
   MCP usam. **Mantida** (é padrão de cada stack): o smoke confere cada lado, o README conta nos dois, e o README -net mostra em um parágrafo onde isso seria escrito à mão (`OnChallenge` + endpoint).

### Diferenças ALINHADAS neste post (README explica o padrão de cada um)
- **Tolerância de relógio:** Spring `JwtTimestampValidator` = **60 s** por padrão; .NET `ClockSkew` = **5 min** por padrão. Alinhado em **60 s**: uma
  linha no .NET (`TokenValidationParameters.ClockSkew = TimeSpan.FromSeconds(60)`), nada no Spring. Testes: expirado há 30 s → aceito; há 90 s → 401, nos dois.
  Frase do artigo: "um token vencido há 3 minutos passa no .NET com a configuração padrão".
- **Nomes dos claims:** .NET com `MapInboundClaims = false` (senão `sub` vira `http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier` e `scp` vira
  `http://schemas.microsoft.com/identity/claims/scope`). O Spring nunca renomeia. README mostra o antes/depois.
- **401 antes de 400** (alinhado no post 6) continua: os dois autenticam antes de ler o corpo.

## O emissor: Keycloak no compose (comum aos dois repos e ao central)

Realm **`lkd`**, arquivo `keycloak/lkd-realm.json` **IDÊNTICO (byte a byte)** nos dois repos e no repo central. **Pronto no repo central, em `keycloak/lkd-realm.json`: copiar sem alterar.** Importado no start
(`start-dev --import-realm`). É ambiente de estudo: segredos de dev no arquivo, `sslRequired: none`; o README avisa em negrito.

| Item | Valor |
|---|---|
| Porta | `8180:8080` (host 8180; 8081/8082 são das APIs) |
| Emissor (`iss`) | **`http://localhost:8180/realms/lkd`**, fixo: `KC_HOSTNAME=http://localhost:8180` (o `iss` sai igual para quem pede pelo host, pelo k6 dentro do compose ou pelo CI) |
| Endereços internos | `KC_HOSTNAME_BACKCHANNEL_DYNAMIC=true`: quem chama `http://keycloak:8080/...` de dentro da rede recebe URLs de backchannel com esse host |
| Admin | `KC_BOOTSTRAP_ADMIN_USERNAME=admin`, `KC_BOOTSTRAP_ADMIN_PASSWORD=admin` (só dev) |
| Health | `KC_HEALTH_ENABLED=true`, porta de gestão 9000, `/health/ready`. A imagem não tem `curl`: healthcheck com `bash` + `/dev/tcp` |
| Vida do access token | `accessTokenLifespan: 900` (15 min; cobre smoke e k6 com folga) |
| Audiência | client scope `lkd-api-audience` (default em todos os clientes) com mapper `oidc-audience-mapper`, `included.custom.audience: lkd-api`, só no access token |
| Scopes | client scopes **`products:write`** e **`products:delete`**, `include.in.token.scope: true` |
| `sub` no token | Keycloak 25+ só emite `sub` pelo client scope `basic`. Se o JSON declarar `clientScopes`, os padrões não são criados: declarar também o `basic` (mapper `oidc-sub-mapper`). **Caminho recomendado:** subir o Keycloak, configurar pelo `kcadm.sh` ou pelo admin, **exportar** (`kc.sh export --realm lkd --file ...`) e limpar o JSON |

Clientes (todos confidenciais, só **client credentials**: `serviceAccountsEnabled: true`, `standardFlowEnabled: false`, `directAccessGrantsEnabled: false`;
segredo = `<client_id>-secret`; `webOrigins: ["http://localhost:8081", "http://localhost:8082"]` para o botão Authorize do Swagger funcionar sem erro de CORS):

| client_id | Client scopes default | Para quê |
|---|---|---|
| `lkd-reader` | `basic`, `lkd-api-audience` | token válido **sem** scope de escrita → 403 |
| `lkd-writer` | + `products:write` | POST e PUT; 403 no DELETE |
| `lkd-admin` | + `products:write`, `products:delete` | tudo |

Os scopes vêm como **default** do cliente (não precisa mandar `scope=` no pedido): cada cliente sempre recebe o mesmo token. Nenhum outro
client scope (`profile`, `email`, `roles`, `web-origins`, `acr`) nos clientes, para o `scope` do token ficar limpo e não aparecer `aud: account`.
Token esperado do `lkd-writer` (claims que importam): `iss` = emissor, `aud` contém `lkd-api`, `azp: "lkd-writer"`, `scope` contém `products:write`, `sub` (uuid
da service account), `exp`/`iat`, header `alg: RS256` com `kid`.

## Peça 1 — Configurar o resource server

**Comportamento igual nos dois:** valida assinatura (RS256, chave pelo `kid` no JWKS), `iss` = emissor, `aud` contém `lkd-api`, `exp`/`nbf` com 60 s de
tolerância. JWKS em cache (não vai ao Keycloak a cada requisição) e recarregado quando aparece um `kid` desconhecido (rotação de chave).

- **Fora do Docker** (app rodando no host, Keycloak no compose), basta UM endereço, e é o ponto do artigo:
  - Java (`application.yml`): `spring.security.oauth2.resourceserver.jwt.issuer-uri: http://localhost:8180/realms/lkd` + `audiences: [lkd-api]`.
    O Boot faz a descoberta (`/.well-known/openid-configuration`) **na primeira requisição** (`SupplierJwtDecoder`), não no startup.
  - .NET (`appsettings.json`, seção lida sozinha desde o .NET 7): `Authentication:Schemes:Bearer:Authority = http://localhost:8180/realms/lkd`,
    `ValidAudiences: ["lkd-api"]`, `RequireHttpsMetadata: false` (é http; README explica). Também descobre na primeira requisição.
- **Dentro do Docker** o app não alcança `localhost:8180`, mas o token diz `iss = http://localhost:8180/realms/lkd`. São **dois endereços**:
  o emissor (para comparar com o `iss`) e o interno (para buscar as chaves).
  - Java: `issuer-uri` (comparação do `iss`) + **`jwk-set-uri: http://keycloak:8080/realms/lkd/protocol/openid-connect/certs`**. Com os dois
    preenchidos, o Boot usa o `jwk-set-uri` para as chaves e só confere o `iss` (sem descoberta). Envs: `JWT_ISSUER_URI`, `JWT_JWK_SET_URI`.
  - .NET: **`MetadataAddress: http://keycloak:8080/realms/lkd/.well-known/openid-configuration`** (o documento diz `issuer` = localhost:8180, igual ao token,
    e o `jwks_uri` interno por causa do backchannel dinâmico) + `ValidIssuer` explícito. Envs: `Authentication__Schemes__Bearer__MetadataAddress`,
    `Authentication__Schemes__Bearer__ValidIssuer`.
  - **A rotina confere no dia** (`curl http://keycloak:8080/realms/lkd/.well-known/openid-configuration` de dentro da rede) que o `jwks_uri` sai com `keycloak:8080`.
    Plano B se sair com `localhost:8180`: no .NET, `IssuerSigningKeyResolver`/`ConfigurationManager` apontando para o JWKS interno (anotar em `validacao-net.md`
    e no README como pegadinha real de Keycloak no Docker).
- **Só em código** (o resto é arquivo de configuração nos dois):
  - Java: o `SecurityFilterChain` (peças 3 e 4) e os handlers de 401/403 (peça 5). Nenhum `JwtDecoder` próprio: o do Boot já aplica emissor, audiência e 60 s.
  - .NET: `AddAuthentication().AddJwtBearer(o => { o.MapInboundClaims = false; o.TokenValidationParameters.ClockSkew = TimeSpan.FromSeconds(60);
    o.TokenValidationParameters.ValidAlgorithms = [SecurityAlgorithms.RsaSha256]; o.Events = ... })`. Conferir na fonte da 10.0.16 quais chaves a seção
    `Authentication:Schemes:Bearer` aceita (`Authority`, `MetadataAddress`, `ValidIssuer(s)`, `ValidAudiences`, `RequireHttpsMetadata`, `MapInboundClaims`...);
    o que a seção cobrir fica no arquivo, o resto no código.
- README, seção **"issuer-uri e Authority: um endereço no host, dois no Docker"**, com Mermaid `sequenceDiagram`: app → (1ª requisição) JWKS → cache → valida.
  Parágrafo curto sobre rotação de chave (Spring: cache do JWKS e nova busca no `kid` desconhecido; .NET: `ConfigurationManager` com `AutomaticRefreshInterval`
  de 12 h e `RefreshOnIssuerKeyNotFound`; conferir os números na fonte).

## Peça 2 — Gerar o token

1. **Client credentials no Keycloak** (o caminho real; nenhuma das APIs emite token):
   ```bash
   TOKEN=$(curl -s -X POST http://localhost:8180/realms/lkd/protocol/openid-connect/token \
     -d grant_type=client_credentials -d client_id=lkd-writer -d client_secret=lkd-writer-secret | jq -r .access_token)
   curl -s http://localhost:8081/api/auth/me -H "Authorization: Bearer $TOKEN" | jq
   ```
   README mostra também como ler o payload (`cut -d. -f2 | base64 -d`, e o jwt.io com o aviso de não colar token real em site de terceiros).
2. **Swagger**: botão Authorize com o fluxo OAuth2 **clientCredentials** apontando para o Keycloak (ver "Swagger"). Passo a passo de 3 linhas no README.
3. **Em código, nos testes (os dois geram um token assinado de verdade):**
   - Java: `KeyPairGenerator` RSA 2048 no teste → `NimbusJwtEncoder(new ImmutableJWKSet<>(new JWKSet(rsaKey)))` → `encoder.encode(JwtEncoderParameters.from(
     JwsHeader.with(SignatureAlgorithm.RS256).keyId(...).build(), JwtClaimsSet.builder().issuer(...).audience(List.of("lkd-api")).claim("scope", "products:write")
     .expiresAt(...).build()))`. O contexto de teste troca o `JwtDecoder` por um `NimbusJwtDecoder.withPublicKey(...)` com os MESMOS validadores de produção
     (`JwtValidators.createDefaultWithIssuer` + audiência `lkd-api`), comentado.
   - .NET: `new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor { Issuer, Audience = "lkd-api", Claims = { ["scope"] = "products:write", ["azp"] = "lkd-writer" },
     Expires, SigningCredentials = new(new RsaSecurityKey(rsa) { KeyId = ... }, SecurityAlgorithms.RsaSha256) })`. O `WebApplicationFactory` faz
     `PostConfigure<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme, o => { o.Configuration = new OpenIdConnectConfiguration { Issuer = ... };
     o.Configuration.SigningKeys.Add(chavePublica); o.MetadataAddress = null!; o.Authority = null; })` (conferir o que é preciso zerar para ele não buscar metadados).
   - Uma classe utilitária `TestTokens` em cada lado (`valid(scopes...)`, `expiredSecondsAgo(n)`, `withIssuer`, `withAudience`, `signedWithOtherKey`, `hs256`).
4. **Pronto para teste sem assinatura** (só Spring): `jwt()` do `spring-security-test`, usado nos testes de regra de scope. Comentário: "o .NET não tem
   equivalente embutido; lá até o teste de regra usa o token assinado".
5. **`dotnet user-jwts`** (só .NET, só README): o que faz, que funciona sem servidor e por que não foi usado aqui (emissor `dotnet-user-jwts` e chave
   simétrica, diferente do Keycloak; misturar os dois exigiria dois emissores).

## Peça 3 — Onde a validação roda (o "middleware")

README, seção **"Por onde passa o token"**, com Mermaid das duas pilhas lado a lado, marcando onde nasce cada status:
- **Java:** `CorrelationIdFilter` → `FilterChainProxy` do Spring Security [`BearerTokenAuthenticationFilter` (lê o header, decodifica, valida assinatura/`iss`/`aud`/`exp`,
  põe o `JwtAuthenticationToken` no `SecurityContext`; falha → **401** pelo entry point) → `ExceptionTranslationFilter` → `AuthorizationFilter` (regras da peça 4;
  falta de scope → **403** pelo access denied handler)] → `DispatcherServlet` (405, 404 de rota) → leitura do corpo/`@Valid` (400) → controller (404/409).
- **.NET:** correlation id → `UseExceptionHandler` → `UseStatusCodePages` → roteamento → **`UseAuthentication`** (`JwtBearerHandler`: valida e monta o `ClaimsPrincipal`;
  falha só marca) → **`UseAuthorization`** (policy do endpoint; sem usuário → challenge **401**; sem scope → forbid **403**) → MVC (binding/validação 400) → action.
- Regras de ordem que viram teste: correlation id ANTES da segurança nos dois (senão o 401 sai sem `correlationId`; no Spring o filtro precisa de ordem menor que a
  do `FilterChainProxy`, -100, `SecurityFilterProperties.DEFAULT_FILTER_ORDER` no Boot 4.2; o `HIGHEST_PRECEDENCE` do #7 já resolve); no .NET `UseAuthentication` antes de `UseAuthorization`, os dois depois do roteamento.
- **405 e 404 de rota sem token: 401 nos dois** (conferido na fonte: o `AuthorizationMiddleware` aplica a fallback policy também quando não há endpoint). Vira teste e smoke.
  Com token: 405 e 404 como no #6.
- **Swagger UI no .NET:** pelo mesmo motivo, `UseSwaggerUI` tem de vir ANTES do `UseAuthorization`; depois dele, a fallback policy responde 401 para a página.

## Peça 4 — Scopes → permissão por rota

| Rota | Exige |
|---|---|
| `GET /health`, `GET /api/products`, `GET /api/products/{id}`, `/swagger*`, `/openapi/**` | nada (público) |
| `GET /api/auth/me` | token válido (qualquer scope) |
| `POST /api/products`, `PUT /api/products/{id}` | scope **`products:write`** |
| `DELETE /api/products/{id}` | scope **`products:delete`** |
| qualquer outra | token válido (padrão fechado) |

- **Java (`SecurityConfig`):** `http.csrf(disable)` (API sem cookie; comentar o porquê), `sessionManagement(STATELESS)`,
  `authorizeHttpRequests(a -> a.requestMatchers(GET, "/health", "/api/products", "/api/products/*").permitAll()
  .requestMatchers("/swagger", "/swagger-ui/**", "/swagger-ui.html", "/openapi/**", "/v3/**").permitAll()
  .requestMatchers(POST, "/api/products").hasAuthority("SCOPE_products:write")
  .requestMatchers(PUT, "/api/products/*").hasAuthority("SCOPE_products:write")
  .requestMatchers(DELETE, "/api/products/*").hasAuthority("SCOPE_products:delete")
  .anyRequest().authenticated())`, `oauth2ResourceServer(o -> o.jwt(withDefaults()).authenticationEntryPoint(...))` e `exceptionHandling(e -> e.accessDeniedHandler(...))`.
  Nenhuma anotação de segurança nos controllers (isso é o #10). Comentário: "o prefixo `SCOPE_` é do `JwtGrantedAuthoritiesConverter`; troque com
  `setAuthorityPrefix` se quiser".
- **.NET:** `AddAuthorizationBuilder()
  .AddPolicy("products:write", p => p.RequireAuthenticatedUser().RequireAssertion(c => ScopeClaims.Has(c.User, "products:write")))
  .AddPolicy("products:delete", ...)
  .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build())` (padrão fechado, igual ao `anyRequest().authenticated()`).
  Controllers: `[Authorize(Policy = "products:write")]` no POST/PUT, `[Authorize(Policy = "products:delete")]` no DELETE, `[AllowAnonymous]` nos GETs públicos
  e no `/health`; `app.MapOpenApi().AllowAnonymous()` (a UI do Swashbuckle é middleware: a fallback não pega se ela vier ANTES do `UseAuthorization`). O nome da policy = o nome do scope (o Swagger usa).
  `ScopeClaims.Has`: junta os claims `scope` e `scp`, separa por espaço (`StringSplitOptions.RemoveEmptyEntries`), compara ordinal. Mesmo helper no `/api/auth/me`.
  README cita a alternativa `IClaimsTransformation` (quebrar em vários claims `scope`, e aí o `RequireClaim` funciona) e o `RequireScope` do Microsoft.Identity.Web.
- Ordem de respostas igual nos dois (teste + smoke): sem token → 401; token sem o scope → **403 antes do 404** (DELETE de id inexistente com `lkd-writer`) e **antes do 400**.

## Peça 5 — 401 x 403

| Situação | Status | `WWW-Authenticate` | ProblemDetails (`title` / `detail`) |
|---|---|---|---|
| sem header `Authorization` | 401 | .NET: exatamente `Bearer`. Java: `Bearer resource_metadata="<base>/.well-known/oauth-protected-resource"` (diferença conhecida 4) | `Unauthorized` / `Missing bearer token.` |
| token malformado, assinatura que não confere, expirado, `iss` ou `aud` errados, alg errado | 401 | começa com `Bearer error="invalid_token"` (descrição livre, diferença conhecida 2) | `Unauthorized` / `Invalid bearer token.` |
| token válido sem o scope da rota | 403 | **exatamente** `Bearer error="insufficient_scope", error_description="The request requires higher privileges than provided by the access token.", error_uri="https://tools.ietf.org/html/rfc6750#section-3.1"` | `Forbidden` / `The token does not have the required scope.` |

Regras comuns (do post 6): `Content-Type: application/problem+json`, `type` rfc9110 (401 `#section-15.5.2`, 403 `#section-15.5.4`), `status`, `instance` (caminho),
`correlationId` igual ao header `X-Correlation-Id`. Sem detalhe do erro do token no corpo (só no header e no log em DEBUG).
- **Java:** `ProblemDetailsAuthenticationEntryPoint` chama primeiro o `BearerTokenAuthenticationEntryPoint` (ele escreve o header e o status) e depois
  serializa o `ProblemDetail` com o `ObjectMapper`/`JsonMapper` do contexto (Jackson 3, lição do post 3); `detail` = "Invalid" se o header escrito contém `error="invalid_token"`, senão "Missing" (mesma regra nos dois).
  `ProblemDetailsAccessDeniedHandler` idem sobre o `BearerTokenAccessDeniedHandler`. Conferir na tag o texto exato do header que o Spring Security 7 escreve
  (é a referência que o .NET copia).
- **.NET:** `OnChallenge` NÃO chama `HandleResponse()` (o JwtBearer escreve o header e o 401; as status code pages põem o corpo). `OnForbidden` escreve o header do 403
  (antes de a resposta começar). `CustomizeProblemDetails`: para 401, `detail` = "Invalid" se o `WWW-Authenticate` da resposta contém `error="invalid_token"`, senão "Missing"; para 403, o `detail` da tabela.
  Conferir que o `UseStatusCodePages` preenche o 401 do challenge (ele só age em resposta sem corpo).

## Peça 6 — `GET /api/auth/me`
Token obrigatório (qualquer scope). Resposta 200, campos nesta ordem:
```json
{ "subject": "<sub>", "clientId": "lkd-writer", "issuer": "http://localhost:8180/realms/lkd",
  "audience": ["lkd-api"], "scopes": ["products:write"], "expiresAt": "2027-01-01T12:00:00Z" }
```
- `scopes` ordenado (ordinal); `audience` sempre lista; `clientId` = claim `azp`; `expiresAt` ISO-8601 UTC com `Z`, sem fração (o `exp` é em segundos).
- Conferir: desde o Spring Security 7 a autenticação por Bearer ganha também a authority `FACTOR_BEARER` (daí o filtro pelo prefixo; um teste documenta).
- **Java (pronto):** `@AuthenticationPrincipal Jwt jwt` para os claims e `Authentication.getAuthorities()` filtrando o prefixo `SCOPE_` para `scopes` (mostra que a
  conversão já aconteceu antes do controller).
- **.NET (à mão):** `User.FindFirstValue("sub")` etc. (funciona porque `MapInboundClaims = false`) e `ScopeClaims.All(User)` para `scopes`.

## Domínio, validação e o resto do contrato
- Documento e JSON do produto: IGUAIS ao #7 (`{_id, name, sku, price, stock, createdAt, updatedAt, version}`), com `sku_unique` e `price_asc`.
- Validação, 400 com `errors` ordenado, `Invalid JSON`, 404/409 do domínio, 405/415/404 de rota e 500 em ProblemDetails: IGUAIS ao #6/#7, sem reexplicar
  no README (link para o post 6). A única troca é **401 da chave → 401/403 do token**.
- Paginação do `GET /api/products`: igual ao #7 (regras do resolver do Spring; parser à mão no .NET), sem reexplicar (link para o post 7).

## Endpoints

| Método | Rota | Auth | Resposta |
|---|---|---|---|
| GET | /health | não | 200 `{"status":"UP","stack":"spring-boot-4"}` / `"aspnetcore-10"` |
| GET | /api/products?page&size&sort | não | 200 página / 400 |
| GET | /api/products/{id} | não | 200 / 404 |
| GET | /api/auth/me | token | 200 / 401 |
| POST | /api/products | `products:write` | 201 + Location / 400 / 401 / 403 / 409 / 415 |
| PUT | /api/products/{id} | `products:write` | 200 / 400 / 401 / 403 / 404 / 409 |
| DELETE | /api/products/{id} | `products:delete` | 204 / 401 / 403 / 404 |

## Configuração
- Java (`application.yml`): `spring.security.oauth2.resourceserver.jwt.issuer-uri: ${JWT_ISSUER_URI:http://localhost:8180/realms/lkd}`,
  `jwk-set-uri: ${JWT_JWK_SET_URI:}` (vazio = descoberta pelo `issuer-uri`; conferido: as condições do Boot usam `hasText`), `audiences: [lkd-api]`.
  Log útil para o README: `logging.level.org.springframework.security=DEBUG` mostra o filtro que respondeu (desligado por padrão).
- .NET (`appsettings.json`): `Authentication:Schemes:Bearer` com `Authority`, `ValidAudiences`, `RequireHttpsMetadata: false`; no compose, `MetadataAddress` e
  `ValidIssuer` por env. Log útil: `Microsoft.AspNetCore.Authentication: Debug` mostra o motivo da falha.
- **Keycloak fora do ar** (a descoberta é preguiçosa nos dois: o app sobe). Conferido na fonte: no .NET sai 401 `invalid_token`; no Spring o decoder lança `JwtException`, que vira
  `AuthenticationServiceException`, e o `AuthenticationEntryPointFailureHandler` a relança: **500**. Alinhar em **401** com log WARN no Java: `oauth2.withObjectPostProcessor(...)` sobre o
  `BearerTokenAuthenticationFilter`, com um failure handler de `setRethrowAuthenticationServiceException(false)`; o entry point trata essa exceção como token inválido
  (`InvalidBearerTokenException`, sem detalhe interno no header). README conta a pegadinha. Teste nos dois (decoder/ConfigurationManager que falha) e passo no CI: `docker compose stop keycloak`,
  recriar só o app (`--force-recreate --no-deps`), rota pública 200, rota protegida com token válido 401.

## Swagger / OpenAPI
Padrão `_padrao/swagger.md`, **trocando o esquema `ApiKey`** por:
- `OAuth2` (`type: oauth2`, fluxo `clientCredentials`, `tokenUrl: http://localhost:8180/realms/lkd/protocol/openid-connect/token`,
  scopes `products:write` e `products:delete` com descrição em pt-BR), aplicado nas operações com o scope que cada uma exige; `/api/auth/me` com o esquema e sem scope.
- Java: `@SecurityRequirement(name = "OAuth2", scopes = "products:write")` etc.; `springdoc.swagger-ui.oauth.client-id: lkd-admin` (o segredo a pessoa digita).
- .NET: document transformer com o esquema + operation transformer que lê o `[Authorize(Policy = ...)]` e põe o requisito com o scope = nome da policy (lição do #6:
  `OpenApiSecuritySchemeReference` com `context.Document`). `UseSwaggerUI(o => o.OAuthClientId("lkd-admin"))`.
- Documentar 401 e 403 com o schema de ProblemDetails nas operações protegidas.
- O smoke confere o esquema OAuth2, o `tokenUrl`, os dois scopes, o `/api/auth/me` e a ausência do `ApiKey`.

## Docker, compose, logs
Igual ao #7 (porta 8080 interna, 8081 Java, 8082 .NET; `cpus: "2"`, `mem_limit: 1g` nas APIs; `mongo:8`; k6 no profile `perf`; imagem `<repo>:local`;
containers `lkd-jwt-java-*`/`lkd-jwt-net-*`), mais o serviço **`keycloak`** (sem limite de CPU; ele não é medido):
```yaml
  keycloak:
    image: quay.io/keycloak/keycloak:26.8.4
    command: ["start-dev", "--import-realm"]
    environment:
      KC_BOOTSTRAP_ADMIN_USERNAME: admin
      KC_BOOTSTRAP_ADMIN_PASSWORD: admin
      KC_HOSTNAME: http://localhost:8180
      KC_HOSTNAME_BACKCHANNEL_DYNAMIC: "true"
      KC_HEALTH_ENABLED: "true"
    ports: ["8180:8080"]
    volumes: ["./keycloak/lkd-realm.json:/opt/keycloak/data/import/lkd-realm.json:ro"]
    healthcheck:
      test: ["CMD-SHELL", "exec 3<>/dev/tcp/127.0.0.1/9000 && printf 'GET /health/ready HTTP/1.1\\r\\nHost: localhost\\r\\nConnection: close\\r\\n\\r\\n' >&3 && grep -q UP <&3"]
      interval: 5s
      timeout: 5s
      retries: 30
      start_period: 20s
```
- Env das APIs no compose: Java `JWT_ISSUER_URI=http://localhost:8180/realms/lkd`, `JWT_JWK_SET_URI=http://keycloak:8080/realms/lkd/protocol/openid-connect/certs`;
  .NET `Authentication__Schemes__Bearer__ValidIssuer=http://localhost:8180/realms/lkd`,
  `Authentication__Schemes__Bearer__MetadataAddress=http://keycloak:8080/realms/lkd/.well-known/openid-configuration`.
  `depends_on: keycloak: condition: service_healthy` nas APIs (a descoberta é preguiçosa, mas assim o primeiro request do smoke não pega o Keycloak subindo).
- Java: G1 fixo e log dos coletores (como no #5 a #7).
- Log de startup (os dois, INFO, pt-BR): `JWT: emissor <iss>, audiência lkd-api, chaves em <jwks|metadata>`.
- **Compose CENTRAL (etapa 6 da rotina):** acrescentar o serviço `keycloak` no **profile `auth`** (os posts 1 a 8 não precisam dele), com
  `./keycloak/lkd-realm.json` na raiz do central (o mesmo arquivo dos repos; os posts #10 e #11 vão reusar); as envs JWT acima nos serviços `java` e `net`
  (inofensivas para os outros posts); `KEYCLOAK_URL: http://keycloak:8080` nos `k6-*`; e no comentário do topo:
  `POST=autenticacao-jwt-9 POST_DIR=09-autenticacao-jwt docker compose --profile auth up --build`.

## CI (`.github/workflows/ci.yml`)
Copiar do #7 e trocar só o necessário (no .NET: `Lkd.AutenticacaoJwt.sln`). Gatilhos iguais.
1. `build-test` (sem Keycloak: os testes usam os tokens gerados em código).
   Passo do `docker-smoke` antes do `down`: Keycloak fora do ar (seção Configuração), sempre por último.
2. `docker-smoke` (`if: ${{ !cancelled() }}`): `docker compose up -d --wait mongo keycloak app`, roda `scripts/smoke.sh` (porta do lado, `KEYCLOAK_URL=http://localhost:8180`),
   imprime o payload decodificado de um token do `lkd-writer` e a resposta de `/api/auth/me` (vira print do artigo), o documento de descoberta lido **de dentro**
   da rede (`docker compose exec app` ou um container curl na mesma rede: mostra o `jwks_uri` interno), logs do app, `down -v`. Java: conferir o G1 no log.

## scripts/smoke.sh — IDÊNTICO nos dois repos (byte a byte)
```bash
#!/usr/bin/env bash
# Smoke test do contrato HTTP — IDÊNTICO nos repos -java e -net.
# Uso: BASE_URL=http://localhost:8081 ./scripts/smoke.sh
# Opcional: KEYCLOAK_URL (default http://localhost:8180), ISSUER (default http://localhost:8180/realms/lkd)
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:8080}"
KEYCLOAK_URL="${KEYCLOAK_URL:-http://localhost:8180}"
ISSUER="${ISSUER:-http://localhost:8180/realms/lkd}"
TOKEN_URL="$KEYCLOAK_URL/realms/lkd/protocol/openid-connect/token"
FORBIDDEN_WWW='Bearer error="insufficient_scope", error_description="The request requires higher privileges than provided by the access token.", error_uri="https://tools.ietf.org/html/rfc6750#section-3.1"'
SKU="JWT-$(date +%s)"

body=$(mktemp); headers=$(mktemp)
trap 'rm -f "$body" "$headers"' EXIT
fail() { echo "FALHOU: $*"; echo "--- headers:"; cat "$headers"; echo "--- corpo:"; cat "$body"; echo; exit 1; }
ok() { echo "ok - $*"; }

# req MÉTODO CAMINHO [TOKEN] [JSON] -> status em $code, corpo em $body, headers em $headers
req() {
  local args=(-s -o "$body" -D "$headers" -w '%{http_code}' -X "$1" "$BASE_URL$2")
  if [ -n "${3:-}" ]; then args+=(-H "Authorization: Bearer $3"); fi
  if [ -n "${4:-}" ]; then args+=(-H 'Content-Type: application/json' --data "$4"); fi
  code=$(curl "${args[@]}")
}
header() { grep -i "^$1:" "$headers" | head -n1 | sed 's/^[^:]*:[[:space:]]*//' | tr -d '\r'; }
expect() { [ "$code" = "$1" ] || fail "$2: esperado $1, veio $code"; }
problem() { # problem STATUS TITLE DETAIL
  header content-type | grep -qi '^application/problem+json' || fail "status $1 sem application/problem+json"
  jq -e --argjson s "$1" --arg t "$2" --arg d "$3" \
    '.status == $s and .title == $t and .detail == $d and (.correlationId | length > 0)' "$body" >/dev/null \
    || fail "ProblemDetails do $1"
}
b64url_dec() { local s; s=$(printf '%s' "$1" | tr '_-' '/+'); while [ $(( ${#s} % 4 )) -ne 0 ]; do s="$s="; done; printf '%s' "$s" | base64 -d; }
b64url_enc() { base64 | tr -d '=\n' | tr '+/' '-_'; }
token() { # client credentials; o segredo de dev de cada cliente é <client_id>-secret
  curl -s --fail -X POST "$TOKEN_URL" -d grant_type=client_credentials \
    -d client_id="$1" -d client_secret="$1-secret" | jq -r .access_token
}

for i in $(seq 1 60); do
  curl -fsS "$BASE_URL/health" >/dev/null 2>&1 && break
  [ "$i" = 60 ] && fail "app não respondeu /health em 120s"
  sleep 2
done
STACK=$(curl -s --fail "$BASE_URL/health" | jq -r .stack)
ok "health ($STACK)"

# --- Peça 2: gerar o token (client credentials no Keycloak) ------------------------------------
READER=$(token lkd-reader); WRITER=$(token lkd-writer); ADMIN=$(token lkd-admin)
for t in "$READER" "$WRITER" "$ADMIN"; do
  [ -n "$t" ] && [ "$t" != null ] || fail "sem token do Keycloak em $TOKEN_URL"
done
claims=$(b64url_dec "$(cut -d. -f2 <<<"$WRITER")")
jq -e --arg iss "$ISSUER" '
  .iss == $iss
  and ((.aud | if type == "array" then . else [.] end) | index("lkd-api")) != null
  and ((.scope // "") | split(" ") | index("products:write")) != null
  and .azp == "lkd-writer"' <<<"$claims" >/dev/null || fail "claims inesperados: $claims"
ok "tokens do Keycloak (iss, aud lkd-api, scope)"

req GET "/api/products?size=1"; expect 200 "GET público sem token"
ok "GET público sem token"

# --- Peça 5: 401 ----------------------------------------------------------------------------------
NEW='{"name":"Teclado JWT","sku":"'"$SKU"'","price":199.90,"stock":10}'
req POST /api/products "" "$NEW"; expect 401 "POST sem token"
www=$(header www-authenticate)
case "$STACK" in # diferença conhecida 4: o Spring Security 7 aponta o endpoint da RFC 9728
  spring-boot-4) [[ "$www" == 'Bearer resource_metadata="'*'/.well-known/oauth-protected-resource"' ]] || fail "WWW-Authenticate sem token: '$www'" ;;
  aspnetcore-10) [ "$www" = "Bearer" ] || fail "WWW-Authenticate sem token: '$www'" ;;
  *) fail "stack desconhecida: $STACK" ;;
esac
problem 401 Unauthorized "Missing bearer token."
ok "401 sem token: WWW-Authenticate: $www"

req GET /.well-known/oauth-protected-resource
case "$STACK" in
  spring-boot-4) expect 200 "Spring: metadados do recurso protegido"; jq -e '.resource | length > 0' "$body" >/dev/null || fail "metadados sem resource" ;;
  aspnetcore-10) expect 401 ".NET: rota inexistente cai na fallback policy" ;;
esac
ok "/.well-known/oauth-protected-resource: $code em $STACK (diferença mantida)"

req GET /api/nada; expect 401 "rota inexistente sem token (padrão fechado)"
req PATCH /api/products/000000000000000000000000; expect 401 "405 sem token vira 401"
ok "padrão fechado: 404 e 405 sem token respondem 401"

req POST /api/products "" '{}'; expect 401 "POST sem token e corpo inválido (401 antes de 400)"
ok "401 antes de 400"

req POST /api/products "nao-e-um-jwt" "$NEW"; expect 401 "token que não é JWT"
header www-authenticate | grep -q '^Bearer error="invalid_token"' || fail "WWW-Authenticate do token inválido: '$(header www-authenticate)'"
problem 401 Unauthorized "Invalid bearer token."
ok "401 token malformado: error=\"invalid_token\""

# Troca o scope no payload sem reassinar: a assinatura deixa de conferir
FORGED="$(cut -d. -f1 <<<"$WRITER").$(jq -c '.scope = "products:write products:delete"' <<<"$claims" | b64url_enc).$(cut -d. -f3 <<<"$WRITER")"
req DELETE /api/products/000000000000000000000000 "$FORGED"; expect 401 "token com payload adulterado"
header www-authenticate | grep -q '^Bearer error="invalid_token"' || fail "WWW-Authenticate do token adulterado: '$(header www-authenticate)'"
ok "401 payload adulterado (scope trocado sem reassinar)"

# --- Diferença conhecida 1: token inválido numa rota PÚBLICA ---------------------------------------
req GET "/api/products?size=1" "nao-e-um-jwt"
case "$STACK" in
  spring-boot-4) expect 401 "Spring: token inválido em rota pública é rejeitado" ;;
  aspnetcore-10) expect 200 ".NET: token inválido em rota pública segue anônimo" ;;
  *) fail "stack desconhecida: $STACK" ;;
esac
ok "token inválido em rota pública: $code em $STACK (diferença mantida)"

# --- Peças 4 e 5: 403 sem o scope ------------------------------------------------------------------
req POST /api/products "$READER" "$NEW"; expect 403 "lkd-reader (sem products:write) no POST"
[ "$(header www-authenticate)" = "$FORBIDDEN_WWW" ] || fail "WWW-Authenticate do 403: '$(header www-authenticate)'"
problem 403 Forbidden "The token does not have the required scope."
ok "403 sem o scope: insufficient_scope + ProblemDetails"

# --- Peça 6: o que a API leu do token ---------------------------------------------------------------
req GET /api/auth/me; expect 401 "/api/auth/me sem token"
req GET /api/auth/me "$WRITER"; expect 200 "/api/auth/me com o lkd-writer"
jq -e --arg iss "$ISSUER" '
  .clientId == "lkd-writer" and .issuer == $iss and (.subject | length > 0)
  and (.audience | index("lkd-api")) != null
  and .scopes == (.scopes | sort)
  and (.scopes | index("products:write")) != null and (.scopes | index("products:delete")) == null
  and (.expiresAt | test("^[0-9-]+T[0-9:]+Z$"))' "$body" >/dev/null || fail "/api/auth/me do lkd-writer"
req GET /api/auth/me "$ADMIN"; expect 200 "/api/auth/me com o lkd-admin"
jq -e '(.scopes | index("products:delete")) != null' "$body" >/dev/null || fail "/api/auth/me do lkd-admin sem products:delete"
ok "/api/auth/me (writer e admin)"

# --- CRUD com os scopes ----------------------------------------------------------------------------
req POST /api/products "$WRITER" '{}'; expect 400 "POST com token e corpo inválido"
jq -e '.errors.name and .errors.sku and .errors.price and .errors.stock' "$body" >/dev/null || fail "400 sem os quatro campos"
ok "400 de validação depois da autenticação"

req POST /api/products "$WRITER" "$NEW"; expect 201 "POST com products:write"
id=$(jq -r .id "$body"); ver=$(jq -r .version "$body")
header location | grep -q "/api/products/$id\$" || fail "Location: '$(header location)'"
ok "201 com o lkd-writer"

req POST /api/products "$WRITER" "$NEW"; expect 409 "SKU repetido"
ok "409 de SKU repetido"

req PUT "/api/products/$id" "$WRITER" '{"name":"Teclado JWT 2","sku":"'"$SKU"'","price":209.90,"stock":9,"version":'"$ver"'}'
expect 200 "PUT com products:write"
ok "PUT com o lkd-writer"

req PATCH "/api/products/$id" "$WRITER" '{}'; expect 405 "PATCH com token"
req GET /api/nada "$WRITER"; expect 404 "rota inexistente com token"
ok "405 e 404 de rota com token"

req DELETE "/api/products/$id" "$WRITER"; expect 403 "DELETE com o lkd-writer (sem products:delete)"
[ "$(header www-authenticate)" = "$FORBIDDEN_WWW" ] || fail "WWW-Authenticate do 403 no DELETE"
req DELETE /api/products/000000000000000000000000 "$WRITER"; expect 403 "403 antes de 404"
ok "403 no DELETE para o writer, antes do 404"

req DELETE "/api/products/$id" "$ADMIN"; expect 204 "DELETE com products:delete"
req GET "/api/products/$id"; expect 404 "GET depois do DELETE"
ok "204 com o lkd-admin e 404 depois"

# Deixa um produto gravado para o CI mostrar o documento real no Mongo
req POST /api/products "$WRITER" '{"name":"Mouse JWT","sku":"'"$SKU"'-K","price":89.90,"stock":5}'; expect 201 "produto que fica"
ok "produto que fica no banco"

# --- Swagger ----------------------------------------------------------------------------------------
req GET /openapi/v1.json; expect 200 "openapi sem token"
jq -e '
  .paths["/api/products"] and .paths["/api/auth/me"]
  and .components.securitySchemes.OAuth2.type == "oauth2"
  and (.components.securitySchemes.OAuth2.flows.clientCredentials.tokenUrl | endswith("/realms/lkd/protocol/openid-connect/token"))
  and (.components.securitySchemes.OAuth2.flows.clientCredentials.scopes | has("products:write") and has("products:delete"))
  and (.components.securitySchemes.ApiKey == null)' "$body" >/dev/null || fail "openapi sem o esquema OAuth2 esperado"
code=$(curl -s -L -o /dev/null -w '%{http_code}' "$BASE_URL/swagger"); [ "$code" = 200 ] || fail "swagger ui devolveu $code"
ok "openapi (OAuth2 client credentials) e swagger ui sem token"

echo "smoke OK ($STACK)"
```
A rotina pode acrescentar os blocos do smoke do #7 que continuam valendo (casos 1 a 6 de validação, erros do framework, paginação), trocando
`-H "X-Api-Key: ..."` pelo token do `lkd-writer`, desde que o arquivo continue idêntico nos dois repos.

## perf/load.js — IDÊNTICO nos dois repos (byte a byte)
**Pronto em `posts/09-autenticacao-jwt/perf/load.js` no repo central: copiar sem alterar.** Formato dos posts anteriores (cabeçalho comentado, `textSummary`, summary JSON em `RESULTS_DIR/summary-<stack>.json`, sem os tokens do setup,
`http.setResponseCallback(http.expectedStatuses(...))` com 200/401/403). Contrato:
- Variáveis: `BASE_URL` (default `http://localhost:8080`), `KEYCLOAK_URL` (default `http://localhost:8180`; no compose `http://keycloak:8080`), `STACK`, `RESULTS_DIR`.
- `setup()`: pega os tokens do `lkd-writer` e do `lkd-admin` (client credentials, uma vez só; o token vale 15 min e o teste dura 30 s), cria 20 produtos com
  SKU único por execução e devolve ids + tokens. Monta também o token adulterado (payload trocado, mesma assinatura).
- Um cenário, **30 s, 50 VUs** (igual à série). Cada iteração, sempre na mesma ordem, com tag `name` em cada requisição:
  - `anon` `GET /api/products/{id}` sem token → 200 (linha de base: sem nada de segurança no caminho);
  - `me` `GET /api/auth/me` com o token do writer → 200 (validação de assinatura RS256 + leitura dos claims);
  - `forbidden` `DELETE /api/products/000000000000000000000000` com o writer → 403 (autenticou e barrou no scope);
  - `forged` `GET /api/auth/me` com o token adulterado → 401 (a assinatura não confere).
- Métricas: `Trend` por nome (p50/p95/p99), `checks` > 99%. O texto do post compara `me` x `anon` ("quanto custa validar um JWT em cada stack")
  e cita o p99, como no #6. `teardown()` apaga os 20 produtos com o admin.
- O Keycloak **não** participa da carga (só no `setup`): é o JWKS em cache que está sendo medido. O README diz isso.

## Testes (sem Mongo real e sem Keycloak; tokens gerados em código)
Nos DOIS (mesmos nomes de caso, para o artigo), com o token assinado da peça 2:
- válido com `products:write` → POST 201; expirado há 30 s → aceito; expirado há **90 s** → 401 `invalid_token`; `nbf` 90 s no futuro → 401.
- `iss` errado → 401; `aud` sem `lkd-api` → 401; assinado com outra chave → 401; **HS256** (com a chave pública como segredo, o ataque clássico) → 401; `alg: none` → 401.
- sem claim `scope` → 403; `scope: "products:write products:delete"` → DELETE 204 (prova que o espaço separa); `scope: "products:writer"` → 403 (comparação exata).
- `WWW-Authenticate`: sem token = `Bearer` no .NET e `Bearer resource_metadata="..."` no Java; 403 = o texto exato da peça 5.
- ProblemDetails do 401 e do 403 (title, detail, type, `correlationId` igual ao header).
- 401 antes de 400; 403 antes de 400 e antes de 404.
- GETs públicos sem token → 200; `/api/auth/me` sem token → 401; `/api/auth/me` com token → os campos da peça 6.
- Token inválido em rota pública: 401 no Java, 200 no .NET (cada repo testa o seu lado, com comentário apontando o irmão).
- CRUD, validação, 404/409 e paginação: os testes do #7 que continuam valendo, com token no lugar da chave.
Só no Java:
- Regras de scope com `jwt()` do `spring-security-test` (sem assinatura), um caso por linha da tabela da peça 4.
- `JwtGrantedAuthoritiesConverter` puro: `scope: "products:write profile"` → `SCOPE_products:write`, `SCOPE_profile`; `scp` como lista também.
Só no .NET:
- `ScopeClaimsTest`: `scope` com espaços duplos, `scp`, os dois juntos, ausente, comparação ordinal.
- `RequireClaimDoesNotSplitScopesTest`: policy com `RequireClaim("scope", "products:write")` e token com `"products:write products:delete"` → **falha** (o motivo do helper).
- `MapInboundClaims`: com `true`, o `sub` não aparece como `sub` (documenta a escolha).

## README (CAPRICHADO, pt-BR)
Estrutura dos posts anteriores: badges + links do irmão e do central; o que demonstra; arquitetura (Mermaid das camadas + **Mermaid `sequenceDiagram`
"do client credentials ao 403"**: cliente → Keycloak (token) → API (filtro/middleware valida, JWKS em cache) → regra de scope → 201 ou 403);
**como rodar** (`docker compose up`, os três clientes e o que cada um pode, curls de TODOS os casos da peça 5, Swagger com Authorize);
tour "peça → arquivo"; **"Como configurar"** (peça 1, com os dois YAML/JSON lado a lado e a seção do Docker); **"Como gerar o token"** (peça 2: curl,
Swagger, em código no teste, `jwt()`/`dotnet user-jwts`); **"Por onde passa o token"** (peça 3); **"Scopes: de onde vem o `SCOPE_`"** (Java) /
**"Por que o `RequireClaim` não basta"** (.NET); **"401 ou 403?"** (tabela da peça 5 + RFC 6750 em 3 linhas); **"Anatomia do token"** (header, payload
com cada claim e quem confere qual, assinatura); diferenças conhecidas e alinhadas; pegadinhas; lado a lado; pronto x à mão; testes; performance
("Resultados" com `_(preenchido após a validação local)_`); estrutura de pastas; licença MIT. Aviso em negrito: segredos e `sslRequired: none` são só de estudo.

Tabela lado a lado (mínimo): `spring-boot-starter-security-oauth2-resource-server` ↔ `Microsoft.AspNetCore.Authentication.JwtBearer`;
`issuer-uri` ↔ `Authority`; `jwk-set-uri` ↔ `MetadataAddress` (ou JWKS manual); `audiences` ↔ `ValidAudiences`; `JwtTimestampValidator` (60 s) ↔ `ClockSkew` (5 min);
`NimbusJwtDecoder` ↔ `JsonWebTokenHandler`; `SecurityFilterChain` + `FilterChainProxy` ↔ `UseAuthentication` + `UseAuthorization`;
`BearerTokenAuthenticationFilter` ↔ `JwtBearerHandler`; `requestMatchers(...).hasAuthority("SCOPE_x")` ↔ `[Authorize(Policy = "x")]` + `AddPolicy`;
`anyRequest().authenticated()` ↔ `SetFallbackPolicy(RequireAuthenticatedUser)`; `permitAll()` ↔ `[AllowAnonymous]`;
`JwtGrantedAuthoritiesConverter` ↔ (à mão) `ScopeClaims` / `IClaimsTransformation`; `JwtAuthenticationToken`/`Jwt` ↔ `ClaimsPrincipal`;
`@AuthenticationPrincipal Jwt` ↔ `User.FindFirstValue`; `BearerTokenAuthenticationEntryPoint` ↔ `OnChallenge` (pronto); `BearerTokenAccessDeniedHandler` ↔ (à mão) `OnForbidden`;
`AuthenticationEntryPoint` com ProblemDetail (à mão) ↔ `UseStatusCodePages` + `AddProblemDetails` (pronto); `NimbusJwtEncoder` ↔ `JsonWebTokenHandler.CreateToken`;
`jwt()` (spring-security-test) ↔ (à mão) token assinado no `WebApplicationFactory`; (sem equivalente) ↔ `dotnet user-jwts`;
`logging.level.org.springframework.security=DEBUG` ↔ `Microsoft.AspNetCore.Authentication: Debug`.

## Pegadinhas esperadas
Java:
1. `issuer-uri` sozinho dentro do Docker: o app tenta `localhost:8180` e não acha nada; o erro só aparece na primeira requisição protegida (descoberta preguiçosa).
2. O 401/403 nasce no filtro: `@RestControllerAdvice` não pega. Entry point e access denied handler próprios, **delegando** aos do Bearer para não perder o header.
3. CSRF ligado por padrão quebra POST/PUT/DELETE com 403 (sem `insufficient_scope`): desligar com comentário (API stateless, sem cookie).
4. `CorrelationIdFilter` precisa rodar antes do `FilterChainProxy`, senão o 401/403 sai sem `correlationId`.
5. `requestMatchers("/api/products/*")` casa `/api/products/abc`, não `/api/products/abc/x` (padrão de caminho do `PathPatternParser`); conferir com teste.
6. Token em rota pública é validado mesmo assim (diferença conhecida 1): o smoke manda os GETs públicos sem header.
7. Lições anteriores: `@MockitoBean`, springdoc fixo, 429 do Maven Central no `docker build` (re-run do job), G1 no container, `instance` à mão no Spring 7.1, Jackson 3.
.NET:
1. `RequireClaim("scope", "products:write")` com dois scopes no token → 403 para todo mundo.
2. `MapInboundClaims` padrão `true` renomeia `sub` e `scp`: `User.FindFirst("sub")` volta nulo.
3. `ClockSkew` padrão de 5 min (ver diferenças alinhadas).
4. `RequireHttpsMetadata` padrão `true` com `http://` → exceção na primeira requisição.
5. Fallback policy pega `MapOpenApi` e `/health`: `AllowAnonymous()` / `[AllowAnonymous]`. A UI do Swashbuckle é middleware: registrar ANTES do `UseAuthorization`, senão a fallback a pega.
6. `OnChallenge` com `HandleResponse()` impede o header; não chamar. `OnForbidden` precisa escrever o header antes de a resposta começar.
7. `UseAuthentication`/`UseAuthorization` fora de ordem ou antes do roteamento: a policy do endpoint não é vista e tudo vira 401 (ou nada é protegido).
8. Lições anteriores: `OpenApiSecuritySchemeReference` com `context.Document`, `[ProducesResponseType]`, `ToListAsync` do driver x .NET 10, `traceId`.
Ambos:
1. `iss` precisa bater **caractere por caractere** (barra final, `localhost` x `127.0.0.1`, porta). Por isso o `KC_HOSTNAME` fixo.
2. Keycloak sem `basic` no realm importado → token sem `sub` (a peça 6 quebra). Sem o mapper de audiência → `aud` ausente e 401 nos dois.
3. Keycloak com `sslRequired: external` recusa http vindo de IP fora da faixa privada; no realm de estudo, `none`.
4. Swagger Authorize dá erro de CORS se o cliente não tiver `webOrigins` com as portas 8081/8082.
5. O k6 conta 401/403 como falha por padrão: `expectedStatuses(200, 201, 204, 401, 403)`.
6. Token copiado de um terminal para outro com quebra de linha: o filtro/handler recusa (malformado). O smoke usa `jq -r`.

## Qualidade
Código em inglês; comentários e README em pt-BR; comentários explicam o porquê e apontam o equivalente na outra stack. Nada fica por preencher
além dos resultados de performance. Nenhum número inventado no README: só os que saírem do CI ou do k6, com a origem.
Nenhum segredo real: só os de dev do realm, com aviso. Nenhum token real colado em README ou teste (os dos testes são gerados na hora).

## Fontes (consultadas em 27/12/2026; a rotina confere de novo)
- Conferidas pela rotina em 31/12/2026: Keycloak 26.8.4, https://www.keycloak.org/2026/12/keycloak-2684-released · .NET 10.0.16, https://devblogs.microsoft.com/dotnet/dotnet-and-dotnet-framework-december-2026-servicing-updates/ ·
  Spring Security 7.2, https://docs.spring.io/spring-security/reference/7.2/whats-new.html e https://docs.spring.io/spring-security/reference/7.2/servlet/oauth2/resource-server/protected-resource-metadata.html ·
  tags do GitHub: Spring Boot 4.2.1, springdoc 3.3.1, MongoDB.Driver 3.14.2, Swashbuckle 11.0.1
- Keycloak 26.8.1 (10/2026): https://www.keycloak.org/2026/10/keycloak-2681-released · hostname v2 e backchannel dinâmico: https://www.keycloak.org/server/hostname
- Starter do Boot 4: https://central.sonatype.com/artifact/org.springframework.boot/spring-boot-starter-security-oauth2-resource-server ·
  troca de nomes dos starters no Boot 4: https://docs.openrewrite.org/recipes/java/spring/boot4/renamedeprecatedstartersmanagedversions
- Auto-configuração do resource server no Boot 4.2: https://docs.spring.io/spring-boot/4.2/appendix/auto-configuration-classes/spring-boot-security-oauth2-resource-server.html
- RFC 6750 (Bearer, `WWW-Authenticate`, `invalid_token`, `insufficient_scope`): https://www.rfc-editor.org/rfc/rfc6750
- Versões do Spring Boot 4.2.1, springdoc 3.3.1, .NET 10.0.16 e MongoDB.Driver 3.14.2: as fontes das specs do #6 e do #7
