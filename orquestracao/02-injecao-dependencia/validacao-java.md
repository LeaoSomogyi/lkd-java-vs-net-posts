# validacao-java: pontos para validar no primeiro build (lkd-injecao-dependencia-2-java)

O código foi escrito SEM acesso ao Maven Central e só com JDK 21 local (sem compilar contra o Spring e sem
rodar testes). Checagem feita: `javac` do JDK 21 sem classpath em todos os `.java`. Os únicos erros foram
símbolos/pacotes de dependências ausentes (nenhum erro de sintaxe). `smoke.sh` e `load.js` conferidos byte a
byte contra a spec (script Python) e `bash -n scripts/smoke.sh` OK. `ci.yml` copiado sem mudanças do post #1
(porta 8081, gatilhos main/feat/**/ci/**/PR/workflow_dispatch).

## Incertezas (da mais para a menos provável de quebrar)

1. **`@TestBean` na classe base abstrata** (`AbstractApplicationTest`):
   `@TestBean(name = "mongoProductRepository", methodName = "inMemoryProductRepository") ProductRepository`,
   com o método `static` na própria classe base. Pontos de dúvida: (a) a busca do factory method na hierarquia
   quando o teste concreto é subclasse em outro pacote; (b) a substituição por NOME de um bean cujo tipo real é
   `MongoProductRepository` com um campo do tipo `ProductRepository` (o Spring checa nome + tipo compatível; deve
   passar). Plano B: `@MockitoBean(name = "mongoProductRepository")` com `Mockito.mock(ProductRepository.class,
   AdditionalAnswers.delegatesTo(new InMemoryProductRepository()))`; nesse caso a cadeia nos testes vira o nome
   da classe do mock, e os asserts de `chain` precisam usar `startsWith`/só o 1º elemento.
2. **`@SpringBootTest` sem Mongo, mas SEM excluir a auto-configuração do Mongo** (divergência consciente da
   spec, que pede "autoconfig de Mongo excluído"). Motivo: no Boot 4 as auto-configs mudaram de módulo/nome
   (`spring-boot-mongodb`, `spring-boot-data-mongodb`) e uma exclusão por nome de classe errado derruba o
   contexto ("could not be excluded because they are not auto-configuration classes"). O post #1 provou que o
   contexto sobe sem Mongo (driver conecta de forma preguiçosa, `auto-index-creation: false`). O
   `SpringDataProductRepository` é criado, mas nunca chamado (o `MongoProductRepository` foi trocado).
3. **Filtro antes do escopo de request (`@Order(0)` x `OrderedRequestContextFilter` -105).** ATENÇÃO: os testes
   com MockMvc NÃO pegam esse erro, porque o próprio `MockMvc.perform` publica a requisição no
   `RequestContextHolder` antes da cadeia de filtros. Só o **smoke no Docker** (Tomcat de verdade) valida. Se
   der `ScopeNotActiveException` no smoke: conferir se o Boot 4.2 ainda registra o `requestContextFilter` (e a
   ordem dele); plano B: registrar o filtro via `FilterRegistrationBean` com ordem explícita, ou declarar um
   `RequestContextFilter` próprio com `@Order(Ordered.HIGHEST_PRECEDENCE)`.
4. **Expressões JsonPath com filtro nos testes** (`$.services[?(@.name == 'black-friday')].contract` com
   `contains(...)`, `hasSize(...)`, e no `OpenApiTest`
   `$.paths['/api/products/{id}/price'].get.parameters[?(@.name == 'policy')].schema.enum[*]` com
   `containsInAnyOrder`). Sintaxe padrão do Jayway, mas a forma de "achatamento" do resultado pode variar.
   Se falhar, trocar por `JsonPath.read` + AssertJ.
5. **`/api/di/registrations` (`ContainerIntrospectionService`)**:
   - injeção de `ConfigurableListableBeanFactory` por construtor (funciona via a dependência resolvível
     `BeanFactory`; plano B: `implements BeanFactoryAware`);
   - o proxy de escopo é descartado por "existe `scopedTarget.<nome>`"; o alvo aparece com o nome sem prefixo;
   - `getType` do decorator (`@Bean` com retorno `ProductRepository`) depende de a instância já existir para
     devolver `CountingProductRepository` (existe: o endpoint roda depois do refresh). Se vier a interface, o
     filtro `type.isInterface()` o descartaria e o smoke acusaria "registrations sem o decorator". Plano B:
     declarar o retorno do `@Bean` como `CountingProductRepository`;
   - `SpringDataProductRepository` fica de fora (o tipo resolvido é proxy JDK `jdk.proxy...` ou a interface;
     os dois casos são filtrados). A spec deixa a escolha livre: documentado no README e no javadoc.
6. **`BeanRegistrar` (Spring Framework 7)**: `org.springframework.beans.factory.BeanRegistrar`,
   `register(BeanRegistry registry, Environment env)`, `registry.registerBean("regular", RegularPricingPolicy.class)`,
   ligado por `@Import` numa `@Configuration(proxyBeanMethods = false)`. Conferido na doc do 7.0. Plano B:
   `@Bean("regular")`/`@Bean("clearance")` em `PricingConfig` e documentar.
7. **`CaptiveDependencyDetector` e `getDependenciesForBean`**: o `ConstructorResolver` chama
   `registerDependentBean` para cada argumento autowired, então `diController -> transientProbe` deve aparecer.
   O plano B da spec (parâmetros de construtor + `getBeanNamesForType`) **já está implementado** como fallback
   automático para singletons sem dependências registradas. Se o teste passar só por causa do fallback, anotar
   aqui.
8. **`ApplicationContextRunner` e `@ConditionalOnMissingBean`** (teste do `Clock`): conto com `withBean(...)`
   sendo registrado antes da `ClockConfig` (e, de qualquer forma, antes do processamento das classes de
   configuração no refresh). Se o default não recuar, o teste `aClockRegisteredBeforeWinsOverTheDefault` falha
   com dois `Clock`.
9. **`@WebMvcTest` + `@Import({WebConfig.class, ApiKeyInterceptor.class, RequestContext.class})`**: o
   `RequestContext` (`@Component` comum) não entra no slice; o import de classe `@RequestScope` aplica o proxy
   de escopo (`registerBeanDefinitionForImportedConfigurationClass`). `ApiKeyInterceptor` provavelmente já entra
   no slice (é `HandlerInterceptor`); o import duplicado é deduplicado pelo parser de configuração.
10. **Jackson 3 + `@JsonProperty("transient")` em componente de record** (`LifetimesResponse`): `transient` é
    palavra reservada em Java. As anotações continuam em `com.fasterxml.jackson.annotation` no Jackson 3.
11. **Contador do `ScopedProbe`**: o proxy CGLIB usa Objenesis e não deve chamar o construtor. Se contar, o
    `created.scoped` sai com +1 (o smoke não verifica).
12. **Teste `created.transient` cresce exatamente 2 entre duas chamadas**: contadores estáticos valem para a
    JVM inteira; os testes de `ApplicationContextRunner` não criam `TransientProbe`, e o JUnit roda em série.
    Se o surefire ficar paralelo no futuro, esse assert fica frágil.
13. **Placeholder da peça 6**: `app.pricing.black-friday.enabled: ${APP_PRICING_BLACK_FRIDAY_ENABLED:true}`. Usei
    placeholder explícito porque o relaxed binding canônico remove o hífen (`APP_PRICING_BLACKFRIDAY_ENABLED`);
    o mapeamento "legado" com `_` deve existir, mas não quis depender dele. Validar com
    `BLACK_FRIDAY_ENABLED=false docker compose up -d app` (fora do CI).
14. **Versões**: parent `spring-boot-starter-parent:4.2.0` e springdoc 3.2.1 (da spec). Mockito/ByteBuddy no
    JDK 25 com `-XX:+EnableDynamicAgentLoading` (igual ao post #1).

## Divergências conscientes da spec (lado Java)

- Auto-config do Mongo **não** excluída nos `@SpringBootTest` (item 2 acima).
- `PricingConfig` e `PricingPoliciesRegistrar` ficam no pacote `config` (não em `pricing`), para o filtro do
  `/registrations` (que exclui `config`) não precisar de exceção caso o registrar vire bean.
  `PricingService` e `ContainerIntrospectionService` ficam em `service`.
- `ApiKeyInterceptor` exige a chave só em POST/PUT/DELETE (o post #1 incluía PATCH), conforme a spec.
- 500: detail agora é `"An unexpected error occurred."` (a spec do post #2 encurtou a frase do post #1).
- O advice lê o `correlationId` do `RequestContext` injetado; se o escopo não estiver ativo, cai no MDC
  (rede de segurança, não deveria acontecer).

## Pontos de PARIDADE para o orquestrador conferir com o repo .NET

- `/api/di/lifetimes`: chaves `stack`, `requestId`, `singleton|scoped|transient {controller, service, same}`,
  `transientFromProvider {first, second, same}`, `created {singleton, scoped, transient}`. Ids com 8 hex
  minúsculos. `stack = "spring-boot-4"`.
- **Diferença intencional**: `transient.controller` NÃO muda entre requisições no Java (cativa) e muda no .NET;
  `created.transient` cresce 2/req no Java e 4/req no .NET.
- `/api/di/decorator`: `chain` = `["CountingProductRepository","MongoProductRepository"]` (testes:
  `InMemoryProductRepository`), `calls` sempre com as 5 chaves na ordem `findAll, findById, insert, update,
  deleteById`. No Java, `update` via PUT conta `findById` + `update` (o service carrega antes de atualizar);
  conferir se o .NET faz o mesmo, senão os contadores divergem no mesmo roteiro de chamadas.
- `/api/di/registrations` (lado Java, esperado no Docker, ordenado por contract/implementation/name):
  `ApiKeyInterceptor`, `ContainerIntrospectionService`, `CorrelationIdFilter`, `GlobalExceptionHandler`,
  `LifetimeService`, `PricingPolicy` x3 (`black-friday`, `clearance`, `regular`), `PricingService`,
  `ProductRepository` x2 (`CountingProductRepository`/`countingProductRepository`,
  `MongoProductRepository`/`mongoProductRepository`), `ProductService`, `RepositoryMetrics`, `RequestContext`
  (scoped), `ScopedProbe` (scoped), `SingletonProbe`, `TransientProbe` (transient). Todo `name` preenchido
  (no .NET só os keyed). A lista NÃO é igual à do .NET (outra stack, outros componentes): o smoke só confere
  os 3 lifetimes, `black-friday` e o decorator.
- `/price`: `policy` ausente ou vazio → `regular`; política validada ANTES do produto (política inválida +
  produto inexistente = 400); detail `Pricing policy '<k>' does not exist. Available: black-friday, clearance, regular.`;
  `finalPrice` com HALF_UP e 2 casas; `basePrice` sai como número (`199.90`).
- ProblemDetails: `type` rfc9110 (15.5.1/15.5.2/15.5.5/15.6.1), `title`, `status`, `detail`, `instance`,
  `correlationId`; header `X-Correlation-Id` em toda resposta (setado antes da cadeia).
- Correlation id fora de `^[A-Za-z0-9._-]{1,64}$` → UUID novo com hífens.
- POST sem chave + corpo inválido: Java 401, .NET 400 (diferença do post #1 mantida).
- OpenAPI: `policy` com `enum` [regular, black-friday, clearance] no Java (no .NET a spec aceita só descrição).

## O que quebrou no CI (preenchido pelo orquestrador, 07/12/2026)

**Nada.** Verde no 1º ciclo (run 47824873333 na `feat/injecao-dependencia`, 47825610534 na `main`):
`mvn -B verify` com 41 testes (Spring Boot 4.2.0, Java 25.0.5 no container), Docker Compose + `smoke.sh` verde em `:8081`.

- Nenhuma das incertezas acima se confirmou no CI: `@TestBean` na base abstrata, `BeanRegistrar`,
  `getDependenciesForBean` no `CaptiveDependencyDetector` e o `@Order(0)` do `CorrelationIdFilter` no Tomcat real
  (o smoke recebeu `requestId == "smoke-123"`, sem `ScopeNotActiveException`).
- Smoke: `transient.controller` ficou igual entre as duas chamadas (`a5b74a0b -> a5b74a0b`): a dependência cativa
  aparece como planejado. 17 registros no `/registrations`.
- Não coberto pelo CI: o passo "Documento gravado no Mongo" imprime `[]` porque o smoke apaga o produto no fim.
  O formato do documento (sem `_class`, `price` Decimal128) e a interoperabilidade ficam para a validação local.

## Validação local (07/12/2026)

- Build local pelo compose do hub, os dois apps no mesmo Mongo; `smoke.sh` verde em `:8081` e `:8082`; `smoke.sh` e `load.js` idênticos.
- Interoperabilidade nos dois sentidos: JSON do produto e cotações iguais. Documento no Mongo sem `_class`, `price` decimal128, `stock` int32, `createdAt` date.
- `BLACK_FRIDAY_ENABLED=false` via env remove o bean `black-friday` (400 com `Available: clearance, regular.`, 16 registros): incerteza 13 resolvida.
- k6: 5 rodadas por stack, resultados em `posts/02-injecao-dependencia/perf/results/`.
