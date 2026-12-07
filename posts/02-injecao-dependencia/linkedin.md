# Texto do post — LinkedIn #2

> Anexar: `carrossel.pdf`, exportado do canvas de design. Publicação: terça, 08/12/2026.
> Rascunho: substituir cada [RESULTADO] pelos números do k6 depois da validação local.

---

Chamei o mesmo endpoint duas vezes. No ASP.NET Core, o objeto "transient" era novo a cada requisição. No Spring Boot, era **o mesmo objeto**, para sempre.

Nenhum dos dois está com bug. Esse é o **post #2 da série ASP.NET Core 10 vs Spring Boot 4: injeção de dependência.**

Os dois frameworks têm um container de DI no centro, mas pensam de jeitos opostos:

🔸 **Spring:** todo bean tem nome, o padrão é singleton e o container faz "mágica" por você (proxy de escopo, `Map<String, T>`, `@ConditionalOnProperty`).
🔸 **ASP.NET Core:** o container é mínimo e explícito. Você escolhe o lifetime em cada linha, e ele valida o grafo no startup.

O que mais me surpreendeu:

1️⃣ **A dependência cativa.** No Spring, o controller é singleton. Um bean prototype injetado nele é criado uma vez e fica preso lá, sem aviso. No ASP.NET, o controller nasce a cada requisição, e um scoped dentro de singleton derruba a aplicação no startup (`ValidateScopes`).

2️⃣ **O que um lado tem pronto e o outro escreve à mão.** E vale nos dois sentidos:
• `@ConditionalOnProperty` no Spring vira um `if` na configuração no .NET.
• `@Primary` + `@Qualifier` (decorator) vira uma factory de 4 linhas no .NET.
• Já a detecção de dependência cativa, pronta no .NET, eu tive que escrever à mão no Spring: ~60 linhas percorrendo o container num teste.

3️⃣ **Dados da requisição em singleton.** No Spring, um `@RequestScope` entra até num filtro singleton, porque chega um proxy. No ASP.NET, isso é proibido: o middleware recebe o scoped como parâmetro do `InvokeAsync`.

E a performance? Mesmo teste de carga (k6, 50 usuários simultâneos, 2 CPUs e 1 GB por app), medindo o custo de resolver dependências a cada requisição:

📊 [RESULTADO: req/s e p50 dos dois lados]
📊 [RESULTADO: p95/p99 e leitura dos números]

Código nos comentários 👇
Próximo post: serialização JSON (Jackson 3 x System.Text.Json). Você já foi mordido por uma dependência cativa?

#java #springboot #dotnet #aspnetcore #backend #softwarearchitecture

---

**Primeiro comentário (links):**

📦 Java: https://github.com/LeaoSomogyi/lkd-injecao-dependencia-2-java
📦 .NET: https://github.com/LeaoSomogyi/lkd-injecao-dependencia-2-net
🧪 Os dois têm Swagger em /swagger, e o endpoint /api/di/lifetimes mostra a dependência cativa ao vivo.
📚 Série completa e docker-compose lado a lado: https://github.com/LeaoSomogyi/lkd-java-vs-net-posts
