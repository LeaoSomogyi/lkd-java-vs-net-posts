# Post #6 — Validação e tratamento de erros (Bean Validation x DataAnnotations e FluentValidation)

| | |
|---|---|
| **Java** | [lkd-validacao-erros-6-java](https://github.com/LeaoSomogyi/lkd-validacao-erros-6-java) — Spring Boot 4.2.1 / Java 25 / Hibernate Validator 9.1 |
| **.NET** | [lkd-validacao-erros-6-net](https://github.com/LeaoSomogyi/lkd-validacao-erros-6-net) — ASP.NET Core 10 / DataAnnotations (padrão) e FluentValidation 12.2 (`VALIDATION_ENGINE=FluentValidation`) |
| **Swagger** | Java: http://localhost:8081/swagger · .NET: http://localhost:8082/swagger (Authorize → `lkd-demo-key`) |
| **Post** | [linkedin.md](linkedin.md) · carrossel: `carrossel.pdf` (_a produzir_) |
| **Status** | ✅ CI verde (65 testes Java / 119 testes .NET, Docker, Swagger e smoke test, no .NET com os dois motores) · ✅ validação local e k6 (21/12/2026) |

## O problema

O caminho feliz de uma API é parecido em qualquer stack. O que diferencia uma API boa de usar é o que ela responde quando algo dá
errado: diz **quais** campos falharam? Um SKU repetido é 400, 409 ou 500? O JSON quebrado e a rota que não existe respondem no
mesmo formato? A mensagem da exceção vaza?

Os dois repos são a **mesma API**, com as mesmas regras, as mesmas mensagens e o mesmo corpo de erro: **ProblemDetails**
([RFC 9457](https://www.rfc-editor.org/rfc/rfc9457)). O mesmo smoke test passa nos três motores de validação.

```json
{
  "type": "https://tools.ietf.org/html/rfc9110#section-15.5.1",
  "title": "One or more validation errors occurred.",
  "status": 400,
  "detail": "See the 'errors' field for details.",
  "instance": "/api/products",
  "errors": {
    "name": ["name is required"],
    "price": ["price must have at most 6 integer digits and 2 decimals"],
    "sku": ["sku is required", "sku must be 3 to 20 characters: A-Z, 0-9 or '-'"],
    "stock": ["stock must be between 0 and 100000"]
  },
  "correlationId": "057fc36d-5c15-45c8-9b97-1c0ee6b750d9"
}
```

(Resposta real do Java no CI. No .NET o corpo é o mesmo, com um `traceId` a mais, padrão do framework.)

## As mesmas regras, em três jeitos

| Regra | Bean Validation (Java) | DataAnnotations (.NET) | FluentValidation (.NET) |
|---|---|---|---|
| Obrigatório (texto) | `@NotBlank` | `[Required]` | `NotEmpty()` |
| Tamanho | `@Size(max = 100)` | `[MaxLength(100)]` | `MaximumLength(100)` |
| Formato | `@Pattern` | `[RegularExpression]` | `Matches` |
| Maior que zero | `@DecimalMin(inclusive = false)` | `[Range(MinimumIsExclusive = true)]` | `GreaterThan(0)` |
| 6 inteiros e 2 decimais | `@Digits(6, 2)` | **à mão** (`[DecimalDigits]`) | `PrecisionScale(8, 2, true)` |
| Faixa | `@Min` + `@Max` | `[Range]` | `InclusiveBetween` |
| Entra no pipeline sozinho? | sim, com `@Valid` | sim, com `[ApiController]` | **não**: um filtro à mão |
| Aparece no OpenAPI? | sim | sim | **não** |

O FluentValidation tira a regra de dentro do DTO: vira uma classe testável, que aceita condição e serviço injetado. O pacote que o
ligava ao MVC sozinho (`FluentValidation.AspNetCore`) está
[depreciado](https://github.com/FluentValidation/FluentValidation/issues/1960), então o repo faz essa ligação com um action filter. E o
`AddValidation()` nativo do .NET 10 é só para Minimal APIs; aqui a série usa Controllers.

## O que um lado tem pronto e o outro precisa codar à mão

| Recurso | Tem pronto | Do outro lado, à mão |
|---|---|---|
| **400 com a lista de campos** | **.NET**: o `[ApiController]` devolve `ValidationProblemDetails` com `errors` | **Spring**: o padrão é só `"detail": "Invalid request content."`. Dois overrides (corpo e parâmetros) montam o `errors` |
| **Exceção que já sabe o próprio erro** | **Spring**: `extends ErrorResponseException` com status, title, detail e extensões. Nenhum handler | **.NET**: um `switch` por tipo de exceção num `IExceptionHandler` |
| **Limite de dígitos** | **Bean Validation** e **FluentValidation** | **DataAnnotations**: um atributo próprio |
| **Erro do banco traduzido** | **Spring Data**: `DuplicateKeyException` | **.NET**: conferir `ServerErrorCategory.DuplicateKey` no erro do driver |

**O 409 no Spring é a própria exceção:**

```java
public class DuplicateSkuException extends ErrorResponseException {
    public DuplicateSkuException(String sku) {
        super(HttpStatus.CONFLICT, problem(sku), null); // status, title, detail e a extensão "sku"
    }
}
```

**No .NET é uma linha de uma tabela central:**

```csharp
DuplicateSkuException duplicate => new ProblemDetails
{
    Status = StatusCodes.Status409Conflict,
    Title = "SKU already exists",
    Detail = duplicate.Message,
    Extensions = { ["sku"] = duplicate.Sku },
},
```

Cada escolha tem seu preço. No Spring, o erro está junto da exceção, mas a classe de domínio passa a conhecer HTTP. No .NET, o
domínio fica limpo e a lista de "o que vira o quê" cabe numa tela, mas alguém precisa lembrar de atualizá-la.

## SKU duplicado sem corrida

Perguntar "esse SKU já existe?" antes de gravar parece certo, até duas requisições perguntarem ao mesmo tempo. As duas ouvem "não" e
as duas gravam. Quem garante é o **índice único** no Mongo: o repository grava direto, traduz a recusa do banco em
`DuplicateSkuException`, e ela vira 409. Nenhum `try/catch` no controller. Um `MustAsync` do FluentValidation consultando o banco teria a
mesma corrida.

## Quem responde primeiro: 401 ou 400?

Do post #1 ao #5, um `POST` sem chave **e** com corpo inválido dava 401 no Java e 400 no .NET. O motivo é a posição no pipeline: o
`HandlerInterceptor` do Spring roda antes da leitura do corpo, e o nosso action filter do .NET rodava depois da validação.

Neste post os dois respondem **401**. No .NET, a checagem da chave virou um **authorization filter**, que roda antes do model binding:
quem não tem a chave não descobre nem quais campos existem.

## Pegadinhas

1. **`@Digits` conta zeros à direita num `BigDecimal`.** `10.500` seria recusado por ter três casas. O repo Java registra um validador
   próprio para `BigDecimal` **sem trocar a anotação** no DTO, um gancho do Bean Validation que vale conhecer.
2. **O `When()` do FluentValidation vale para a cadeia inteira.** Em `NotEmpty().Matches(...).When(...)`, a condição desliga também o
   `NotEmpty`, e o campo vazio passa sem erro. O conserto é `ApplyConditionTo.CurrentValidator`.
3. **No .NET, o `$` da regex aceita uma quebra de linha no fim.** `"KB-001\n"` passaria no `Matches("^...$")`. Use `\z`.
4. **`decimal Price` nunca falha no `[Required]`.** Sem o campo no JSON, vira `0` em silêncio. Use `decimal?`.
5. **Dois motores ligados = mensagem em dobro.** Com o FluentValidation ativo, os atributos do DTO continuariam validando. O
   `SuppressChildValidationMetadataProvider`, do próprio MVC, resolve.
6. **O 404 de rota e o 405 do .NET saem com corpo vazio** até você ligar `UseStatusCodePages()` + `AddProblemDetails()`.
7. **No Spring Framework 7, o `type` não é mais escrito por padrão, e no 7.1 o `instance` também não é preenchido.** Um override do
   `createResponseEntity` cobre os dois.
8. **`@Validated` na classe do controller muda a exceção.** Quem valida passa a ser o proxy AOP, a exceção vira
   `ConstraintViolationException` e, sem handler, o cliente recebe 500.

## Pontos fortes de cada lado

**Spring Boot**
- A exceção carrega o próprio erro: criar um 409 novo é criar uma classe.
- `ResponseEntityExceptionHandler`: 404 de rota, 405 e 415 já saem em ProblemDetails, com `detail`, num ponto único para ajustar.
- Bean Validation é um padrão extensível: dá para trocar o validador de uma anotação sem tocar no DTO.

**ASP.NET Core**
- O 400 com a lista de campos vem pronto, no formato que muitos clientes já conhecem.
- Um gancho só (`CustomizeProblemDetails`) alcança o MVC, as rotas sem resposta e as exceções.
- Dá para escolher entre atributos e FluentValidation sem mudar uma vírgula do contrato.

## Performance

O k6 aqui pergunta **quanto custa errar**: cada iteração faz um GET que dá certo e quatro chamadas que falham de propósito (400 de
validação, 404, 409 e JSON quebrado), com 50 VUs por 30 s, 2 CPUs e 1 GB por app. O .NET roda duas vezes, uma por motor.

| Stack | req/s (mín–máx) | p50 | p95 | p99 (mín–máx) |
|---|---|---|---|---|
| Spring Boot 4 (Bean Validation) | 4.235 (3.267–4.684) | 2,7 ms | 76,1 ms | 88,3 ms (85,1–92,0) |
| ASP.NET Core 10 (DataAnnotations) | 23.833 (21.089–25.132) | 1,4 ms | 4,1 ms | 21,6 ms (15,9–27,1) |
| ASP.NET Core 10 (FluentValidation) | 22.327 (21.519–22.672) | 1,5 ms | 4,6 ms | 24,0 ms (21,2–24,4) |

p95 por tipo de resposta:

| Chamada | Spring Boot 4 | .NET (DataAnnotations) | .NET (FluentValidation) |
|---|---|---|---|
| GET que dá certo (200) | 78,2 ms | 4,6 ms | 5,1 ms |
| 4 campos inválidos (400) | 72,5 ms | 3,1 ms | 3,5 ms |
| Produto inexistente (404) | 78,9 ms | 4,7 ms | 5,2 ms |
| SKU duplicado (409) | 77,3 ms | 4,8 ms | 5,5 ms |
| JSON quebrado (400) | 71,9 ms | 3,2 ms | 3,5 ms |

Medianas das rodadas 2 a 5 (a 1 é warmup), 5 rodadas por configuração alternando a ordem, `down -v` entre rodadas, 21/12/2026,
Apple M5, Docker 29.9.3, k6 v2.4.0, 2 CPUs e 1 GB por app, Java 25 (G1) e .NET 10.0.16. **Cada rodada começa com o container frio.**

### Frio x quente

Mais 5 rodadas por configuração, alternando a ordem: `down -v`, uma carga de 30 s para aquecer e, no mesmo container, a carga
medida. Medianas das rodadas 2 a 5.

| Configuração | req/s frio | req/s quente (mín–máx) | p95 frio | p95 quente | p99 frio | p99 quente |
|---|---|---|---|---|---|---|
| Spring Boot 4 (Bean Validation) | 4.235 | 21.127 (19.371–21.345) | 76,1 ms | 2,8 ms | 88,3 ms | 50,7 ms |
| ASP.NET Core 10 (DataAnnotations) | 23.833 | 24.076 (18.582–25.092) | 4,1 ms | 3,3 ms | 21,6 ms | 18,2 ms |
| ASP.NET Core 10 (FluentValidation) | 22.327 | 21.853 (14.869–25.178) | 4,6 ms | 3,6 ms | 24,0 ms | 21,1 ms |

p95 quente por tipo de resposta:

| Chamada | Spring Boot 4 | .NET (DataAnnotations) | .NET (FluentValidation) |
|---|---|---|---|
| GET que dá certo (200) | 3,5 ms | 3,4 ms | 3,7 ms |
| 4 campos inválidos (400) | 2,1 ms | 2,5 ms | 2,7 ms |
| Produto inexistente (404) | 3,5 ms | 3,5 ms | 3,8 ms |
| SKU duplicado (409) | 2,9 ms | 3,8 ms | 4,0 ms |
| JSON quebrado (400) | 2,2 ms | 2,5 ms | 2,8 ms |

- **Frio, o .NET fez muito mais requisições.** Nos primeiros 30 s o JIT do Java ainda está aquecendo.
- **Quente, a distância quase some:** as faixas de req/s se sobrepõem. O p95 do Java ficou um pouco menor e o p99, bem maior.
- **DataAnnotations x FluentValidation:** faixas sobrepostas, frio e quente. Não dá para apontar diferença.

**Compare fria com fria e quente com quente.**

> **Ressalva:** no 404 e no 409 entram a ida ao Mongo e o log de cada stack, não só o custo da exceção.

## Como reproduzir

```bash
# na raiz deste repositório. O "down -v" importa: o volume dos posts anteriores tem SKUs repetidos,
# e com eles o índice único não é criado (os apps sobem com um WARN, mas o 409 não funciona).
docker compose down -v
export POST=validacao-erros-6 POST_DIR=06-validacao-erros
docker compose up --build -d

# todos os campos inválidos: compare as duas respostas
for p in 8081 8082; do
  curl -s -X POST http://localhost:$p/api/products -H 'Content-Type: application/json' -H 'X-Api-Key: lkd-demo-key' \
    -d '{"name":"","sku":"   ","price":0.001,"stock":-1}' | jq
done

# carga, um lado de cada vez
docker compose --profile perf run --rm k6-java
docker compose --profile perf run --rm k6-net

# o .NET de novo, agora com o FluentValidation
NET_VALIDATION_ENGINE=FluentValidation docker compose up -d --force-recreate net
NET_VALIDATION_ENGINE=FluentValidation docker compose --profile perf run --rm k6-net
```

## Fontes

- [Respostas de erro no Spring MVC](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-ann-rest-exceptions.html) e [validação no Spring MVC](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-validation.html)
- [Depreciação do FluentValidation.AspNetCore](https://github.com/FluentValidation/FluentValidation/issues/1960)
- [.NET 10.0.16, dezembro de 2026](https://devblogs.microsoft.com/dotnet/dotnet-and-dotnet-framework-december-2026-servicing-updates/)
- Código-fonte nas tags usadas: [Spring Framework 7.1.1](https://github.com/spring-projects/spring-framework/tree/v7.1.1), [ASP.NET Core 10.0.16](https://github.com/dotnet/aspnetcore/tree/v10.0.16), [FluentValidation 12.2.0](https://github.com/FluentValidation/FluentValidation/tree/12.2.0)
