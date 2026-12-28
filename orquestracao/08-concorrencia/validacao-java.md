# validacao-java: post #8, concorrência (lkd-concorrencia-8-java)

Escrito SEM Maven Central e SEM Docker Hub: **`mvn verify` não rodou e nenhum container subiu.** JDK local 21 (o projeto pede 25).

**O que foi checado aqui**
- **Tipos:** `javac -sourcepath` contra os clones nas tags da spec (Framework 7.1.1, Boot 4.2.1, springdoc 3.3.1...). Zero erros em
  `src/main` e `src/test`; dois erros plantados de propósito foram acusados.
- **Execução parcial:** as mesmas bibliotecas compiladas do fonte com o ECJ, com trechos opcionais (Kotlin, Vavr...) retirados. De 110
  execuções, **97 passaram**. As 13 que falharam são do ambiente: 4 por falta do Hibernate Validator, 8 por falta do Kotlin
  (`Sort.by(Product::getId)`) e 1 por não haver contexto do Boot. Não equivale ao CI:
  - `ConcurrencyLimitSelfInvocationTest`, `SupplierFanOutTest`, `MdcDoesNotFollow...`: código de verdade, sem adaptação.
  - `VirtualThreadsTest` e `PlatformThreadsTest`: **Tomcat 11 de verdade**, montado à mão, com o `VirtualThreadExecutor` que o Boot usa.
  - Testes com MockMvc: contexto montado à mão, **sem Boot**.
  - **Não rodaram:** `OpenApiTest`, `WebSliceTest`, `AppPropertiesTest`, `ValidationApiTest`, `BigDecimalDigitsValidatorTest` e os de
    repository e índices.
- `smoke.sh` e `load.js` iguais aos da spec (`cmp`), nenhum erro encontrado. YAML e XML por parser, `docker compose config`, `bash -n` em
  cada `run:`, links e âncoras do README, três diagramas renderizados e olhados.

## Conferido (não é mais incerteza)

| Ponto da spec | Resultado |
|---|---|
| Padrão de `spring.threads.virtual.enabled` | `false` em `Threading.java`. Lido |
| O cliente desistiu: +3/+3/+0 | confirmado no Tomcat 11, com o cliente HTTP do JDK. Executado |
| `invokeAll` com prazo | ordem mantida, atrasada em `CANCELLED` e interrompida. Executado |
| Um `Executor` como bean derruba o `applicationTaskExecutor` | sim, em silêncio. Executado com a autoconfiguração do Boot |
| `@ConcurrencyLimit`: chamada interna e falta do `@EnableResilientMethods` | nos dois casos não limita. Executado |
| `server.tomcat.threads.max` com virtual threads | sem efeito (Tomcat executado; a nota está na documentação do Boot) |
| `policy = REJECT` (7.0.3) e `accessTimeout` (7.1.1) | os `@since` batem |
| JEP 543 final no JDK 28, março/2027 | confirmado no InfoQ |

## Incertezas (da mais para a menos provável de quebrar)

1. **`OpenApiTest`, `enum` do `mode`:** depende de como o springdoc junta o `@Parameter(schema)` com o `@Pattern`. Plano B: ver o JSON
   impresso em "Respostas reais" e ajustar a asserção.
2. **`WebSliceTest`:** supõe que a fatia inclui o novo `ExportLimitInterceptor` (é um `HandlerInterceptor`, como o da chave). Plano B: `@Import`.
3. **Tempo no CI:** `quote` paralelo < 440 ms, seis esperas em virtual threads < 550 ms, `waitedMs` máximo >= 350. Plano B: subir os tetos.
4. **Passo "O cliente desistiu" através da porta do Docker:** no Java o resultado não depende de o app perceber o fechamento.
5. **`@TestBean` numa classe mãe comum** (`AbstractFakeRepositoryTest`), agora com três contextos em vez de um.
6. **429 do Maven Central:** re-run do job.

## Imprecisões da spec

Nenhuma que mude o contrato. Três detalhes:
1. **`@ConcurrencyLimit` não garante ordem de chegada:** o lock interno não é justo, e quem chega pode passar na frente de quem foi
   acordado (lido no `ConcurrencyThrottleSupport`). Está nas pegadinhas do README.
2. **Além de esconder o executor**, há uma saída oficial: `@Bean(defaultCandidate = false)` (documentação do Boot).
3. **O `context-propagation` já traz um accessor do MDC** (`Slf4jThreadLocalAccessor`), mas é preciso registrá-lo.

## Divergências conscientes

- O `ExportLimitInterceptor` só age em GET e HEAD: `PUT` e `DELETE /api/products/export` caem no `{id}` com o mesmo caminho.
- O repository manteve o fragmento só com o `updateUnversioned` (documento sem `version`), rebatizado de `UnversionedProductRepository`.
- `page` além do que o driver aceita: conta e devolve página vazia, sem consultar (antes passava pela busca).
- Os testes com Tomcat usam um pool de 2 threads: o efeito das 200 aparece com 6 requisições.
- O CI imprime o log do app duas vezes: recriar o container no modo errado apagaria o primeiro.

## Paridade com o .NET (o orquestrador confere)

| Entrada | Java | .NET (segundo a validacao-net) |
|---|---|---|
| `?mode=%20` | 400 | 200 |
| `?mode=parallel&mode=turbo` | 400 (os valores são juntados com vírgula; não executado) | 200, vale o primeiro |
| `?slow=1`, `yes`, `on` | 200 | 400 |
| `mode=` ou `slow=` vazios | padrão (executado) | padrão, pela spec |
| `HEAD /api/products/export` | atendido e limitado | não conferido |
| `quote` no modo errado | continua paralelo | leva a soma, e pode sair incompleto |

Empate no `bestOffer`: fica o primeiro da lista (alfa, beta, gama).

## O que quebrou no CI (preenchido pelo orquestrador)

Nada. Verde no **1º ciclo**, com 157 testes. Nenhuma das incertezas acima se confirmou.

- **Branch**: https://github.com/LeaoSomogyi/lkd-concorrencia-8-java/actions/runs/52294442582
- **`main`**: https://github.com/LeaoSomogyi/lkd-concorrencia-8-java/actions/runs/52295032404

Confirmado no container: modo `virtual` no log e G1; sequencial 451 ms e paralelo 200 ms; prazo cortado em 500 ms; 6 `labels` com `concurrent` máximo 2; 4x 200 e 2x 503 no `export`;
cliente que desistiu = +3 / +3 / +0; modo `platform` com o `quote` ainda em 200 ms. Nas seis leituras de `threads`, a virtual thread foi a mesma e o carrier também (máquina ociosa): a troca de
carrier é possível, mas não apareceu aqui. O artigo não pode dizer que ela foi vista.

Pendência fora do código: o primeiro push num repo vazio fez da `feat/concorrencia` a branch padrão, e a API não deixou a rotina trocar (403). O Leão troca com
`gh repo edit LeaoSomogyi/lkd-concorrencia-8-java --default-branch main`. **Lição:** em repo vazio, empurrar a `main` primeiro.

**Não validado no CI:** os dois apps no MESMO Mongo (compose central) e o k6 nos quatro modos.

## Validação local (28/12/2026)

- Build local dos dois repos, `smoke.sh` ok em 8081 e 8082 no mesmo Mongo; testes: 157 Java e 210 .NET, sem falha.
- Interoperabilidade: cada lado lê o que o outro grava. Divergência de formato em datas com milissegundo terminado em zero: Java `.890Z`, .NET `.89Z`.
- k6 nos quatro modos: ver `posts/08-concorrencia/README.md`. No .NET, `MongoWaitQueueFullException` com a fila padrão do driver (500); corrigido com `WaitQueueSize = 10_000` (211 testes .NET, sem erro nas rodadas novas).
