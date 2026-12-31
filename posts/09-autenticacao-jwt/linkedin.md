# Texto do post — LinkedIn #9

> Anexar: `carrossel.pdf`, exportado do canvas de design. Publicação prevista: sexta, 01/01/2027 (Ano Novo: o Leão decide o dia).
> [RESULTADO] = números do k6 (medianas), a preencher depois da validação local. Antes de publicar, tornar públicos os dois repos.

---

Mandei o mesmo token inválido para a mesma rota pública, em Java e em .NET.

O Spring respondeu 401. O .NET respondeu 200.

Nenhum dos dois está errado.

Esse é o **post #9 da série ASP.NET Core 10 vs Spring Boot 4: autenticação com JWT**.

1️⃣ **Por que a diferença?** O Spring Security confere todo token que aparece, antes de saber qual é a rota. O .NET confere e anota a falha, mas quem decide é a rota. Se o seu front manda um token vencido em toda chamada, isso muda o que o usuário vê.

2️⃣ **Validar o token é só configuração.** issuer-uri no Spring, Authority no .NET. Assinatura, emissor e validade já vêm conferidos. No Docker, a mesma configuração quebra: o endereço que está no token não é o que o container alcança.

3️⃣ **O que um lado tem pronto e o outro escreve à mão:**
• Scope que vira permissão: no Spring, automático. No .NET, um helper seu.
• 401 e 403 com corpo no padrão da API: no .NET, já vem. No Spring, são dois handlers.

4️⃣ **A armadilha do .NET:** RequireClaim("scope", "products:write") funciona até o cliente ganhar um segundo scope. A comparação é com o texto inteiro, e quem tem mais permissão passa a levar 403.

5️⃣ **Os padrões que ninguém confere:**
• No .NET, um token vencido há 3 minutos ainda entra. A tolerância é de 5 minutos.
• No Spring, um token sem data de validade é aceito, e nunca vence.

E o ponto forte de cada um?
🔸 **Spring Security:** do scope à regra da rota, sem código no meio.
🔸 **ASP.NET Core:** o erro já sai no formato certo, e o dotnet user-jwts gera um token de desenvolvimento sem subir servidor.

📊 k6, 50 usuários simultâneos, 2 CPUs e 1 GB por app, conferindo a assinatura em 3 de cada 4 chamadas:
• Spring: [RESULTADO] req/s, p99 de [RESULTADO] ms com token válido
• .NET: [RESULTADO] req/s, p99 de [RESULTADO] ms com token válido

Código nos comentários 👇
Próximo post: autorização, com @PreAuthorize e policies. Na sua API, qual é a tolerância para um token vencido?

#java #springboot #dotnet #aspnetcore #jwt #api

---

**Primeiro comentário (links):**

📦 Java: https://github.com/LeaoSomogyi/lkd-autenticacao-jwt-9-java
📦 .NET: https://github.com/LeaoSomogyi/lkd-autenticacao-jwt-9-net
🧪 Os dois têm Swagger em /swagger, com o Authorize ligado ao Keycloak. Mande um token qualquer em GET /api/products e compare.
📚 Série completa e docker-compose lado a lado: https://github.com/LeaoSomogyi/lkd-java-vs-net-posts
