# validacao-java: post #9, autenticação JWT (lkd-autenticacao-jwt-9-java)

Escrito SEM Maven Central e SEM Docker Hub: **`mvn verify` não rodou e nenhum container subiu.** JDK local 21 (o projeto pede 25).

**O que foi checado aqui**
- **Tipos:** `javac -sourcepath` contra os clones (Boot 4.2.1, Spring Security 7.2.1, Framework 7.1.1, Nimbus 10.9.1, springdoc 3.3.1...). Zero erros em
  `src/main` e `src/test`; dois erros plantados de propósito foram acusados.
- **Execução parcial:** as mesmas bibliotecas compiladas do fonte com o ECJ. De 128 execuções, **115 passaram**. As 13 que falharam são do
  ambiente: 8 por falta do Kotlin (`Sort.by(Product::getId)`), 3 por falta do Hibernate Validator e 2 por falta do springdoc. Não equivale ao CI:
  - Testes da API: a cadeia de filtros **de verdade** do Spring Security, com o nosso `SecurityConfig`, num contexto montado à mão (sem Boot, sem
    `@TestBean`, sem o `application.yml`).
  - `BootJwtDecoderTest`: o decoder montado pela autoconfiguração **de verdade** do Boot, sem adaptação.
  - Os padrões do Spring também foram executados: sem o `logout().disable()`, `GET /logout` dá 302 (o teste acusa); sem os ajustes do Keycloak fora do ar, as
    duas exceções escapam da cadeia (viram 500).
  - **Fora da conta, por falta de biblioteca aqui:** `OpenApiTest`, `WebSliceTest` (o cenário do Keycloak fora do ar foi reproduzido à mão, com as duas
    exceções), `BigDecimalDigitsValidatorTest`, `ValidationApiTest`, e os de repository e índices, que vieram do #8 sem mudança.
- `smoke.sh`, `load.js` e `lkd-realm.json` iguais aos fornecidos (`cmp`), nenhum erro encontrado na leitura. YAML e XML por parser, `bash -n` em cada `run:`, links e
  âncoras do README, quatro diagramas renderizados e olhados.

## Conferido (não é mais incerteza)

| Ponto da spec | Resultado |
|---|---|
| Texto do 403 | igual ao da spec, caractere por caractere. Executado |
| 401 sem token | `Bearer resource_metadata="<base>/.well-known/oauth-protected-resource"`. Executado |
| `FACTOR_BEARER` | presente ao lado de `SCOPE_...`. Executado |
| `jwk-set-uri` vazio | o Boot usa `hasText`: vale a descoberta, preguiçosa. Executado |
| Ordem dos filtros no MockMvc | a do Boot (`FilterRegistrationBeans`), então o correlation id vem antes, como em produção. Lido |
| `ProblemDetail` com o `JsonMapper` do contexto | o mixin é registrado pelo `JacksonAutoConfiguration`. Lido |
| JWKS | uma busca para vários tokens; `kid` desconhecido busca de novo e aceita a chave nova. Executado |
| HS256 com a chave pública, `alg: none` | recusados também pelo decoder de produção. Executado |

## Imprecisões da spec (implementado o correto)

1. **Keycloak fora do ar tem DOIS caminhos para o 500.** O da spec (`setRethrowAuthenticationServiceException(false)`) só cobre o `jwk-set-uri` (Docker). Só com
   `issuer-uri` (app no host), a falha da descoberta é `JwtDecoderInitializationException`, que não é `JwtException` nem `AuthenticationException` e escapa de tudo. O
   `SecurityConfig` traduz essa exceção em volta do decoder do Boot, com `jwt.decoder(...)`.
2. **"Só RS256" vale com `jwk-set-uri`.** Só com `issuer-uri`, os algoritmos aceitos são os das chaves publicadas no JWKS, e o Boot ignora a propriedade
   `jws-algorithms`. HMAC não entra em nenhum dos dois.
3. **CSRF ligado não quebra escrita COM token:** o `oauth2ResourceServer()` já dispensa do CSRF as requisições com Bearer. O que muda é a escrita sem token: 403 em vez de 401.
4. **`setAuthorityPrefix`:** há também a propriedade do Boot `...jwt.authority-prefix`, que o README cita.

## Incertezas (da mais para a menos provável de quebrar)

1. **`OpenApiTest`:** `security[0].OAuth2` como lista vazia no `/api/auth/me`, e `parameters` ausente (o springdoc deveria esconder `@AuthenticationPrincipal` e
   `Authentication`). Plano B: ver o JSON impresso em "Respostas reais".
2. **`@TestBean` do `JwtDecoder` por tipo:** o bean trocado é um `SupplierJwtDecoder` da autoconfiguração. Plano B: `name = "jwtDecoderByIssuerUri"`.
3. **`WebSliceTest`:** supõe o `JsonMapper` na fatia e que `@Import(SecurityConfig)` desligue a cadeia padrão. Plano B: `@SpringBootTest` com `@MockitoBean JwtDecoder`.
4. **Passo do CI "O 400 do firewall":** supõe que `//` no caminho dê 400 através do Tomcat. Se vier outro código, o app não tem culpa.
5. **`grep` no healthcheck do Keycloak:** a imagem é mínima, mas o `kc.sh` dela já usa `grep`.
6. **`jwks_uri` interno** no passo da descoberta: só confere o Keycloak; este app não usa o documento no Docker.
7. **429 do Maven Central:** re-run do job.

## Divergências conscientes

- `dispatcherTypeMatchers(ERROR).permitAll()`: sem ele, as regras valem para o despacho a `/error`, e um 400 do firewall chega como 401.
- `logout().disable()`: com o CSRF desligado, o padrão atende `GET /logout` com redirect, furando o padrão fechado.
- `NimbusJwtEncoder.withKeyPair(...)` (Security 7) no lugar de `ImmutableJWKSet` + `JwsHeader`: mesmo resultado, menos código.
- `BootJwtDecoderTest` (peça nova): o decoder de teste usa uma CÓPIA dos validadores; este submete o de produção aos mesmos tokens.
- O `scopes` do `/api/auth/me` ignora item vazio: dois espaços seguidos no claim virariam uma authority `SCOPE_` vazia.
- Repository, service e testes de CRUD vieram do #8, que já tinha o recorte do #7 pedido aqui (sem busca nem estatísticas).
- O README não repete a explicação de validação e paginação.

## Paridade com o .NET (o orquestrador confere)

| Entrada | Java | .NET (lido no código ou na biblioteca) |
|---|---|---|
| Token **sem `exp`** | **aceito**, com `expiresAt: null` | 401 (`RequireExpirationTime`) |
| `typ: at+jwt` no header (RFC 9068) | 401 (`JwtTypeValidator`) | aceito, `ValidTypes` é nulo por padrão |
| Claims `scope` e `scp` juntos | vale só o `scope` | os dois são somados |
| `kid` desconhecido após rotação | passa na mesma requisição | a primeira leva 401 (README do irmão) |
| Keycloak fora do ar com o app já aquecido | recusa depois de 5 min (cache do Nimbus, sem tolerância a queda) | segue com o que tinha |
| Log de Keycloak fora do ar | `Token recusado sem ser conferido: ...` | `Sem as chaves do emissor, ...` |
| `Authorization: Basic ...` | `Missing bearer token.` | não conferido |
| `HEAD` nas rotas públicas, sem token | 401 (a regra é só para GET) | não conferido |
| Headers de segurança (`Cache-Control: no-store`, `X-Frame-Options`...) | em toda resposta | não há |

Nenhuma passa pelo smoke. As duas primeiras são diferenças reais de segurança por padrão: o README do Java mostra como exigir o `exp`.

## O que quebrou no CI (preenchido pelo orquestrador)

Nada. Verde no **1º ciclo**, com 174 testes. Nenhuma das incertezas acima se confirmou.

- **Branch**: https://github.com/LeaoSomogyi/lkd-autenticacao-jwt-9-java/actions/runs/52961848523
- **`main`**: https://github.com/LeaoSomogyi/lkd-autenticacao-jwt-9-java/actions/runs/52963916646

Confirmado no container (iguais nos dois): o `jwks_uri` sai com `keycloak:8080` de dentro da rede e o `issuer` com `localhost:8180` (o plano B não foi preciso); realm importado de primeira, com
`sub`, `aud: lkd-api` e `scope` limpo; com o Keycloak parado e o app recriado, rota pública 200 e protegida 401.

**Não validado no CI:** os dois apps no MESMO Mongo e com o mesmo Keycloak (compose central, profile `auth`), o botão Authorize do Swagger no navegador (CORS) e o k6.
