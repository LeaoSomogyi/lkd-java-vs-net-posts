# NOTES-net: pontos para validar no primeiro build (lkd-middlewares-1-net)

Escrito SEM .NET SDK e SEM acesso ao NuGet (nada foi compilado nem testado). Revisei cada arquivo duas vezes.
Ordem abaixo: do mais para o menos provável de quebrar.

## Para rodar primeiro
```bash
cd lkd-middlewares-1-net
dotnet test                      # ou: docker run --rm -v "$PWD":/src -w /src mcr.microsoft.com/dotnet/sdk:10.0 dotnet test
docker compose up --build
docker compose --profile perf run --rm k6
```

## Incertezas de compilação / API

1. **Ambiguidade `FirstOrDefaultAsync` / `ToListAsync` (MongoDB.Driver x .NET 10).** O .NET 10 trouxe
   `System.Linq.AsyncEnumerable` para a BCL, e `System.Linq` é implicit using. Se o `IFindFluent<T>` do driver
   3.5.0 implementar `IAsyncEnumerable<T>`, as chamadas em `MongoProductRepository` ficam ambíguas (CS0121).
   Acho que NÃO implementa, mas se der erro: chamar explicitamente
   `IAsyncCursorSourceExtensions.FirstOrDefaultAsync(find, ct)` / `.ToListAsync(...)` ou usar
   `using System.Linq;` com alias. Só afeta `Repositories/MongoProductRepository.cs`.
2. **`SystemTextJsonValidationMetadataProvider`** (namespace `Microsoft.AspNetCore.Mvc.ModelBinding.Metadata`,
   .NET 7+). É ele que deixa as chaves de `errors` em camelCase (`name` em vez de `Name`). Teste
   `Post_with_invalid_body_returns_400_with_camelCase_errors` cobre.
3. **`CustomizeProblemDetails` aplicado também pelo `DefaultProblemDetailsFactory`** (400 do `[ApiController]` e
   401 do `ApiKeyFilter`). Pelo que sei, desde o .NET 7 o factory chama `ProblemDetailsOptions.CustomizeProblemDetails`.
   Se não chamar, o 400/401 sai sem `correlationId`/`instance`/`detail` (os testes `AssertProblem` pegam). Plano B:
   `services.Configure<ApiBehaviorOptions>(o => o.InvalidModelStateResponseFactory = ...)` e enriquecer à mão no filtro.
4. **`ValidationProblemDetails : HttpValidationProblemDetails`** (o `is HttpValidationProblemDetails` em
   `ProblemDetailsCustomization` que coloca o `detail` "See the 'errors' field for details."). Acredito que é assim
   desde o .NET 7.
5. **`RangeAttribute.MinimumIsExclusive`** (.NET 8+) em `decimal?` com operandos `double` — usado para `price > 0`.
6. **`FilterCollection.AddService<T>()`** — existe; a variante com `order` é citada só em comentário/README.
7. **`IProblemDetailsService.TryWriteAsync`** (.NET 8+) e `ProblemDetailsContext.Exception` (.NET 8+).
8. **`[GeneratedRegex]` em classe `partial` com primary constructor** (`CorrelationIdMiddleware`) — deve compilar
   (C# 12+). Ancoragem `\z` em vez de `$` de propósito.
9. **`public partial class Program { }`**: o .NET 10 já gera `public partial class Program` via source generator;
   a declaração explícita só deve gerar no máximo um diagnóstico informativo (ASP0027?). Se incomodar, remover.
10. **Comportamento .NET 10 do `ExceptionHandlerMiddleware`**: assumi que, quando o `IExceptionHandler` retorna
    `true`, o middleware não loga a exceção (por isso o `GlobalExceptionHandler` loga). Se ainda logar, aparece log
    duplicado — inofensivo.
11. **Headers no 500**: os testes assumem que `Response.Clear()` (feito pelo `ExceptionHandlerMiddleware`) NÃO remove
    callbacks de `OnStarting` — então `X-Correlation-Id` e `X-Elapsed-Ms` aparecem no 500. Tenho alta confiança; é
    um dos pontos centrais do post, vale conferir com `curl -i /api/pipeline/boom`.
12. **Pacotes**: versões pinadas pela spec (MongoDB.Driver 3.5.0, Test.Sdk 17.14.1, xunit 2.9.3,
    runner 3.1.4, Mvc.Testing 10.0.0). Possíveis warnings NU190x de auditoria em transitivos do driver — só warning.
13. **`DateTime` UTC**: o JSON deve sair como `"2026-12-03T01:00:00.123Z"`. `createdAt` é truncado em ms no service.
    Conferir que um documento criado pelo Java (Instant, `_class` ausente) é lido sem erro e vice-versa
    (`price` como `NumberDecimal`, `stock` int32).

## Paridade com o repo Java (alinhado conforme NOTES-java.md)

- `perf/load.js` **byte a byte igual** ao do Java (copiado; `cmp` ok). Compose do k6 igual ao do Java:
  `BASE_URL=http://app:8080`, `STACK=aspnetcore-10`, `RESULTS_DIR=/perf/results`, `./perf:/perf`, `user: root`.
- ProblemDetails: `type` rfc9110 15.5.1/15.5.2/15.5.5/15.6.1 (explícitos no código, constantes em `ProblemTypes`);
  títulos/detail iguais aos do Java (404 "Product not found" / "Product '<id>' was not found."; 401 "Unauthorized" /
  "Missing X-Api-Key header." | "Invalid X-Api-Key header."; 500 "Internal Server Error" / "An unexpected error
  occurred. Use the correlationId to find the details in the logs."; 400 "One or more validation errors occurred." /
  "See the 'errors' field for details.").
- `errors`: chaves camelCase, mensagens idênticas ao `ProductRequest.java`.
- `X-Elapsed-Ms`: `"0.00"` InvariantCulture (ex. `12.48`).
- Correlation id: `^[A-Za-z0-9._-]{1,64}\z`, senão novo GUID. API key: `CryptographicOperations.FixedTimeEquals`.
- Trace: `ApiKeyFilter(skipped: GET|ok|rejected)`. Passos esperados no `/api/pipeline/trace`:
  `CorrelationIdMiddleware, RequestTimingMiddleware, Routing, ApiKeyFilter(skipped: GET), PipelineController.Trace`.
- **Diferença INTENCIONAL**: POST sem chave + corpo inválido → .NET **400** (filtro com Order 0 roda depois do
  `ModelStateInvalidFilter` -2000), Java **401**. Documentado no README (Pegadinha 4) e coberto por teste.

## Diferenças residuais (não bloqueantes)

- O ProblemDetails do ASP.NET Core inclui `traceId` automaticamente; o do Spring não.
- O passo de "framework" no trace é `Routing` (.NET) vs `DispatcherServlet` (Java).
- Compose do .NET publica a porta do Mongo (`${MONGO_PORT:-27017}`); o do Java não publica. Sem conflito.
- Nomes de env da app diferem por idioma de config: `ConnectionStrings__MongoDb`/`App__ApiKey` (.NET) vs
  `MONGODB_URI`/`APP_API_KEY` (Java).

## Swagger / OpenAPI (branch `feat/swagger`)

Validado com .NET SDK 10.0.404 e Docker: `dotnet test` 29/29, smoke verde (incluindo `openapi` e `swagger ui`),
assets do `/swagger` 200, imagem construída pelo mesmo Dockerfile (sem alterações), `docker compose down -v` no fim.
Pacotes: `Microsoft.AspNetCore.OpenApi` 10.0.15 e `Swashbuckle.AspNetCore.SwaggerUI` 11.0.1.

### O que quebrou ou saiu errado, e a correção (`Configuration/OpenApiExtensions.cs`)

1. **`"security": [{}]`**: `new OpenApiSecuritySchemeReference("ApiKey")` sem o documento compila, não dá erro e
   serializa um requisito VAZIO (o Authorize não enviaria a chave). O smoke não pega. Correção: passar
   `context.Document`; o teste confere o conteúdo do requisito.
2. **Números como `["integer","string"]` + `pattern`** (e `["null","number","string"]` no request): o gerador é fiel
   ao `JsonNumberHandling.AllowReadingFromString` das opções web. Correção: schema transformer (só no documento).
3. **POST e DELETE anunciando `200`**: o documento lê a assinatura, não o `CreatedAtAction`/`NoContent()`.
   Correção: `[ProducesResponseType]` 201/204.
4. **`text/plain`, `text/json`, `application/*+json`**: um media type por formatter do MVC. Correção: operation
   transformer. Não usamos `[Produces]` porque ele altera o runtime, não só o documento.
5. **`OpenApiSchema.Example` obsoleto** (CS0618) em Microsoft.OpenApi 2.x / OpenAPI 3.1: usado `Examples`.
6. **Microsoft.OpenApi 2.x**: os modelos saíram de `Microsoft.OpenApi.Models` para `Microsoft.OpenApi`.
7. **Versão do pacote**: a "estável mais recente" no nuget.org é a 11.0.0, que só tem target `net11.0`.
   Ficamos na 10.0.15.

### Notas

- Não existe atributo nativo de exemplo (equivalente ao `@Schema(example)`): schema transformer ou XML doc
  (`<example>` + `GenerateDocumentationFile`, que também levaria os comentários XML para o documento).
- A UI exibe `199.9` no corpo de exemplo (número do JavaScript); o JSON do documento tem `199.90`.
- `/swagger` responde 301 para `swagger/index.html`. A UI fica depois do correlation id e do timing no pipeline,
  então também recebe os headers e o log; não passa pelo roteamento nem pelo MVC.
- Authorize com a chave demo + Execute no `POST /api/products` devolveu 201 (conferido no navegador pela sessão
  orquestradora, nos dois lados).
- Avisos NU1902/NU1903 (`SharpCompress`, `Snappier`, transitivos do `MongoDB.Driver` 3.5.0): não vêm dos pacotes
  do Swagger, mas valem revisão.

## Dependências com vulnerabilidade (branch `feat/deps-seguranca`)

`MongoDB.Driver` **3.5.0 → 3.14.1** (estável mais recente no nuget.org) em `Directory.Packages.props`. É a única
mudança no repo e **diverge do pin da spec** (3.5.0).

| Transitivo | Antes | Depois | Aviso resolvido |
|---|---|---|---|
| `Snappier` | 1.0.0 | 1.3.1 | NU1903, alta, GHSA-pggp-6c3x-2xmx |
| `SharpCompress` | 0.30.1 | 0.48.1 | NU1902, moderada, GHSA-6c8g-7p36-r338 |

- **Por que subir o driver, e não fixar os transitivos via CPM:** fixar exigiria ligar o transitive pinning (ou
  referências diretas) e rodar o driver 3.5.0 com versões de compressão com que ele não foi publicado. Subir o driver
  é uma linha e traz o conjunto que o próprio pacote declara.
- Validado com .NET SDK 10.0.404 e Docker: `dotnet list package --vulnerable --include-transitive` sem pacotes
  vulneráveis, build Release com 0 warnings, `dotnet test` 29/29, `docker compose up` + `scripts/smoke.sh` (8082)
  verde, `docker compose down -v` no fim. Nenhuma mudança de código.
- Os testes usam repositório fake, então o driver novo foi conferido contra o `mongo:8` real: POST/PUT/GET/DELETE,
  tipos gravados (`ObjectId`, `Decimal128`, `ISODate`) e leitura de um documento com `_class` inserido via `mongosh`.
  O app Java não foi executado nesta validação.
- Os resultados de k6 em `posts/01-middlewares/perf/results/` **não foram medidos de novo** com o driver novo.
- `spec.md` e `prompt-dev-net.md` ainda citam 3.5.0.
