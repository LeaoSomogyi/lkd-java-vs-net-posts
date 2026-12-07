# Texto do post — LinkedIn #2

> Anexar: `carrossel.pdf`, exportado do canvas de design. Publicação: terça, 08/12/2026.
> Números do k6 de 07/12/2026 (ver "Lendo os números" no README do post).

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

E a performance? Mesmo teste de carga (k6, 50 usuários simultâneos, 2 CPUs e 1 GB por app, configuração padrão, mediana de 4 rodadas após o warmup):

📊 O ASP.NET sustentou 45,5 mil req/s, contra 5,9 mil do Spring. O p99 ficou em 5 ms contra 85 ms.
📊 Mas o profile do Java mostra a DI em só ~7% da CPU. E o endpoint que nem toca no banco teve a mesma cauda de ~70 ms: era o container batendo no limite de 2 CPUs.

Ou seja: esse teste não mede "o custo da DI", e eu não vou fingir que mede. O que me intrigou foi outra coisa: do post #1 para cá, o Java ficou 3,5x mais caro por requisição e o .NET não mudou nada. Ainda não sei por quê. Vai ser investigado no post de concorrência.

Código nos comentários 👇
Próximo post: serialização JSON (Jackson 3 x System.Text.Json). Você já foi mordido por uma dependência cativa?

#java #springboot #dotnet #aspnetcore #backend #softwarearchitecture

---

**Primeiro comentário (links):**

📦 Java: https://github.com/LeaoSomogyi/lkd-injecao-dependencia-2-java
📦 .NET: https://github.com/LeaoSomogyi/lkd-injecao-dependencia-2-net
🧪 Os dois têm Swagger em /swagger, e o endpoint /api/di/lifetimes mostra a dependência cativa ao vivo.
📚 Série completa e docker-compose lado a lado: https://github.com/LeaoSomogyi/lkd-java-vs-net-posts
