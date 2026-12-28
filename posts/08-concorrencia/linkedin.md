# Texto do post — LinkedIn #8

> Anexar: `carrossel.pdf`, exportado do canvas de design. Publicação prevista: terça, 29/12/2026.
> [RESULTADO] = números do k6 (medianas), a preencher depois da validação local. Os outros números são do CI e estão em `README.md`.

---

200 threads. 200 ms esperando o banco.

Sua API para em 1.000 requisições por segundo, com a CPU parada.

Java e .NET resolveram isso em lugares diferentes:
• O **Java** mudou a thread. O código continua bloqueante.
• O **.NET** mudou o código. É o async/await.

Esse é o **post #8 da série ASP.NET Core 10 vs Spring Boot 4: concorrência**.

1️⃣ **"No Spring Boot 4, virtual threads já vêm ligadas."** Li isso em mais de um lugar. Fui ao código da versão 4.2.1: o padrão é false. Se você não ligou spring.threads.virtual.enabled, continua com o pool de 200.

2️⃣ **Task.WhenAll não cria paralelismo.** Três consultas de 100, 150 e 200 ms levam 200 ms juntas. Com um .Result no meio do caminho, as mesmas três levaram 452 ms. Compila, passa no teste e ninguém percebe.

3️⃣ **O cliente desistiu. E o servidor?**
• .NET: o CancellationToken avisa, e o trabalho para.
• Spring MVC: ninguém avisa. Ele trabalha até o fim, para ninguém. A defesa é ter um prazo.

4️⃣ **O que um lado tem pronto e o outro escreve à mão:**
• Limitar um método a 2 execuções: no Spring, @ConcurrencyLimit(2). No .NET, um SemaphoreSlim com try e finally.
• 2 rodando, 2 na fila e 503 para o resto: no .NET, configuração. No Spring, um interceptor à mão.

E o ponto forte de cada um?
🔸 **Virtual threads:** código simples, e uma propriedade muda a API inteira.
🔸 **async/await:** a espera aparece no código, e o cancelamento vai junto.

📊 k6, 1.000 usuários simultâneos, 200 ms de espera por requisição, 2 CPUs e 1 GB por app. O teto teórico é 5.000 req/s:
• Spring com virtual threads: [RESULTADO] req/s
• Spring com o pool padrão: [RESULTADO] req/s
• .NET com async: [RESULTADO] req/s
• .NET com chamada bloqueante: [RESULTADO] req/s

Nenhum dos dois faz a CPU render mais. Eles só param de pagar pela espera.

Código nos comentários 👇
Próximo post: autenticação com JWT. Na sua API, virtual threads estão ligadas ou você só acha que estão?

#java #springboot #dotnet #aspnetcore #virtualthreads #api

---

**Primeiro comentário (links):**

📦 Java: https://github.com/LeaoSomogyi/lkd-concorrencia-8-java
📦 .NET: https://github.com/LeaoSomogyi/lkd-concorrencia-8-net
🧪 Os dois têm Swagger em /swagger. Chame /api/concurrency/threads algumas vezes e compare a thread antes e depois da espera.
📚 Série completa e docker-compose lado a lado: https://github.com/LeaoSomogyi/lkd-java-vs-net-posts
