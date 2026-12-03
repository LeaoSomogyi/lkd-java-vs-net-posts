# Padrão da série: Swagger / OpenAPI

Vale para TODOS os posts, a partir do #1. O contrato é idêntico nos dois lados:

| Item | Valor |
|---|---|
| Swagger UI | `GET /swagger` |
| Documento OpenAPI (JSON) | `GET /openapi/v1.json` |
| Título | `lkd-<tema>-<n>-java` / `lkd-<tema>-<n>-net`, versão `v1`, descrição em pt-BR com link para o repo irmão |
| Segurança | esquema `ApiKey` (`type: apiKey`, `in: header`, `name: X-Api-Key`), aplicado só nas operações que exigem a chave, para o botão **Authorize** funcionar |
| Ambiente | habilitado sempre (é um projeto de estudo), inclusive no Docker |
| Exemplos | DTOs de request com exemplo (`Teclado`, `KB-001`, `199.90`, `10`) |

## Java (Spring Boot 4)
- `org.springdoc:springdoc-openapi-starter-webmvc-ui`, na linha **3.x** (a compatível com Spring Boot 4; confira a versão estável mais recente).
- `application.yml`: `springdoc.api-docs.path=/openapi/v1.json` e `springdoc.swagger-ui.path=/swagger`.
- Bean `OpenAPI` com `info` + `SecurityScheme` ApiKey; `@SecurityRequirement(name = "ApiKey")` nos métodos de escrita.
- O `ApiKeyInterceptor` e os filtros não podem bloquear `/swagger*`, `/v3/**`, `/openapi/**`.

## .NET 10 (ASP.NET Core)
- Documento: `Microsoft.AspNetCore.OpenApi` nativo (`builder.Services.AddOpenApi()` + `app.MapOpenApi()`, que já serve `/openapi/v1.json`).
- UI: `Swashbuckle.AspNetCore.SwaggerUI` (só a UI) com `app.UseSwaggerUI(o => { o.SwaggerEndpoint("/openapi/v1.json", "v1"); o.RoutePrefix = "swagger"; })`.
- Esquema ApiKey via document transformer + operation transformer (ou `IOpenApiOperationTransformer`) que marca as actions com `[RequireApiKey]`.
- Controllers continuam MVC (sem Minimal API); `MapOpenApi` é endpoint de infraestrutura, permitido.

## Smoke test (scripts/smoke.sh, idêntico nos dois)
```bash
code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/openapi/v1.json")
[ "$code" = 200 ] || fail "openapi devolveu $code"
jq -e '.paths["/api/products"] and .components.securitySchemes.ApiKey' "$body" >/dev/null || fail "openapi sem /api/products ou sem esquema ApiKey"
ok "openapi"
code=$(curl -s -L -o /dev/null -w '%{http_code}' "$BASE_URL/swagger")
[ "$code" = 200 ] || fail "swagger ui devolveu $code"
ok "swagger ui"
```

## README (seção "Como rodar")
Linha com o link do Swagger (`http://localhost:8081/swagger` no Java, `:8082` no .NET) e um passo-a-passo de 3 linhas: Authorize → `lkd-demo-key` → testar o POST.

## Conteúdo de bônus para o post
springdoc (biblioteca da comunidade, gera por reflexão em runtime) vs `Microsoft.AspNetCore.OpenApi` (nativo desde o .NET 9; o template deixou de trazer o Swashbuckle). Vale uma nota no artigo.
