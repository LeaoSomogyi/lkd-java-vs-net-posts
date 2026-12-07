# Spec compartilhada — Post #2: Injeção de dependência

Série: "ASP.NET Core vs Spring Boot" (LinkedIn) do Leão Somogyi (GitHub: LeaoSomogyi).
Objetivo: NÃO dizer qual é melhor, e sim mostrar os pontos fortes de cada stack. Os dois repos implementam
EXATAMENTE o mesmo contrato HTTP e o mesmo comportamento observável, para que a comparação seja justa.
Onde a stack se comporta diferente **de propósito** (é o conteúdo do post), a spec diz isso explicitamente.

Repos:
- `lkd-injecao-dependencia-2-java` → Java 25, **Spring Boot 4.2.0** (Spring Framework 7.1, Spring MVC, NÃO WebFlux), Maven
- `lkd-injecao-dependencia-2-net` → .NET 10 (net10.0), ASP.NET Core MVC com Controllers (SEM Minimal API)

Escrita em 07/12/2026. Versões conferidas na web nesse dia (fontes no fim).

## Versões (pin)

| Item | Versão | Observação |
|---|---|---|
| Spring Boot (parent) | **4.2.0** (GA 19/11/2026) | Framework 7.1.0, Jackson 3.1.x, Spring Data 2026.1 |
| springdoc-openapi-starter-webmvc-ui | **3.2.1** | já validada no post 1; é compilada contra o Boot 4.2. Fora do BOM: fixar no `pom.xml` |
| .NET SDK / runtime | 10.0.x (runtime 10.0.15, de 10/11/2026) | `actions/setup-dotnet` com `10.0.x` |
| MongoDB.Driver | **3.14.1** | estável mais recente no nuget.org (19/11/2026); a 3.5.0 tem transitivos vulneráveis (ver validacao-net do post 1) |
| Microsoft.AspNetCore.OpenApi | **10.0.15** | ficar na linha 10.x (a 11.x só tem `net11.0`) |
| Swashbuckle.AspNetCore.SwaggerUI | **11.0.1** | só a UI |
| Microsoft.AspNetCore.Mvc.Testing | **10.0.15** | alinhado ao OpenApi |
| xunit / runner / Test.Sdk | 2.9.3 / 3.1.4 / 17.14.1 | iguais ao post 1 |

## O tema em uma frase
Os dois frameworks têm um container de DI no centro, mas com filosofias opostas: no **Spring** todo bean tem
**nome**, o padrão é **singleton** e o container resolve "magias" (proxies de escopo, `Map<String, T>`,
`ObjectProvider`); no **ASP.NET Core** o container é **mínimo e explícito**: você escolhe o lifetime em cada
registro, o container **valida o grafo no startup** e o que não existe nele (decorator, por exemplo) você
monta à mão.

O post mostra 6 coisas, cada uma com um endpoint que deixa o comportamento VISÍVEL:
1. **Lifetimes** (singleton / scoped / transient ↔ singleton / request / prototype) e a **dependência cativa**.
2. **Serviço por requisição** (`RequestContext` com o correlation id) consumido por peças singleton.
3. **Várias implementações da mesma interface** (políticas de preço): `Map<String,T>` + `@Qualifier` ↔ keyed services + `[FromKeyedServices]`.
4. **Decorator** de repository: `@Primary` + `@Qualifier` ↔ registro por factory (sem Scrutor).
5. **Registro programático e introspecção do container**: `BeanRegistrar` (novo no Spring 7) ↔ extension methods `AddXxx()` em `IServiceCollection`; e `ValidateOnBuild`/`ValidateScopes` ↔ falha no refresh do contexto.
6. **Registro condicional por configuração**: `@ConditionalOnProperty` (declarativo, avaliado pelo Spring no refresh do contexto) ↔ `if` na configuração dentro do `Program.cs`/extension method (o .NET não tem equivalente pronto). Bônus: `@ConditionalOnMissingBean` ↔ `TryAdd*`.

### Item obrigatório da série: "o que um lado tem pronto e o outro precisa codar à mão" (nos DOIS sentidos)
| Recurso | Tem pronto | No outro lado, à mão | Onde fica observável |
|---|---|---|---|
| Registro condicional por configuração | Spring: `@ConditionalOnProperty` | .NET: `if (configuration.GetValue(...))` no `AddPricingPolicies` | peça 6: `/price?policy=black-friday` (200 x 400) e `/api/di/registrations`, nos dois lados |
| Decorator | Spring: `@Primary` + `@Qualifier` (declarativo) | .NET: factory no registro (sem Scrutor) | peça 4: `/api/di/decorator` |
| **Detecção da dependência cativa no startup** | **.NET: `ValidateScopes` + `ValidateOnBuild`** (o container recusa scoped dentro de singleton) | **Spring: não detecta** (prototype/request injetado em singleton sem proxy vira cativo em silêncio). Escrever à mão um `CaptiveDependencyDetector` | testes nos dois lados (abaixo) |

**`CaptiveDependencyDetector` (Java, só em `src/test`, para não entrar no `/api/di/registrations`):** classe utilitária
de teste que recebe um `ConfigurableListableBeanFactory` e, para cada bean singleton da aplicação (pacote base),
percorre `beanFactory.getDependenciesForBean(beanName)` e devolve a lista `"<singleton> -> <dependência>"` de
dependências cujo `BeanDefinition.getScope()` é `prototype` (as de `request` com `@RequestScope` chegam como proxy
singleton e NÃO são cativas; o detector deve ignorar nomes com prefixo `scopedTarget.`). Teste com `@SpringBootTest`
(mesmo setup sem Mongo dos outros) provando que o detector aponta `diController -> transientProbe` e
`lifetimeService -> transientProbe` e NÃO aponta `scopedProbe`. Comentário no código: "o .NET faz isso no
`BuildServiceProvider`; aqui eu escrevi à mão". Se `getDependenciesForBean` não registrar as dependências de
construtor no Boot 4.2, plano B: inspecionar os parâmetros do construtor via `beanFactory.getType(beanName)` e
documentar no validacao-java.md.
**.NET:** o teste da peça 5 (`ValidateScopes`/`ValidateOnBuild` lançando `InvalidOperationException` com
`Cannot consume scoped service`) é o lado "pronto"; nenhum código extra.

README: as duas seções, **"O que o .NET não tem pronto (e tudo bem)"** (registro condicional + decorator) no repo
-net e **"O que o Spring não tem pronto (e tudo bem)"** (detecção de cativa) no repo -java, cada repo citando
também a seção do irmão em uma linha. O artigo do post destaca a tabela acima.

## Domínio (reutilizado em toda a série)
Catálogo de produtos. Banco `lkd`, coleção `products`, documento IDÊNTICO ao do post 1:
```
{ _id: ObjectId, name: string, sku: string, price: decimal128, stock: int32, createdAt: date (UTC) }
```
- Java: `@Document("products")`, `@Id String id`, `BigDecimal price` com `@Field(targetType = FieldType.DECIMAL128)`, `Instant createdAt`; sem `_class` (`MappingMongoConverter.setTypeMapper(new DefaultMongoTypeMapper(null))`).
- .NET: `[BsonId][BsonRepresentation(BsonType.ObjectId)] string Id`, `[BsonRepresentation(BsonType.Decimal128)] decimal Price`, `DateTime CreatedAt` (UTC), camelCase, `[BsonIgnoreExtraElements]`.
- `createdAt` truncado em milissegundos na criação. JSON: `"createdAt": "2026-12-08T01:00:00.123Z"` (sempre terminando em `Z`).

JSON do produto (camelCase, igual nos dois):
```
{ "id": "665f...", "name": "Teclado", "sku": "KB-001", "price": 199.90, "stock": 10, "createdAt": "..." }
```

## Arquitetura (MVC + Repository)
```
Controller -> Service -> ProductRepository (interface do domínio)
                              └─ CountingProductRepository (decorator)  ──>  MongoProductRepository
```
- Java: pacote base `br.com.leaosomogyi.lkd.injecaodependencia`; pacotes `controller`, `service`, `repository`, `domain`, `dto`, `pricing`, `lifetime`, `context` (RequestContext + filtro), `web` (api key + advice), `config`.
- .NET: namespace raiz `Lkd.InjecaoDependencia.Api`; pastas `Controllers`, `Services`, `Repositories`, `Domain`, `Dtos`, `Pricing`, `Lifetimes`, `Context`, `Web`, `Configuration`. Solution `Lkd.InjecaoDependencia.sln`, testes em `tests/Lkd.InjecaoDependencia.Tests`.

**Mudança em relação ao post 1 (lado Java):** `ProductRepository` agora é uma **interface do domínio** (não
estende `MongoRepository`), com os mesmos métodos do `IProductRepository` do .NET. A implementação
`MongoProductRepository` (`@Repository("mongoProductRepository")`) delega para uma interface Spring Data
interna `SpringDataProductRepository extends MongoRepository<Product, String>` (package-private ou no mesmo
pacote). Isso é necessário para o decorator e rende um parágrafo no README ("por que eu não decoro o
MongoRepository direto").

Interface (mesmos nomes de operação nos dois lados, usados no `/api/di/decorator`):

| Operação (chave no JSON) | Java (`ProductRepository`) | .NET (`IProductRepository`) |
|---|---|---|
| `findAll` | `List<Product> findAll()` | `Task<IReadOnlyList<Product>> GetAllAsync(ct)` |
| `findById` | `Optional<Product> findById(String id)` | `Task<Product?> GetByIdAsync(string id, ct)` |
| `insert` | `Product insert(Product p)` | `Task<Product> AddAsync(Product p, ct)` |
| `update` | `boolean update(Product p)` | `Task<bool> UpdateAsync(Product p, ct)` |
| `deleteById` | `boolean deleteById(String id)` | `Task<bool> DeleteAsync(string id, ct)` |

Id inválido (não ObjectId) → tratado como inexistente (404), sem exceção.

## Endpoints

| Método | Rota | Auth | Resposta |
|---|---|---|---|
| GET | /health | não | 200 `{"status":"UP"}` (controller simples nos dois lados) |
| GET | /api/products | não | 200 lista |
| GET | /api/products/{id} | não | 200 / 404 ProblemDetails |
| POST | /api/products | X-Api-Key | 201 + Location / 400 ProblemDetails com `errors` / 401 |
| PUT | /api/products/{id} | X-Api-Key | 200 / 400 / 404 / 401 |
| DELETE | /api/products/{id} | X-Api-Key | 204 / 404 / 401 |
| GET | /api/products/{id}/price?policy=… | não | 200 cotação / 400 política desconhecida / 404 produto |
| GET | /api/di/lifetimes | não | 200 relatório de lifetimes |
| GET | /api/di/decorator | não | 200 cadeia do decorator + contadores |
| GET | /api/di/registrations | não | 200 lista de registros do container (só os da aplicação) |

### CRUD, validação, API key e ProblemDetails (igual ao post 1, versão enxuta)
- Validação: name obrigatório, sku obrigatório, price > 0, stock >= 0 → 400 ProblemDetails com `errors`
  em camelCase. Mensagens EXATAS (iguais ao post 1): `"name is required"`, `"sku is required"`,
  `"price is required"`, `"price must be greater than 0"`, `"stock is required"`,
  `"stock must be greater than or equal to 0"`. Title `"One or more validation errors occurred."`,
  detail `"See the 'errors' field for details."`. .NET: `SystemTextJsonValidationMetadataProvider` para as chaves camelCase.
- API key: header `X-Api-Key`, config `app.api-key` / `App:ApiKey` (default `lkd-demo-key`), comparação em tempo
  constante. Java: `HandlerInterceptor` em `/api/products/**` que só age em POST/PUT/DELETE. .NET: action filter
  global + atributo `[RequireApiKey]` nas actions de escrita (copiar do post 1). 401: title `"Unauthorized"`,
  detail `"Missing X-Api-Key header."` ou `"Invalid X-Api-Key header."`.
- 404: title `"Product not found"`, detail `"Product '<id>' was not found."`.
- 500 genérico: title `"Internal Server Error"`, detail `"An unexpected error occurred."` (sem stack trace).
- Todo ProblemDetails tem `type` (rfc9110: 15.5.1 para 400, 15.5.2 para 401, 15.5.5 para 404, 15.6.1 para 500),
  `title`, `status`, `detail`, `instance` e a extension **`correlationId`**, que agora vem do **`RequestContext`
  injetado** (ver peça 2). O pipeline de middlewares do post 1 (timing, trace, boom) NÃO entra neste repo.
- **Diferença intencional mantida do post 1:** POST sem chave + corpo inválido → Java 401, .NET 400. Não é foco
  deste post; só não "consertar". O smoke test não cobre esse caso.

### Peça 1 — Lifetimes e dependência cativa: `GET /api/di/lifetimes`
Três "sondas" (probes), cada uma com um `id` (8 primeiros caracteres hex de um UUID/GUID novo, minúsculos,
gerado no construtor) e um contador estático de instâncias criadas (`AtomicLong` / `Interlocked.Increment`)
incrementado no construtor:

| Sonda | Java | .NET |
|---|---|---|
| `SingletonProbe` | `@Component` (singleton, o padrão) | `AddSingleton<SingletonProbe>()` |
| `ScopedProbe` | `@Component @RequestScope` (proxy CGLIB, `proxyMode = TARGET_CLASS` é o padrão do `@RequestScope`) | `AddScoped<ScopedProbe>()` |
| `TransientProbe` | `@Component @Scope(ConfigurableBeanFactory.SCOPE_PROTOTYPE)` | `AddTransient<TransientProbe>()` |

Quem consome:
- `DiController` recebe por construtor as três sondas, o `LifetimeService` e uma forma de pedir transient "na hora":
  Java `ObjectProvider<TransientProbe>`; .NET `IServiceProvider` (o `HttpContext.RequestServices` injetado no
  controller via construtor `IServiceProvider` — documentar que isso é service locator, usado só para a demo).
- `LifetimeService` recebe por construtor as três sondas também. **Lifetime do service:** Java = singleton (padrão,
  sem anotação de escopo); .NET = `AddScoped` (convenção da série para services). Essa diferença é conteúdo.

Resposta (formato idêntico; `stack` = `"spring-boot-4"` ou `"aspnetcore-10"`):
```json
{
  "stack": "spring-boot-4",
  "requestId": "smoke-123",
  "singleton": { "controller": "1a2b3c4d", "service": "1a2b3c4d", "same": true },
  "scoped":    { "controller": "9f8e7d6c", "service": "9f8e7d6c", "same": true },
  "transient": { "controller": "aa11bb22", "service": "cc33dd44", "same": false },
  "transientFromProvider": { "first": "ee55ff66", "second": "0011aabb", "same": false },
  "created": { "singleton": 1, "scoped": 12, "transient": 40 }
}
```
- `controller` = id da sonda injetada no controller; `service` = id da sonda injetada no `LifetimeService`.
  `same` = `controller == service`.
- `transientFromProvider`: dois pedidos seguidos ao provider (`getObject()` / `GetRequiredService<TransientProbe>()`).
- `created`: valores atuais dos contadores estáticos.
- `requestId` = `RequestContext.correlationId` (peça 2).

**Comportamento esperado (é o coração do post):**
| Campo | Java | .NET | Por quê |
|---|---|---|---|
| `singleton` | igual entre chamadas | igual entre chamadas | — |
| `scoped` | `same: true`, muda a cada requisição | `same: true`, muda a cada requisição | Java: o controller (singleton!) segura um **proxy** que resolve o alvo da requisição corrente |
| `transient.controller` | **NÃO muda entre requisições** | muda a cada requisição | Java: prototype injetado em singleton é criado **uma vez**, na injeção → dependência cativa. .NET: controller é criado por requisição (via `DefaultControllerActivator`/`ActivatorUtilities`) e o service é scoped |
| `transientFromProvider` | `same: false`, sempre novos | `same: false`, sempre novos | o jeito certo de pedir "um novo a cada vez" no Spring é `ObjectProvider` |
| `created.transient` | cresce só 2 por requisição (provider) | cresce 4 por requisição | consequência do item acima |

Não "corrigir" a cativa do Java: ela é o exemplo. O README explica e mostra o `ObjectProvider` como saída
(e menciona `@Lookup` como alternativa).

Detalhe Java: o contador do `ScopedProbe` não deve contar o proxy (o CGLIB do Spring usa Objenesis, sem
chamar construtor). Se contar, documentar no validacao-java.md. O smoke NÃO verifica `created.scoped`.

### Peça 2 — Serviço por requisição: `RequestContext`
- `RequestContext` (scoped/request) guarda `correlationId` (String). Preenchido no início da requisição: lê
  `X-Correlation-Id`; se ausente ou fora de `^[A-Za-z0-9._-]{1,64}$`, gera UUID/GUID (formato padrão com hífens).
  O valor volta no header de resposta `X-Correlation-Id` em TODAS as respostas (inclusive 4xx).
- Java: `RequestContext` com `@Component @RequestScope`. Quem preenche é um `OncePerRequestFilter`
  (`CorrelationIdFilter`, singleton) que recebe o `RequestContext` **por construtor** (chega o proxy). **Atenção
  à ordem:** o filtro precisa rodar DEPOIS do `RequestContextFilter` do Boot (`OrderedRequestContextFilter`,
  order -105), senão o escopo de request não está ativo e o proxy lança `ScopeNotActiveException`
  (pegadinha boa para o post). Use `@Order(0)` e comente o motivo. Se mesmo assim falhar, documente.
- .NET: `RequestContext` com `AddScoped<RequestContext>()`. Quem preenche é um middleware convencional
  `CorrelationIdMiddleware` que recebe o `RequestContext` **como parâmetro do `InvokeAsync(HttpContext, RequestContext)`**
  (method injection). NÃO pode ser no construtor: middleware convencional é singleton; com `ValidateScopes`
  ligado, injetar scoped no construtor quebra no startup (`Cannot consume scoped service ... from singleton`).
  Comentário no código + seção no README.
- Consumidores do `RequestContext` que são singleton nos dois lados (outro ponto do post):
  - Java: `@RestControllerAdvice` (singleton) recebe `RequestContext` por construtor (proxy) e usa no `correlationId` do ProblemDetail.
  - .NET: o `IExceptionHandler` (registrado como singleton pelo `AddExceptionHandler<T>()`) NÃO pode receber
    `RequestContext` no construtor; usa `httpContext.RequestServices.GetRequiredService<RequestContext>()`.
    O mesmo para a customização de ProblemDetails (`CustomizeProblemDetails` usa `context.HttpContext.RequestServices`).

### Peça 3 — Várias implementações: `GET /api/products/{id}/price?policy=<chave>`
Interface `PricingPolicy` (Java) / `IPricingPolicy` (.NET) com `int discountPercent()` / `int DiscountPercent { get; }`.
Três implementações, todas **singleton**, identificadas por **chave**:

| Chave | Classe | Desconto |
|---|---|---|
| `regular` | `RegularPricingPolicy` | 0 |
| `black-friday` | `BlackFridayPricingPolicy` | 30 |
| `clearance` | `ClearancePricingPolicy` | 50 |

- Java: `regular` e `clearance` **sem** `@Component`, registradas por um `PricingPoliciesRegistrar implements BeanRegistrar`
  (Spring Framework 7: `org.springframework.beans.factory.BeanRegistrar`, método
  `register(BeanRegistry registry, Environment env)`, com `registry.registerBean("clearance", ClearancePricingPolicy.class)`),
  importado com `@Import(PricingPoliciesRegistrar.class)` numa `@Configuration` (`PricingConfig`). O nome do
  bean É a chave. O `PricingService` recebe `Map<String, PricingPolicy>` (o Spring injeta nome → bean) e
  `@Qualifier("regular") PricingPolicy defaultPolicy`.
  **`black-friday` é condicional (peça 6):** fica FORA do registrar, como `@Component("black-friday")` +
  `@ConditionalOnProperty`. Assim o post mostra os dois jeitos de registrar no Spring 7 lado a lado.
- .NET: extension method `AddPricingPolicies(this IServiceCollection)` em `Pricing/PricingServiceCollectionExtensions.cs`
  com `services.AddKeyedSingleton<IPricingPolicy, RegularPricingPolicy>("regular")` etc. (`black-friday` só se a
  configuração ligar, ver peça 6). As chaves **efetivamente registradas** ficam num singleton `PricingCatalog`
  (lista montada pelo próprio `AddPricingPolicies` e usada na mensagem de erro); nada de constante fixa, porque
  a lista muda com a configuração. O `PricingService`
  recebe `[FromKeyedServices("regular")] IPricingPolicy defaultPolicy` e `IServiceProvider` (para
  `GetKeyedService<IPricingPolicy>(key)`, que devolve `null` para chave inexistente). NÃO usar
  `KeyedService.AnyKey` (comportamento mudou no .NET 10; fica como nota no README).
- `PricingService`: Java singleton, .NET scoped.

Regras:
- `policy` ausente ou vazio → `regular` (via a dependência qualificada/keyed `defaultPolicy`).
- Ordem: valida a política ANTES de buscar o produto. Política desconhecida → **400** ProblemDetails:
  title `"Unknown pricing policy"`, detail `"Pricing policy '<chave>' does not exist. Available: black-friday, clearance, regular."`
  (chaves **registradas**, em ordem alfabética, separadas por `", "`; com black-friday desligada fica
  `Available: clearance, regular.`; Java usa as chaves do `Map`, .NET o `PricingCatalog`), type rfc9110 15.5.1, com `correlationId`. Sem `errors`.
- Produto inexistente → 404 igual ao CRUD.
- `finalPrice = round(basePrice * (100 - discountPercent) / 100, 2)` com arredondamento HALF_UP
  (Java `RoundingMode.HALF_UP`, .NET `MidpointRounding.AwayFromZero`).

Resposta 200:
```json
{ "productId": "665f...", "policy": "black-friday", "basePrice": 199.90, "discountPercent": 30, "finalPrice": 139.93 }
```

### Peça 4 — Decorator: `GET /api/di/decorator`
- `RepositoryMetrics` (singleton nos dois lados): um contador por operação (`findAll`, `findById`, `insert`,
  `update`, `deleteById`), `AtomicLong`/`Interlocked`.
- `CountingProductRepository implements ProductRepository` recebe o repository "de verdade" + `RepositoryMetrics`,
  incrementa e delega.
- Java: `MongoProductRepository` é `@Repository("mongoProductRepository")`. O decorator é registrado numa
  `@Configuration` (`RepositoryConfig`) como `@Bean @Primary ProductRepository countingProductRepository(@Qualifier("mongoProductRepository") ProductRepository inner, RepositoryMetrics metrics)`.
  Quem injeta `ProductRepository` sem qualificador recebe o decorator.
- .NET: sem Scrutor (o README cita que existe). `services.AddScoped<MongoProductRepository>();` +
  `services.AddScoped<IProductRepository>(sp => new CountingProductRepository(sp.GetRequiredService<MongoProductRepository>(), sp.GetRequiredService<RepositoryMetrics>()));`
  em `Configuration/RepositoryServiceCollectionExtensions.cs` (`AddProductRepository()`).

Resposta:
```json
{ "chain": ["CountingProductRepository", "MongoProductRepository"], "calls": { "findAll": 0, "findById": 5, "insert": 1, "update": 0, "deleteById": 1 } }
```
`chain` é montado a partir das instâncias reais (nome simples da classe do repository injetado e do `inner`;
Java: `ClassUtils.getUserClass(...)` para tirar sufixo CGLIB). As chaves de `calls` sempre aparecem, mesmo com 0.

### Peça 5 — Introspecção e validação do container: `GET /api/di/registrations`
Lista só os registros **da aplicação** (excluir infraestrutura do framework, controllers e classes de configuração):
```json
{
  "stack": "aspnetcore-10",
  "services": [
    { "contract": "IPricingPolicy", "implementation": "BlackFridayPricingPolicy", "lifetime": "singleton", "name": "black-friday" },
    { "contract": "IProductRepository", "implementation": "CountingProductRepository", "lifetime": "scoped", "name": null }
  ]
}
```
- `lifetime` normalizado: `singleton` | `scoped` | `transient` (Java: `singleton`/`""` → singleton, `request` → scoped,
  `prototype` → transient).
- `name`: Java = nome do bean (todo bean tem um; para o alvo de `@RequestScope`, tirar o prefixo `scopedTarget.`);
  .NET = `ServiceKey?.ToString()` (null se não for keyed). "No Spring todo bean tem nome; no .NET só o keyed" é conteúdo.
- `contract`: Java = primeira interface **da aplicação** implementada pela classe (pacote base), senão a própria
  classe; .NET = nome simples do `ServiceType`.
- `implementation`: Java = `ClassUtils.getUserClass(beanFactory.getType(beanName)).getSimpleName()`;
  .NET = `ImplementationType?.Name` ou, para factory, o nome do tipo de retorno conhecido (para o decorator,
  registre-o de forma que dê para saber: ex. `"CountingProductRepository"` via um registro com `ImplementationFactory`
  cujo tipo é conhecido — aceitável usar um mapa manual só para esse caso, documentado). Se não houver como saber, `"factory"`.
- Ordenação: por `contract`, depois `implementation`, depois `name` (ordinal).
- Java: `ConfigurableListableBeanFactory` + `getBeanDefinitionNames()`; filtro: tipo do bean no pacote base e fora
  de `controller` e `config`, e não anotado com `@Configuration`/`@SpringBootApplication`. Proxies de escopo
  (`ScopedProxyFactoryBean`) ficam de fora naturalmente pelo filtro de pacote. A interface Spring Data
  (`SpringDataProductRepository`) entra ou não, tanto faz: documente.
- .NET: em `Program.cs`, DEPOIS de todos os registros, `builder.Services.AddSingleton(new RegistrationCatalog(builder.Services.ToList()))`
  e filtre por namespace `Lkd.InjecaoDependencia.Api` (fora de `Controllers`).

Validação do container (sempre ligada, não só em Development):
- .NET: `builder.Host.UseDefaultServiceProvider(o => { o.ValidateScopes = true; o.ValidateOnBuild = true; });`.
  Teste que monta um `ServiceCollection` com scoped dentro de singleton e prova que `BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true, ValidateOnBuild = true })` lança.
- Java: o equivalente "de graça" é o refresh do contexto: injeção por construtor + `spring.main.allow-circular-references=false`
  (padrão desde o Boot 2.6). Deixar explícito no `application.yml` com comentário. Teste com `ApplicationContextRunner`
  provando que (a) duas classes com dependência circular por construtor falham no startup
  (`BeanCurrentlyInCreationException` na causa) e (b) prototype injetado em singleton é o mesmo objeto entre dois
  `getBean` do singleton (a cativa).

### Peça 6 — Registro condicional por configuração (`@ConditionalOnProperty` ↔ `if` no registro)
A política `black-friday` só existe no container quando a configuração liga a campanha:

| | Java | .NET |
|---|---|---|
| Chave de config | `app.pricing.black-friday.enabled` | `App:Pricing:BlackFriday:Enabled` |
| Env no Docker | `APP_PRICING_BLACK_FRIDAY_ENABLED` | `App__Pricing__BlackFriday__Enabled` |
| Valor no `application.yml` / `appsettings.json` | `true` | `true` |
| Se a chave não existir | **desligada** | **desligada** |

- Java: `BlackFridayPricingPolicy` com `@Component("black-friday")` e
  `@ConditionalOnProperty(prefix = "app.pricing.black-friday", name = "enabled", havingValue = "true")`
  (sem `matchIfMissing`, ou seja, desligada se faltar). Pacote: `org.springframework.boot.autoconfigure.condition`.
  Comentário no código: a condição é avaliada pelo Spring no refresh do contexto, **antes** de criar o bean; o bean
  simplesmente não existe (não é um `if` dentro do bean).
- .NET: dentro de `AddPricingPolicies(this IServiceCollection services, IConfiguration configuration)`:
  `if (configuration.GetValue("App:Pricing:BlackFriday:Enabled", false)) { services.AddKeyedSingleton<IPricingPolicy, BlackFridayPricingPolicy>("black-friday"); }`.
  Comentário no código: não existe atributo de registro condicional no container padrão; o "condicional" é C#
  comum, avaliado uma vez na montagem do `IServiceCollection`. Citar no README que `Microsoft.FeatureManagement`
  existe, mas resolve outro problema (feature flag em runtime, com o serviço sempre registrado).
- Efeito observável (igual nos dois): com a flag desligada, `?policy=black-friday` → **400** com
  `Available: clearance, regular.`, e `black-friday` some do `/api/di/registrations`. Com a flag ligada (padrão
  do compose e do smoke), tudo como na peça 3.
- O README mostra o "liga/desliga" com o compose:
  `BLACK_FRIDAY_ENABLED=false docker compose up -d app` (o mesmo comando nos dois repos; o compose traduz para
  a chave de cada stack).
- Bônus (só README e um teste, sem endpoint): `@ConditionalOnMissingBean` ↔ `TryAddSingleton`. Use no relógio da
  aplicação: Java `@Bean @ConditionalOnMissingBean Clock clock() { return Clock.systemUTC(); }`; .NET
  `services.TryAddSingleton(TimeProvider.System)`. O `ProductService` usa esse relógio no `createdAt`, e os testes
  registram um relógio fixo que "ganha" do padrão. É o padrão que as auto-configurations do Spring usam em todo lugar
  e que as bibliotecas .NET usam com `TryAdd*`.

**Diferença que é conteúdo (pegadinha de teste no .NET):** como o `if` roda no `Program.cs`, a configuração
precisa existir ANTES do registro. No `WebApplicationFactory`, use `builder.UseSetting("App:Pricing:BlackFriday:Enabled", "false")`
(ou variável de ambiente), e não `ConfigureAppConfiguration`, que pode ser aplicado tarde demais para um valor lido
durante o registro dos serviços. Se o `ConfigureAppConfiguration` funcionar, documente no validacao-net.md. No
Java, o `ApplicationContextRunner().withPropertyValues(...)` resolve de forma declarativa.

## Swagger / OpenAPI
Padrão da série: `orquestracao/_padrao/swagger.md` (UI em `/swagger`, JSON em `/openapi/v1.json`, esquema `ApiKey`
só nas operações de escrita, exemplos `Teclado`/`KB-001`/`199.90`/`10`). Lições do post 1 que JÁ devem vir aplicadas:
- Java: `@ApiResponse(responseCode = "201", useReturnTypeSchema = true)` no POST, `@ApiResponse(responseCode = "204")`
  no DELETE, `springdoc.default-produces-media-type: application/json`. Testes de OpenAPI com `@SpringBootTest` +
  `@AutoConfigureMockMvc` (o slice `@WebMvcTest` não carrega o springdoc).
- .NET: copiar `Configuration/OpenApiExtensions.cs` do post 1 (requisito de segurança com `context.Document`, schema
  transformer de números, `[ProducesResponseType]` 201/204, só `application/json`, `Examples` em vez de `Example`).
- O parâmetro `policy` do `/price` documentado com os valores possíveis (Java: `@Parameter(schema = @Schema(allowableValues = {...}))`;
  .NET: aceitável só descrição).

## Configuração
- Mongo: Java `spring.mongodb.uri=${MONGODB_URI:mongodb://localhost:27017/lkd}` (Boot 4: `spring.mongodb.*`).
  .NET: `ConnectionStrings:MongoDb` (env `ConnectionStrings__MongoDb`), `Mongo:Database=lkd`.
- API key: Java `app.api-key=${APP_API_KEY:lkd-demo-key}`; .NET `App:ApiKey` (env `App__ApiKey`).
- Black Friday (peça 6): Java `app.pricing.black-friday.enabled: true`; .NET `"App": { "Pricing": { "BlackFriday": { "Enabled": true } } }`.
- Porta interna 8080 nos dois containers. Externas: Java 8081, .NET 8082.
- Logs: incluir o correlation id (Java `%X{correlationId}` via MDC no `CorrelationIdFilter`; .NET `BeginScope` + `IncludeScopes`).

## Docker
Igual ao post 1 (copiar e trocar nomes): multi-stage, usuário não-root, `.dockerignore`, compose com `mongo:8` +
healthcheck + volume, app com `cpus: "2"` e `mem_limit: 1g`, serviço `k6` (`grafana/k6:latest`) no profile `perf`,
`user: root`, envs `BASE_URL=http://app:8080`, `API_KEY`, `STACK` (`spring-boot-4` | `aspnetcore-10`), `RESULTS_DIR=/perf/results`,
volume `./perf:/perf`. Nome do projeto compose = nome do repo. Imagem `lkd-injecao-dependencia-2-<stack>:local`.
O Docker build NÃO roda testes.
No serviço `app`, passar a flag da peça 6 com default ligado, lendo a MESMA variável do host nos dois composes: Java `APP_PRICING_BLACK_FRIDAY_ENABLED: ${BLACK_FRIDAY_ENABLED:-true}`; .NET `App__Pricing__BlackFriday__Enabled: ${BLACK_FRIDAY_ENABLED:-true}`. Assim o comando do README é igual nos dois repos.

## CI (`.github/workflows/ci.yml`)
Copiar do repo de referência e trocar só o necessário (no .NET: `Lkd.InjecaoDependencia.sln`). Jobs `build-test` e
`docker-smoke` (sobe `mongo app` com `--wait`, roda `scripts/smoke.sh` na porta do lado, imprime 3 documentos do Mongo,
logs do app, `down -v`). Gatilhos: push em `main`, `feat/**`, `ci/**`, PR e `workflow_dispatch`.

## scripts/smoke.sh — IDÊNTICO nos dois repos (byte a byte; copiar exatamente este conteúdo)
```bash
#!/usr/bin/env bash
# Smoke test do contrato HTTP — IDÊNTICO nos repos -java e -net.
# Uso: BASE_URL=http://localhost:8081 ./scripts/smoke.sh
set -euo pipefail
BASE_URL="${BASE_URL:-http://localhost:8080}"
API_KEY="${API_KEY:-lkd-demo-key}"
fail() { echo "❌ $1"; exit 1; }
ok()   { echo "✅ $1"; }

echo "Aguardando $BASE_URL/health ..."
for i in $(seq 1 60); do
  if curl -fsS "$BASE_URL/health" >/dev/null 2>&1; then break; fi
  sleep 2
  [ "$i" = 60 ] && fail "app não respondeu /health em 120s"
done
ok "/health"

hdr=$(mktemp); body=$(mktemp); body2=$(mktemp)

# --- Peça 1 e 2: lifetimes + RequestContext ---------------------------------
code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -H 'X-Correlation-Id: smoke-123' "$BASE_URL/api/di/lifetimes")
[ "$code" = 200 ] || fail "lifetimes devolveu $code"
grep -qi '^x-correlation-id: smoke-123' "$hdr" || fail "correlation id recebido não voltou no header"
jq -e '.requestId == "smoke-123"' "$body" >/dev/null || fail "RequestContext não recebeu o correlation id: $(cat "$body")"
jq -e '.singleton.same and .scoped.same and (.transient.same | not) and (.transientFromProvider.same | not)' "$body" >/dev/null \
  || fail "lifetimes inesperados: $(cat "$body")"
jq -e '.created.singleton == 1' "$body" >/dev/null || fail "singleton criado mais de uma vez: $(cat "$body")"
ok "lifetimes: $(jq -c '{singleton,scoped,transient}' "$body")"

code=$(curl -s -o "$body2" -w '%{http_code}' "$BASE_URL/api/di/lifetimes")
[ "$code" = 200 ] || fail "lifetimes (2ª chamada) devolveu $code"
[ "$(jq -r .singleton.controller "$body")" = "$(jq -r .singleton.controller "$body2")" ] || fail "singleton mudou entre requisições"
[ "$(jq -r .scoped.controller "$body")" != "$(jq -r .scoped.controller "$body2")" ] || fail "scoped NÃO mudou entre requisições"
jq -e '.requestId | length > 0' "$body2" >/dev/null || fail "correlation id não foi gerado"
ok "singleton estável, scoped por requisição; transient no controller: $(jq -r .transient.controller "$body") -> $(jq -r .transient.controller "$body2")"

# --- CRUD + API key + validação ------------------------------------------------
payload='{"name":"Teclado","sku":"KB-001","price":199.90,"stock":10}'
code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d "$payload" "$BASE_URL/api/products")
[ "$code" = 401 ] || fail "POST sem api key devolveu $code (esperado 401)"
jq -e '.status == 401 and (.correlationId | length > 0)' "$body" >/dev/null || fail "401 não é ProblemDetails com correlationId: $(cat "$body")"
grep -qi '^x-correlation-id:' "$hdr" || fail "401 sem header X-Correlation-Id"
ok "POST sem api key -> 401 ProblemDetails"

code=$(curl -s -o "$body" -w '%{http_code}' -X POST -H 'Content-Type: application/json' -H "X-Api-Key: $API_KEY" -d '{"name":"","sku":"","price":0,"stock":-1}' "$BASE_URL/api/products")
[ "$code" = 400 ] || fail "POST inválido devolveu $code (esperado 400)"
jq -e '.errors.name and .errors.price and .errors.stock' "$body" >/dev/null || fail "400 sem errors camelCase: $(cat "$body")"
ok "POST inválido -> 400 com errors"

code=$(curl -s -o "$body" -D "$hdr" -w '%{http_code}' -X POST -H 'Content-Type: application/json' -H "X-Api-Key: $API_KEY" -d "$payload" "$BASE_URL/api/products")
[ "$code" = 201 ] || fail "POST válido devolveu $code: $(cat "$body")"
grep -qi '^location:' "$hdr" || fail "201 sem header Location"
id=$(jq -r .id "$body")
ok "POST -> 201 (id $id)"

code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/$id")
[ "$code" = 200 ] || fail "GET por id devolveu $code"
jq -e '.name == "Teclado" and .stock == 10 and (.createdAt | endswith("Z"))' "$body" >/dev/null || fail "GET com formato inesperado: $(cat "$body")"
ok "GET por id -> 200"

code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/000000000000000000000000")
[ "$code" = 404 ] || fail "GET inexistente devolveu $code"
jq -e '.status == 404 and (.correlationId | length > 0)' "$body" >/dev/null || fail "404 não é ProblemDetails: $(cat "$body")"
ok "GET inexistente -> 404"

# --- Peça 3: várias implementações (políticas de preço) -----------------------
code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/$id/price?policy=black-friday")
[ "$code" = 200 ] || fail "price black-friday devolveu $code"
jq -e '.policy == "black-friday" and .discountPercent == 30 and .finalPrice == 139.93 and .basePrice == 199.9' "$body" >/dev/null || fail "price inesperado: $(cat "$body")"
ok "price black-friday -> $(jq -c . "$body")"

code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/$id/price")
[ "$code" = 200 ] || fail "price sem policy devolveu $code"
jq -e '.policy == "regular" and .finalPrice == 199.9' "$body" >/dev/null || fail "policy padrão não é regular: $(cat "$body")"
ok "price sem policy -> regular"

code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/products/$id/price?policy=natal")
[ "$code" = 400 ] || fail "policy desconhecida devolveu $code (esperado 400)"
jq -e '.title == "Unknown pricing policy" and (.detail | endswith("Available: black-friday, clearance, regular."))' "$body" >/dev/null || fail "400 de policy inesperado: $(cat "$body")"
ok "policy desconhecida -> 400"

# --- Peça 4: decorator ------------------------------------------------------------
code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/di/decorator")
[ "$code" = 200 ] || fail "decorator devolveu $code"
jq -e '.chain == ["CountingProductRepository","MongoProductRepository"] and .calls.insert >= 1 and .calls.findById >= 2' "$body" >/dev/null || fail "decorator inesperado: $(cat "$body")"
ok "decorator -> $(jq -c . "$body")"

# --- Peça 5: registros do container ---------------------------------------------
code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/api/di/registrations")
[ "$code" = 200 ] || fail "registrations devolveu $code"
jq -e '[.services[].lifetime] | (index("singleton") != null) and (index("scoped") != null) and (index("transient") != null)' "$body" >/dev/null || fail "registrations sem os 3 lifetimes: $(cat "$body")"
jq -e '[.services[] | select(.name == "black-friday")] | length == 1' "$body" >/dev/null || fail "registrations sem a política black-friday: $(cat "$body")"
jq -e '[.services[] | select(.implementation == "CountingProductRepository")] | length == 1' "$body" >/dev/null || fail "registrations sem o decorator: $(cat "$body")"
ok "registrations: $(jq '.services | length' "$body") registros"

code=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -H "X-Api-Key: $API_KEY" "$BASE_URL/api/products/$id")
[ "$code" = 204 ] || fail "DELETE devolveu $code"
ok "DELETE -> 204"

# --- Swagger ----------------------------------------------------------------------
code=$(curl -s -o "$body" -w '%{http_code}' "$BASE_URL/openapi/v1.json")
[ "$code" = 200 ] || fail "openapi devolveu $code"
jq -e '.paths["/api/products"] and .components.securitySchemes.ApiKey' "$body" >/dev/null || fail "openapi sem /api/products ou sem esquema ApiKey"
ok "openapi"

code=$(curl -s -L -o /dev/null -w '%{http_code}' "$BASE_URL/swagger")
[ "$code" = 200 ] || fail "swagger ui devolveu $code"
ok "swagger ui"

echo "🎉 smoke test OK em $BASE_URL"
```
Notas: `jq` compara números como double (`199.90 == 199.9`). Java: garantir que `BigDecimal` sai como número JSON
(não string). `chmod +x` no arquivo (`git update-index --chmod=+x`).

## perf/load.js — IDÊNTICO nos dois repos (byte a byte; copiar exatamente)
O objetivo é medir o **custo da resolução de dependências por requisição**: um endpoint "barato" (produto por id,
que passa pelo decorator), um que resolve uma política por chave (keyed / `Map`), e o `/api/di/lifetimes`, que
cria sondas scoped + transient a cada chamada. NÃO é benchmark definitivo.
```javascript
// k6 - custo da injeção de dependência por requisição
// -----------------------------------------------------------------------------
// Script IDÊNTICO nos repos lkd-injecao-dependencia-2-java e lkd-injecao-dependencia-2-net.
// Só muda o ambiente (variáveis):
//   BASE_URL    URL do app            (default http://localhost:8080)
//   API_KEY     chave para o setup    (default lkd-demo-key)
//   STACK       nome do arquivo final (default: o "stack" devolvido por /api/di/lifetimes)
//   RESULTS_DIR pasta do summary JSON (default perf/results)
//
// Objetivo: medir o CUSTO DA RESOLUÇÃO DE DEPENDÊNCIAS (decorator, política por chave,
// objetos scoped/transient criados por requisição), NÃO fazer um benchmark definitivo.
// -----------------------------------------------------------------------------
import http from 'k6/http';
import { check, sleep } from 'k6';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const API_KEY = __ENV.API_KEY || 'lkd-demo-key';
const RESULTS_DIR = (__ENV.RESULTS_DIR || 'perf/results').replace(/\/$/, '');
const PRODUCTS = 50;
const POLICIES = ['regular', 'black-friday', 'clearance'];

export const options = {
  setupTimeout: '120s',
  scenarios: {
    di: {
      executor: 'constant-vus',
      vus: 50,
      duration: '30s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{endpoint:get-product}': ['p(95)<250'],
    'http_req_duration{endpoint:price}': ['p(95)<250'],
    'http_req_duration{endpoint:lifetimes}': ['p(95)<250'],
  },
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)'],
};

function waitUntilHealthy() {
  for (let i = 0; i < 60; i++) {
    const res = http.get(`${BASE_URL}/health`, { tags: { endpoint: 'setup' } });
    if (res.status === 200) {
      return;
    }
    sleep(1);
  }
  throw new Error(`App não respondeu em ${BASE_URL}/health`);
}

export function setup() {
  waitUntilHealthy();

  const ids = [];
  const runId = Date.now();
  for (let i = 0; i < PRODUCTS; i++) {
    const payload = JSON.stringify({
      name: `Produto k6 ${i}`,
      sku: `K6-${runId}-${i}`,
      price: Number((10 + i * 1.5).toFixed(2)),
      stock: 100 + i,
    });
    const res = http.post(`${BASE_URL}/api/products`, payload, {
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': API_KEY },
      tags: { endpoint: 'setup' },
    });
    if (res.status !== 201) {
      throw new Error(`Falha ao criar produto (${res.status}): ${res.body}`);
    }
    ids.push(res.json('id'));
  }

  const lifetimes = http.get(`${BASE_URL}/api/di/lifetimes`, { tags: { endpoint: 'setup' } });
  const stack = lifetimes.status === 200 ? lifetimes.json('stack') : 'unknown';

  return { ids, stack };
}

export default function (data) {
  const id = data.ids[Math.floor(Math.random() * data.ids.length)];
  const policy = POLICIES[Math.floor(Math.random() * POLICIES.length)];

  const product = http.get(`${BASE_URL}/api/products/${id}`, {
    tags: { endpoint: 'get-product', name: 'GET /api/products/{id}' },
  });
  check(product, {
    'product 200': (r) => r.status === 200,
  });

  const price = http.get(`${BASE_URL}/api/products/${id}/price?policy=${policy}`, {
    tags: { endpoint: 'price', name: 'GET /api/products/{id}/price' },
  });
  check(price, {
    'price 200': (r) => r.status === 200,
  });

  const lifetimes = http.get(`${BASE_URL}/api/di/lifetimes`, {
    tags: { endpoint: 'lifetimes', name: 'GET /api/di/lifetimes' },
  });
  check(lifetimes, {
    'lifetimes 200': (r) => r.status === 200,
    'scoped is per request': (r) => r.status === 200 && r.json('scoped.same') === true,
  });
}

export function handleSummary(data) {
  const stack = __ENV.STACK || (data.setup_data && data.setup_data.stack) || 'unknown';
  return {
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
    [`${RESULTS_DIR}/summary-${stack}.json`]: JSON.stringify(data, null, 2),
  };
}
```
Criar `perf/results/.gitkeep`.

## Testes
- Java: JUnit 5. `@WebMvcTest` (pacote `org.springframework.boot.webmvc.test.autoconfigure`, starter
  `spring-boot-starter-webmvc-test`) para controllers com `@MockitoBean` do service; `@SpringBootTest` +
  `@AutoConfigureMockMvc` sem Mongo (repository mockado, autoconfig de Mongo excluído) para: lifetimes (scoped muda
  entre duas requisições MockMvc; transient no controller NÃO muda — a cativa), `RequestContext` recebendo o header,
  `/price` (30% → 139.93, padrão regular, 400 com a mensagem exata), `/decorator` (cadeia e contagem),
  `/registrations` (tem os 3 lifetimes e o nome `black-friday`), OpenAPI. Mais o `ApplicationContextRunner`
  da peça 5, e mais dois com `ApplicationContextRunner` para a peça 6: com
  `app.pricing.black-friday.enabled=false` (e sem a propriedade) não existe bean `black-friday`; com `true`, existe.
  E um teste do bônus: um `Clock` de teste faz o `@ConditionalOnMissingBean` recuar. E o teste do
  `CaptiveDependencyDetector` (item obrigatório). Surefire com `-XX:+EnableDynamicAgentLoading`.
- .NET: xUnit + `WebApplicationFactory<Program>` com o repository Mongo substituído por um fake em memória
  **por baixo do decorator** (o decorator continua na cadeia; nos testes o `chain` esperado é
  `["CountingProductRepository","InMemoryProductRepository"]`; o smoke, com Mongo real, confere
  `MongoProductRepository`). Para isso, o decorator pode depender de um tipo intermediário (ex.: registrar
  o inner como `IProductStore` ou resolver um `Func<IProductRepository>` interno); escolha e documente.
  Java faz o mesmo com `@MockitoBean`/bean de teste com nome `mongoProductRepository`. Testes equivalentes aos do Java (transient no controller MUDA entre requisições), mais o
  teste de `ValidateScopes`/`ValidateOnBuild` da peça 5, uma factory com `UseSetting("App:Pricing:BlackFriday:Enabled", "false")`
  provando o 400 com `Available: clearance, regular.` e a ausência no `/registrations`, um teste do `TryAddSingleton`
  (relógio fixo registrado antes ganha do `TimeProvider.System`) e um teste provando que um `IMongoClient` não é necessário
  para subir a factory.
- Nenhum teste depende de Mongo real (o CI cobre o Mongo no job `docker-smoke`).

## README (CAPRICHADO, pt-BR) — mesma estrutura do post 1
1. Título + badges (Java 25 / Spring Boot 4.2 ou .NET 10 / ASP.NET Core 10) + parágrafo da série, link do repo irmão
   (`https://github.com/LeaoSomogyi/lkd-injecao-dependencia-2-net|java`) e do central (`https://github.com/LeaoSomogyi/lkd-java-vs-net-posts`).
2. O que este repo demonstra (as 6 peças em bullets).
3. Arquitetura: Mermaid das camadas (com o decorator) + Mermaid do grafo de dependências (quem recebe o quê, com o lifetime no rótulo).
4. Como rodar (só Docker): `docker compose up --build`, curls de TODOS os endpoints (incluindo duas chamadas ao
   `/api/di/lifetimes` para ver o que muda, `/price` com as 3 políticas e uma inválida, POST sem api key → 401) e o
   link do Swagger com o passo-a-passo Authorize → `lkd-demo-key` → POST.
5. Tour pelo código: tabela "peça → arquivo → o que faz" com links relativos.
6. Pegadinhas (ver lista abaixo, as do seu lado).
7. Lado a lado com a outra stack: tabela de equivalências (singleton/scoped/transient ↔ singleton/request/prototype;
   `@Qualifier`/`Map<String,T>` ↔ keyed services; `ObjectProvider` ↔ `IServiceProvider`/`Func<T>`; `@Primary` ↔
   "último registro vence"; `BeanRegistrar`/`@Bean` ↔ `AddXxx()`; refresh do contexto ↔ `ValidateOnBuild`; `@ConditionalOnProperty` ↔ `if (config...)` no registro;
   `@ConditionalOnMissingBean` ↔ `TryAdd*`; `@Profile` ↔ `builder.Environment.IsDevelopment()`; `ValidateScopes` ↔ `CaptiveDependencyDetector` à mão).
   Seções curtas "O que o .NET não tem pronto (e tudo bem)" (registro condicional, decorator) e "O que o Spring não
   tem pronto (e tudo bem)" (detecção da cativa), conforme o item obrigatório acima.
8. Testes: `mvn verify` / `dotnet test`.
9. Performance: como rodar o k6 e interpretar; seção "Resultados" com `_(preenchido após a validação local)_`.
10. Estrutura de pastas (tree). 11. Licença MIT (LICENSE, © 2026 Leão Somogyi). `.gitignore` adequado.

## Pegadinhas esperadas (incorporam as lições do post 1)
Java:
1. **Prototype em singleton = cativa** (é o exemplo, não corrigir). Saída: `ObjectProvider<T>` ou `@Lookup`.
2. **`@RequestScope` fora de requisição** → `ScopeNotActiveException`; filtro com ordem anterior ao `RequestContextFilter` cai nisso.
3. **Proxy CGLIB do escopo**: classe e métodos não podem ser `final`; `getClass()` devolve `...$$SpringCGLIB$$0` (use `ClassUtils.getUserClass`).
4. **`BeanRegistrar` é novo (Framework 7)**: confirme o pacote `org.springframework.beans.factory.BeanRegistrar` e a
   assinatura `register(BeanRegistry, Environment)`. Se não compilar, plano B: `@Bean("black-friday")` em `PricingConfig` e documentar.
5. **Dois beans do mesmo tipo** sem `@Primary`/`@Qualifier` → `NoUniqueBeanDefinitionException` no startup. O decorator depende de `@Primary`.
6. `@WebMvcTest` não carrega o springdoc (lição do post 1); `@MockBean` não existe mais (use `@MockitoBean`).
7. **`@ConditionalOnProperty` sem `matchIfMissing`**: propriedade ausente = bean ausente. Com `havingValue = "true"`,
   valor `"false"` ou qualquer outro também desliga. Conferir que o `Map<String, PricingPolicy>` e o `@Qualifier("regular")`
   continuam funcionando com o bean ausente.
8. springdoc deduz 200 para POST/DELETE (lição do post 1): `@ApiResponse` 201/204.

.NET:
1. **Scoped no construtor de middleware** → erro no startup com `ValidateScopes`; use parâmetro do `InvokeAsync`.
2. **`IExceptionHandler` é singleton**: não injete scoped; use `httpContext.RequestServices`.
3. **"Último registro vence"**: `GetService<IProductRepository>()` devolve o último registrado; `IEnumerable<T>` devolve todos. É o equivalente implícito do `@Primary`.
4. **Keyed services não aparecem em `IEnumerable<T>` sem chave**, e `KeyedService.AnyKey` mudou de comportamento no .NET 10.
5. **Sem decorator nativo**: factory à mão (ou Scrutor). Factory esconde o `ImplementationType` (impacta o `/registrations`).
6. Ambiguidade `FirstOrDefaultAsync`/`ToListAsync` com `System.Linq.AsyncEnumerable` do .NET 10 (incerteza do post 1; se surgir, chamar o método de extensão do driver explicitamente).
7. **Config lida no registro**: o `if` do `AddPricingPolicies` lê `IConfiguration` na montagem; no teste use
   `UseSetting` (ver peça 6). Não ler `IOptions<T>` aqui: ainda não existe provider.
8. OpenAPI (lições do post 1): `OpenApiSecuritySchemeReference` com `context.Document`, números `["integer","string"]`, `[ProducesResponseType]` 201/204, `Examples` em vez de `Example`, modelos em `Microsoft.OpenApi` (2.x).

Paridade (o orquestrador confere):
- `smoke.sh` e `load.js` byte a byte iguais (copiar desta spec).
- Textos de erro, `type`s, `correlationId` em todo ProblemDetails, header `X-Correlation-Id` em toda resposta.
- `/api/di/lifetimes`, `/api/di/decorator`, `/api/di/registrations` com as MESMAS chaves JSON.
- Documento no Mongo idêntico ao do post 1 (sem `_class`, `price` Decimal128, `stock` int32).

## Qualidade
O ambiente dos agentes NÃO acessa Maven Central nem NuGet: não dá para compilar localmente. O build, os testes, o
Docker e o smoke rodam no GitHub Actions. Então:
- Código conservador, APIs que existem nas versões alvo; revise imports, pacotes e assinaturas duas vezes.
- Deixe a lista de incertezas em `orquestracao/02-injecao-dependencia/validacao-<stack>.md` (o orquestrador completa com o que quebrou no CI).
- Nada de `git init`/push: o orquestrador cuida do git.

## Fontes das versões (consultadas em 07/12/2026)
- Spring Boot 4.2.0: https://spring.io/blog/2026/11/19/spring-boot-4-2-0-available-now/
- Spring Boot 4.2 / Framework 7.1 (checklist de terceiro): https://ankurm.com/spring-boot-4-2-spring-framework-7-1-upgrade-checklist/
- BeanRegistrar: https://docs.spring.io/spring-framework/reference/7.1/core/beans/java/programmatic-bean-registration.html
- springdoc 3.x para Boot 4: https://github.com/springdoc/springdoc-openapi (3.2.1 validada no post 1)
- MongoDB.Driver 3.14.1: https://www.nuget.org/packages/MongoDB.Driver
- .NET 10.0.15 (10/11/2026): https://support.microsoft.com/help/5135241
- `KeyedService.AnyKey` no .NET 10: https://learn.microsoft.com/dotnet/core/compatibility/extensions/10.0/getkeyedservice-anykey
- `FromKeyedServicesAttribute`: https://learn.microsoft.com/dotnet/api/microsoft.extensions.dependencyinjection.fromkeyedservicesattribute
