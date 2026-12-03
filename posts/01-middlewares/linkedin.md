# Texto do post — LinkedIn #1

> Anexar: `carrossel.pdf` (5 páginas), exportado do canvas de design.

---

Passei anos no .NET. Há um ano lidero um time Java. E toda semana me pego traduzindo um framework para o outro na cabeça.

Então decidi estudar em público: **uma série comparando ASP.NET Core 10 e Spring Boot 4**, com a mesma API implementada nas duas stacks, código aberto e Docker pronto pra rodar.

Não é pra eleger vencedor. É pra entender como cada um pensa.

**Post #1: o pipeline de middlewares.**

Montei as mesmas 4 peças nos dois lados: correlation id, tempo de resposta, API key nas rotas de escrita e tratamento global de erro com ProblemDetails (RFC 9457).

O que mais me surpreendeu:

🔸 Um POST sem API key e com body inválido devolve **401 no Spring** e **400 no ASP.NET**. Mesmo contrato, ordem de execução diferente.

🔸 Colocar um header *depois* do controller é trivial no ASP.NET (`Response.OnStarting`). No Spring, a resposta já commitada ignora o header em silêncio, e a saída é bufferizar o corpo.

🔸 No ASP.NET o tratamento de erro embrulha o pipeline inteiro. No Spring, o `@RestControllerAdvice` vive dentro do DispatcherServlet, então uma exceção num Filter não chega nele.

Cada lado tem um ponto forte claro: o Spring entrega ~20 exceções do MVC já convertidas em ProblemDetail, e o ASP.NET deixa a ordem do pipeline explícita, linha a linha, no Program.cs.

E a performance? Rodei o mesmo teste de carga (k6, 50 usuários simultâneos, 2 CPUs e 1 GB por app, configuração padrão, mediana de 4 rodadas após o warmup):

📊 O Spring teve a menor mediana: 0,49 ms contra 0,89 ms.
📊 O ASP.NET entregou 2,2x mais throughput (46 mil vs 21 mil req/s) e uma cauda bem mais curta (p99 de 3,7 ms vs 44 ms).

Aquele p99 do Java me deixou curioso. Desconfio de modelo de threads e de heap padrão em container, mas isso merece um post só dele.

Código nos comentários 👇
Próximo post: injeção de dependência. Qual tema você quer ver na série?

#java #springboot #dotnet #aspnetcore #backend #softwarearchitecture

---

**Primeiro comentário (links):**

📦 Java: https://github.com/LeaoSomogyi/lkd-middlewares-1-java
📦 .NET: https://github.com/LeaoSomogyi/lkd-middlewares-1-net
🧪 Os dois têm Swagger em /swagger pra testar no navegador.
📚 Série completa e docker-compose lado a lado: https://github.com/LeaoSomogyi/lkd-java-vs-net-posts
