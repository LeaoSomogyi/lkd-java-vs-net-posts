# validacao-net: post #8, concorrência (lkd-concorrencia-8-net)

Escrito SEM .NET SDK, NuGet ou Docker Hub: **nada foi compilado, testado nem executado aqui**.

Validado localmente: sintaxe do C# por parser (tree-sitter, 86 arquivos; não confere tipos), métodos `static` x parâmetro de
construtor primário (CS9105), XML e JSON por parser, YAML do CI e do compose por parser, `docker compose config`, `bash -n` em cada
`run:`, a conta do `jq` dos contadores com dados de exemplo, links e âncoras do README, e os três diagramas renderizados e olhados.
`smoke.sh` e `load.js`: `cmp` ok com os da spec, sem erro encontrado.

## Conferido no código-fonte (tag v10.0.16)

- **Cliente desistiu:** `ExceptionHandlerMiddlewareImpl.HandleException` responde 499 e retorna ANTES de chamar qualquer
  `IExceptionHandler`, quando a exceção é `OperationCanceledException` (ou `IOException`) e `RequestAborted` está cancelado.
- **TestServer propaga o abort:** o token do `HttpClient` chama `ClientInitiatedAbort`, que cancela o `RequestAborted`. O teste usa o
  caminho HTTP inteiro, sem precisar do plano B da spec.
- **503 do rate limiter:** o endpoint continua no contexto, então quem escreve é o writer do MVC, e o `type` sai do
  `ClientErrorMapping`, que inclui o 503 (`#section-15.6.4`).
- **Fila:** o `ConcurrencyLimiter` com `OldestFirst` não deixa quem chega furar a fila. Cancelado na fila, o middleware não chama `OnRejected`.
- **A vaga do export** é devolvida depois do `_next`, e portanto depois que a resposta pode já ter chegado ao cliente. Os testes que
  disparam duas rajadas esperam 200 ms entre elas.

## Incertezas (da mais para a menos provável de quebrar)

1. **Compilação e warnings:** só a sintaxe foi conferida.
2. **`ClientAbortTests`, o 499:** depende de o `HttpClient` com `ResponseHeadersRead` devolver a resposta mesmo com o token cancelado.
   Os contadores são conferidos antes. Plano B: se `await pending` lançar, engolir a exceção e tirar a asserção do 499.
3. **Tempo no CI:** `quote` paralelo entre 190 e 439 ms; `labels` com `waitedMs` máximo de pelo menos 350. Plano B: só aumentar o teto.
4. **Passo "O cliente desistiu":** depende de o Kestrel perceber o fechamento através da porta publicada pelo Docker. Plano B: rodar
   o `curl` em um container na rede do compose.
5. **`OpenApiTests.Quote_documents_the_possible_modes`:** o `enum` é posto por um schema transformer. Plano B: tirar a asserção.

## Imprecisões da spec

1. **Regra dos rótulos entre aspas no Mermaid** não vale para `participant X as ...` do `sequenceDiagram`: as aspas aparecem no
   desenho, e um `#` corta o texto. Nos `flowchart` vale.
2. **Runtime async do .NET 11:** a página citada diz que bibliotecas do próprio ASP.NET Core 11 já são compiladas com ele. O README
   conta isso. O "opcional por projeto" para o código do app veio da spec: a página citada não fala disso, e a página do runtime no
   Microsoft Learn não pôde ser aberta daqui. **Conferir antes de publicar.**
3. **Modo errado com o prazo:** a soma (450 ms) fica a 50 ms do prazo de 500. No `BLOCKING_CALLS=true`, o `quote` pode sair com
   `complete: false`. O CI e o teste só conferem `elapsedMs >= 440`.

## Divergências conscientes

- O binder de `decimal` do #7 saiu: só existia para `minPrice` e `maxPrice`.
- `mode` ganhou `enum` no OpenAPI, além do `pattern`.
- O CI imprime o log do app duas vezes: o passo do modo errado recria o container e apagaria o primeiro.
- A imagem não tem healthcheck (como nos posts anteriores): o passo do modo errado espera o `/health` num laço.
- O nível `Debug` do fornecedor só está ligado em `Development` (`dotnet run`); no Docker, não.

## Paridade com o Java (o orquestrador confere)

- `?mode=%20` (só espaços): 200 aqui, porque o MVC converte em `null`; com `@Pattern` no Java pode dar 400.
- `?slow=1`, `yes`, `on`: 400 aqui; o conversor do Spring aceita.
- `?mode=parallel&mode=turbo`: vale o primeiro (200) aqui; no Spring, um `String` recebe os dois juntos com vírgula, provável 400.
- Prazo estourado no modo bloqueante: `gama` também pode sair `TIMEOUT`.
- `labels` aceita qualquer corpo e o ignora.

## O que quebrou no CI (preenchido pelo orquestrador)

Nada. Verde no **1º ciclo**, com 210 testes. Nenhuma das incertezas acima se confirmou.

- **Branch**: https://github.com/LeaoSomogyi/lkd-concorrencia-8-net/actions/runs/52294447414
- **`main`**: https://github.com/LeaoSomogyi/lkd-concorrencia-8-net/actions/runs/52295037651

Confirmado no container: modo `async` no log; sequencial 461 ms e paralelo 200 ms; prazo cortado em 500 ms; 6 `labels` com `concurrent` máximo 2; 4x 200 e 2x 503 no `export`; cliente que
desistiu = +2 / +1 / +1; `sameThread` `false` em 4 das 5 leituras seguidas; no modo `blocking`, o `quote` "paralelo" levou 452 ms.

**Runtime async do .NET 11 (imprecisão 2 acima):** "opcional por projeto" se apoia em duas fontes secundárias lidas pelo orquestrador (https://codingislove.com/dotnet-11-release/ e
https://blog.elmah.io/new-in-net-11-faster-asp-net-core-apis-with-runtime-async/). A página do runtime no Microsoft Learn não foi aberta.

Pendência fora do código: o primeiro push num repo vazio fez da `feat/concorrencia` a branch padrão, e a API não deixou a rotina trocar (403). O Leão troca com
`gh repo edit LeaoSomogyi/lkd-concorrencia-8-net --default-branch main`. **Lição:** em repo vazio, empurrar a `main` primeiro.

**Não validado no CI:** os dois apps no MESMO Mongo (compose central) e o k6 nos quatro modos.

## Validação local (28/12/2026)

- Build local dos dois repos, `smoke.sh` ok em 8081 e 8082 no mesmo Mongo; testes: 157 Java e 210 .NET, sem falha.
- Interoperabilidade: cada lado lê o que o outro grava. Divergência de formato em datas com milissegundo terminado em zero: Java `.890Z`, .NET `.89Z`.
- k6 nos quatro modos: ver `posts/08-concorrencia/README.md`. No .NET, `MongoWaitQueueFullException` com a fila padrão do driver (500); corrigido com `WaitQueueSize = 10_000` (211 testes .NET, sem erro nas rodadas novas).
