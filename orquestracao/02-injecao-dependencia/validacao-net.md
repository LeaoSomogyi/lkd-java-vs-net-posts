# validacao-net: post #2, injeção de dependência (lkd-injecao-dependencia-2-net)

Escrito SEM .NET SDK e SEM acesso ao NuGet: nada foi compilado nem testado aqui. Revisei cada arquivo duas vezes.
O build, os testes, o Docker e o smoke rodam no GitHub Actions (`.github/workflows/ci.yml`, solution
`Lkd.InjecaoDependencia.sln`). O orquestrador completa a seção "O que quebrou no CI" abaixo.

`Directory.Build.props` NÃO tem `TreatWarningsAsErrors` (igual ao post #1): warnings não quebram o build.

## Incertezas (da mais para a menos provável de quebrar)

1. **`UseSetting` chegando antes do `if` do `AddPricingPolicies`** (`BlackFridayOffFactory`). Premissa: o
   `WebApplicationFactory` (minimal hosting) repassa a configuração do host como args de linha de comando para o
   `WebApplication.CreateBuilder(args)` (`DeferredHostBuilder.Build`), então `builder.Configuration` já enxerga
   `App:Pricing:BlackFriday:Enabled=false` no topo do `Program.cs`. Se falhar, os 3 testes de `BlackFridayDisabledTests`
   quebram (black-friday continua registrada). Plano B: variável de ambiente `App__Pricing__BlackFriday__Enabled`
   setada no construtor da factory (os testes já rodam em série). O `ConfigureAppConfiguration` NÃO foi testado
   (a spec pede documentar se funcionar; não há teste que prove nenhum dos dois lados).
2. **Mensagens de exceção do container** (testes em `ContainerValidationTests`):
   - `ValidateOnBuild` lança `AggregateException` ("Some services are not able to be constructed...") com
     `InvalidOperationException` dentro. O teste percorre a árvore e procura `"Cannot consume scoped service"`; não
     depende do tipo do topo.
   - Middleware com scoped no construtor: `ActivatorUtilities.CreateInstance` sobre o provider raiz com `ValidateScopes`
     → `InvalidOperationException` `"Cannot resolve scoped service '...' from root provider."` (a spec cita
     "Cannot consume scoped service ... from singleton" para esse caso; a mensagem real do middleware é a de
     "root provider". O README usa a de "root provider").
   - Se `ActivatorUtilities` embrulhar a exceção, o `Assert.Throws<InvalidOperationException>` desse teste quebra.
3. **Factory por método com retorno covariante**: `services.AddScoped<IProductRepository>(CreateCountingRepository)`,
   onde o método devolve `CountingProductRepository`. Conversão de method group com retorno covariante para
   `Func<IServiceProvider, IProductRepository>` deve compilar; o `RegistrationCatalog` lê
   `ImplementationFactory.Method.ReturnType`. Se o `AddScoped<T>(Func<...,T>)` passar a embrulhar o delegate (hoje só
   converte por variância), o `/registrations` mostraria `"factory"` e o smoke falharia em
   `implementation == "CountingProductRepository"`. Plano B: mapa manual `{ IProductRepository → CountingProductRepository }`
   (permitido pela spec).
4. **`ServiceDescriptor` keyed**: `ImplementationType`/`ImplementationInstance`/`ImplementationFactory` LANÇAM em
   descriptor keyed; o catálogo usa `IsKeyedService` + `Keyed*`. Se algum descriptor do framework se comportar diferente,
   o startup falha (o catálogo roda no `Program.cs`, antes do `Build()`).
5. **`ValidateOnBuild` em Production com todos os serviços do framework** (`AddOpenApi`, MVC, ProblemDetails).
   Em Development isso já vem ligado por padrão e funciona, então a expectativa é verde. O Docker roda em Production:
   o smoke é a prova.
6. **`[FromKeyedServices("regular")]` em parâmetro de primary constructor** (`PricingService`) resolvido pelo container
   (.NET 8+). Deve funcionar; validado pelo `ValidateOnBuild` e pelos testes de preço.
7. **Ambiguidade de nome `RequestContext`**: assumi que nenhum namespace dos implicit usings (`Microsoft.AspNetCore.Http`,
   `Microsoft.AspNetCore.Routing`...) tem um tipo público `RequestContext`. Se tiver, CS0104 em vários arquivos;
   correção: `using RequestContext = Lkd.InjecaoDependencia.Api.Context.RequestContext;` ou renomear.
8. **`[Description]` em parâmetro de action** (`policy` do `/price`): o gerador nativo deve levar para `description`
   do parâmetro. Se não levar, só perde a descrição (nenhum teste confere o texto).
9. **Contagens exatas nos testes** (`Each_request_creates_four_transients_and_one_scoped`, `DecoratorTests`): dependem de
   `DisableTestParallelization` (contadores estáticos) e de o MVC criar o controller UMA vez por requisição.
10. **`ExceptionHandlerOptions.CreateScopeForErrors`** (.NET 9+) fica no padrão `false`: o `GlobalExceptionHandler` pega
    o MESMO `RequestContext` da requisição em `RequestServices`. Se algum dia virar `true`, o `correlationId` sumiria
    dos 404/400/500 (os testes `AssertProblem` pegam).
11. **Lições do post #1 reaproveitadas sem mudança** (`OpenApiExtensions.cs`, `SystemTextJsonValidationMetadataProvider`,
    `FirstOrDefaultAsync` do driver 3.14.1, `[GeneratedRegex]` em classe partial com primary constructor): já
    validadas no post #1.

## Decisões de design (divergências em relação ao texto da spec, todas permitidas por ela)

- **Miolo do decorator como keyed service** (`AddKeyedScoped<IProductRepository, MongoProductRepository>("mongoProductRepository")`)
  em vez de `AddScoped<MongoProductRepository>()`. A spec pede um "tipo intermediário" para o fake entrar por baixo do
  decorator; a chave é o paralelo exato do `@Qualifier("mongoProductRepository")` do Java. Os testes removem o registro
  keyed + `IMongoClient` + `IMongoDatabase` e registram o `InMemoryProductRepository` com a mesma chave.
- **Implementação do decorator no `/registrations`** sem mapa manual: a factory é um método com retorno concreto
  (ver incerteza 3).
- **`/registrations` exclui os namespaces `Controllers` e `Configuration`** (paridade com os pacotes `controller` e
  `config` do Java). Entram: sondas, `LifetimeService`, `RequestContext`, políticas (com `name`), `PricingCatalog`,
  `PricingService`, `IProductService`, decorator, miolo keyed (com `name: "mongoProductRepository"`),
  `RepositoryMetrics`, `ApiKeyFilter` (scoped) e `IExceptionHandler → GlobalExceptionHandler` (singleton).
  Ficam de fora `IMongoClient`/`IMongoDatabase` (factory com tipo do driver) e o `TimeProvider.System`.
- A foto do container é tirada no `Program.cs`, ANTES dos overrides do `ConfigureTestServices`: nos testes o
  `/registrations` mostra `MongoProductRepository`, enquanto o `/decorator` mostra `InMemoryProductRepository`.
- **`policy` vazio**: `string.IsNullOrEmpty` → `regular`. `?policy=%20` (só espaço) → 400. Conferir se o Java usa
  `isEmpty` ou `hasText`.
- **`[FromServices]` nas actions** `/decorator` e `/registrations` (injeção no parâmetro da action) para o construtor do
  `DiController` ficar só com o que a spec lista.
- Testes em série (`[assembly: CollectionBehavior(DisableTestParallelization = true)]`).
- `Microsoft.AspNetCore.Mvc.Testing` 10.0.15 (o post #1 estava em 10.0.0; a spec pede 10.0.15).
- 500: detail `"An unexpected error occurred."` (spec do post #2; o post #1 tinha uma frase mais longa).

## Paridade com o Java (o que o orquestrador deve conferir)

- `scripts/smoke.sh` e `perf/load.js` copiados byte a byte do scratchpad (`cmp` ok); `smoke.sh` com `chmod +x`
  (no git: `git update-index --chmod=+x scripts/smoke.sh` se necessário).
- JSON: `/api/di/lifetimes` (`stack, requestId, singleton, scoped, transient, transientFromProvider, created`),
  `/api/di/decorator` (`chain`, `calls` com `findAll, findById, insert, update, deleteById` sempre presentes),
  `/api/di/registrations` (`stack`, `services[]` com `contract, implementation, lifetime, name`; `name: null` serializado).
- Textos: 400 de política `"Unknown pricing policy"` / `"Pricing policy '<k>' does not exist. Available: <chaves em ordem>."`;
  404 `"Product not found"` / `"Product '<id>' was not found."`; 401 `"Unauthorized"` / `"Missing|Invalid X-Api-Key header."`;
  500 `"Internal Server Error"` / `"An unexpected error occurred."`; `type` rfc9110 15.5.1/15.5.2/15.5.5/15.6.1;
  `correlationId` (do `RequestContext`) em todo ProblemDetails; `X-Correlation-Id` em toda resposta (via `OnStarting`).
- Compose: `App__Pricing__BlackFriday__Enabled: ${BLACK_FRIDAY_ENABLED:-true}`, porta 8082, `STACK=aspnetcore-10`,
  imagem `lkd-injecao-dependencia-2-net:local`, projeto `lkd-injecao-dependencia-2-net`, containers
  `lkd-di-net-mongo`/`lkd-di-net-app`.

### Diferenças observáveis (intencionais ou inerentes)

- `transient.controller` MUDA entre requisições aqui (não muda no Java); `created.transient` +4 por requisição (Java +2).
- `created.scoped` +1 por requisição aqui (o smoke não confere).
- `contract` usa o nome da interface .NET (`IPricingPolicy`, `IProductRepository`, `IProductService`, `IExceptionHandler`)
  e no Java `PricingPolicy`, `ProductRepository`, a própria classe etc. `name` só nos keyed aqui; no Java todo bean tem nome.
- O conjunto de registros listados não é igual entre os lados (cada stack lista os seus); o smoke só exige os 3
  lifetimes, `black-friday` e `CountingProductRepository`.
- Herdadas do post #1: `traceId` no ProblemDetails do .NET; POST sem chave + corpo inválido → 400 aqui, 401 no Java.

## O que quebrou no CI (preenchido pelo orquestrador, 07/12/2026)

**Nada.** Verde no 1º ciclo (run 47824877780 na `feat/injecao-dependencia`, 47825617629 na `main`):
build Release com 0 warnings, `dotnet test` 61/61, Docker Compose + `smoke.sh` verde em `:8082`.

- Nenhuma das incertezas acima se confirmou no CI: `UseSetting` chega antes do `if` do `AddPricingPolicies`,
  o decorator aparece como `CountingProductRepository` no `/registrations` (tipo de retorno do método-factory),
  `ValidateOnBuild` em Production não reclamou dos serviços do framework.
- Ajuste de paridade feito pelo orquestrador antes do push: `?policy=` só com espaços agora cai em `regular`
  (`IsNullOrWhiteSpace`), igual ao `isBlank()` do Java. Antes dava 400 aqui e 200 no Java.
- Smoke: `transient.controller` mudou entre as duas chamadas (`bf0c11d5 -> adec8598`), 16 registros no `/registrations`.
- Não coberto pelo CI: o passo "Documento gravado no Mongo" imprime `[]` porque o smoke apaga o produto no fim.
  O formato do documento e a interoperabilidade Java ↔ .NET ficam para a validação local (skill `lkd-post`, passo 3).


## Validação local (07/12/2026)

- Build local pelo compose do hub, os dois apps no mesmo Mongo; `smoke.sh` verde em `:8081` e `:8082`; `smoke.sh` e `load.js` idênticos.
- Interoperabilidade nos dois sentidos: JSON do produto e cotações iguais. Documento no Mongo sem `_class`, `price` decimal128, `stock` int32, `createdAt` date.
- `BLACK_FRIDAY_ENABLED=false` via env remove a política `black-friday` (400 com `Available: clearance, regular.`, 15 registros).
- k6: 5 rodadas por stack, resultados em `posts/02-injecao-dependencia/perf/results/`.
