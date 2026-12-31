# validacao-net: post #9, autenticação JWT (lkd-autenticacao-jwt-9-net)

Escrito SEM .NET SDK, NuGet ou Docker Hub: **nada foi compilado, testado nem executado aqui**. Build, testes, Docker e smoke rodam
no GitHub Actions.

Validado localmente: sintaxe do C# por parser (tree-sitter, 71 arquivos; não confere tipos), JSON e YAML por parser, `bash -n` em cada
`run:` do CI, links e âncoras do README, e os quatro diagramas renderizados com `mmdc` e olhados. `smoke.sh`, `load.js` e
`lkd-realm.json`: `cmp` ok com os originais; lidos, sem erro encontrado.

## Conferido no código-fonte (aspnetcore v10.0.16 e IdentityModel 8.19.2, a versão do `eng/Versions.props`)

- **Ordem das options:** o `AddJwtBearer` registra o `JwtBearerConfigureOptions` (lê a seção e RECRIA o `TokenValidationParameters`) antes do
  lambda. `ClockSkew` e `ValidAlgorithms` no lambda sobrevivem. O `StartupTests` confere as options finais.
- **Nos testes, `Configure` e não `PostConfigure`:** o `JwtBearerPostConfigureOptions` só cria o `ConfigurationManager` real se
  `Configuration` for nulo. Preencher `Configuration` num `Configure` basta: nada a zerar, e a ordem deixa de importar.
- **Fallback policy sem endpoint:** o `AuthorizationMiddleware` a aplica com `endpoint == null` (404) e no endpoint sintético do 405.
- **401 e 403 têm corpo vazio** e sem `Content-Type`: o `UseStatusCodePages` preenche. Com endpoint, quem escreve é o writer do MVC; sem, o padrão.
- **Emissor fora do ar:** o `JsonWebTokenHandler` captura a falha da busca e segue sem chaves: 401. O `error_description` depende da
  configuração: só com `Authority`, "The issuer '...' is invalid"; com `ValidIssuer` (Docker), "The signature key was not found".
- **Números:** renovação automática 12 h (mais um sorteio de até 5%), `RefreshInterval` 5 min, last known good 1 h, `ClockSkew` 5 min.
- **`kid` desconhecido:** a busca é em segundo plano. A requisição que a disparou leva 401.
- **Assinatura inválida também dispara a busca** (`IsRecoverableException`), dentro do mesmo limite de 5 min. Logo, um token adulterado pode
  "gastar" a busca e atrasar uma rotação real em até 5 min.
- **HS256 com a chave pública** já falha sem `ValidAlgorithms` (RSA não serve para HMAC). Quem prova o `ValidAlgorithms` é o RS512.
- **`Challenge`** é escrito como está no começo do header, e o handler põe a vírgula sozinho se houver espaço: o `resource_metadata` da
  RFC 9728 cabe nessa propriedade (só README).
- **Middlewares automáticos:** sem `UseAuthentication`/`UseAuthorization`, o `WebApplication` os põe no começo do pipeline.

## Erros e imprecisões da spec

1. **`o.MetadataAddress = null!; o.Authority = null` nos testes:** desnecessário (acima). E num `PostConfigure` depois do `AddJwtBearer`,
   `o.Configuration` seria ignorado, porque o `ConfigurationManager` já existe.
2. **Pegadinha .NET 4 ("exceção na primeira requisição"):** aqui a exceção é no startup, porque o log de startup monta as options.
3. **`MapInboundClaims = false` em código:** a seção cobre essa chave, então está no `appsettings.json`.

## Incertezas (da mais para a menos provável de quebrar)

1. **Compilação e warnings:** só a sintaxe foi conferida. O projeto de testes usa `JsonWebTokenHandler` e `OpenIdConnectConfiguration` pela
   dependência transitiva do JwtBearer. Plano B: declarar os pacotes `Microsoft.IdentityModel.*` com a versão exata da transitiva.
2. **`DiscoveryTests`, rotação:** depende da busca em segundo plano e do last known good. Plano B: tirar a última asserção (chave antiga).
3. **Textos exatos do `error_description`** em `AuthenticationTests` e `DiscoveryTests`. Plano B: conferir só `error="invalid_token"`.
4. **CI, "Keycloak fora do ar":** supõe que o nome `keycloak` falhe rápido no DNS com o container parado (`--max-time 90`).
5. **CI, descoberta de dentro da rede:** usa `curlimages/curl:latest` e o nome de rede `lkd-autenticacao-jwt-9-net_default`. Se o `jwks_uri` sair
   com `localhost:8180`, vale o plano B da spec (o smoke também falharia em todo caso com token).
6. **`RequireClaimDoesNotSplitScopesTests`:** supõe que registrar a policy de novo com o mesmo nome substitua a anterior.

## Divergências conscientes

- **`OnAuthenticationFailed` com WARN** (não estava na spec do lado .NET): sem ele, a queda do emissor não deixa rastro no log. Reconhece os
  códigos IDX10500 e IDX10204 no começo da mensagem.
- **Testes a mais:** RS512, "o que passaria com os padrões do .NET" (3 minutos e RS512), descoberta, rotação e emissor fora do ar com um
  Keycloak falso em memória.
- **`tokenUrl` do Swagger** sai do emissor configurado, e não de um texto fixo (o Java faz igual).
- `AUTH_LOG_LEVEL` no compose, para ver por que um token foi recusado.
- O binder de `decimal` do #7 saiu: só existia para `minPrice` e `maxPrice`.
- O passo "documento antigo" do CI do #7 saiu; o caso continua coberto por teste.
- Do #8 nada foi trazido (a validação dele diz que nada virou padrão), nem o `WaitQueueSize`.

## Paridade com o Java (o orquestrador confere)

Lido no repo Java enquanto ele era escrito (31/12), já igual: `detail` dos três casos, header do 403, log de startup, descrição dos scopes no
Swagger, `tokenUrl` pelo emissor, campos do `/api/auth/me`.

Bordas fora do smoke em que os lados **podem divergir**:

- `Authorization: Bearer` sem token: aqui vale como ausente (`Missing`); no Spring, provável `invalid_token`.
- Token com `scope` **e** `scp`: aqui os dois somam; o conversor do Spring usa só o primeiro que achar.
- Rotação de chave: primeira requisição 401 aqui; no Spring, o Nimbus busca na hora (conhecimento da biblioteca, não conferido na fonte dela).
- Chave retirada do JWKS: vale mais 1 h aqui.

## O que quebrou no CI (preenchido pelo orquestrador)

Verde no **2º ciclo**, com 226 testes. O smoke já tinha passado inteiro no 1º.

- **Ciclo 1 (vermelho)**: https://github.com/LeaoSomogyi/lkd-autenticacao-jwt-9-net/actions/runs/52961854725. Falhou 1 teste, `Invalid_token_returns_401("wrong audience")`: esperava `The audience 'other-api' is invalid`.
  Pela fonte da IdentityModel 8.19.2 (`Validators.cs`), a exceção só leva o valor recusado com o switch `DoNotScrubExceptions`; sem ele, o JwtBearer escreve `'(null)'`. Corrigido o teste,
  e a pegadinha entrou no README. **Lição:** o texto do `error_description` depende do que a biblioteca resolve ocultar; conferir na tag antes de fixar em teste.
- **Ciclo 2 (verde)**: https://github.com/LeaoSomogyi/lkd-autenticacao-jwt-9-net/actions/runs/52962873237 · **ciclo 3 (verde, só numeração do README)**: https://github.com/LeaoSomogyi/lkd-autenticacao-jwt-9-net/actions/runs/52963576932
- **`main`**: https://github.com/LeaoSomogyi/lkd-autenticacao-jwt-9-net/actions/runs/52963920806

Mudança do orquestrador antes do 1º push: a ressalva de que o "só RS256" do Spring vale com `jwk-set-uri`.

Confirmado no container (iguais nos dois): o `jwks_uri` sai com `keycloak:8080` de dentro da rede e o `issuer` com `localhost:8180` (o plano B não foi preciso); realm importado de primeira, com
`sub`, `aud: lkd-api` e `scope` limpo; com o Keycloak parado e o app recriado, rota pública 200 e protegida 401.

**Não validado no CI:** os dois apps no MESMO Mongo e com o mesmo Keycloak (compose central, profile `auth`), o botão Authorize do Swagger no navegador (CORS) e o k6.
