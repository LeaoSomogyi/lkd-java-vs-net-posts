# Texto do post — LinkedIn #6

> Anexar: `carrossel.pdf`, exportado do canvas de design. Publicação prevista: terça, 22/12/2026.
> Números do k6 de 21/12/2026 (medianas das rodadas 2 a 5), detalhados em `README.md`.

---

Mandei o mesmo POST errado para a mesma API, em Java e em .NET.

O .NET me disse quais campos estavam inválidos. O Spring, no padrão, disse só: "Invalid request content."

Antes de alguém comemorar: no erro seguinte, o jogo virou.

Esse é o **post #6 da série ASP.NET Core 10 vs Spring Boot 4: validação e tratamento de erros**.

1️⃣ **O que um lado tem pronto e o outro escreve à mão.** Nos dois sentidos:
• Lista de campos inválidos no 400: no .NET, o [ApiController] entrega. No Spring, são dois métodos que você escreve uma vez por projeto.
• Exceção que já sabe virar resposta: no Spring, a classe estende ErrorResponseException, com status, título e detalhe, e acabou. No .NET, é um switch central, exceção por exceção.

2️⃣ **SKU repetido sem try/catch no controller.** E sem perguntar antes ao banco se ele já existe: duas requisições ao mesmo tempo ouvem "não" e as duas gravam. Quem garante é o índice único. A recusa do banco vira 409.

3️⃣ **401 ou 400?** Sem chave e com o corpo inválido, meus posts anteriores davam 401 no Java e 400 no .NET. A diferença era só o lugar da checagem no pipeline. Agora os dois dão 401: quem não tem a chave não descobre nem os campos.

4️⃣ **E o FluentValidation?** Também entrou, com exatamente a mesma resposta. Duas pegadinhas:
• o When() vale para a cadeia inteira e pode desligar o seu NotEmpty()
• o pacote que ligava tudo ao MVC está depreciado: hoje essa ligação é um filtro seu

E o ponto forte de cada um?
🔸 **Spring Boot:** criar um erro novo é criar uma classe. Status, título e detalhe moram nela.
🔸 **.NET:** o 400 completo já vem no caminho padrão, e trocar o motor de validação não muda o contrato.

📊 Quanto custa errar? k6, 50 usuários simultâneos, 2 CPUs e 1 GB por app, 4 de cada 5 chamadas falhando de propósito. Frio (primeiros 30 s): .NET 23,8 mil req/s, Spring 4,2 mil. Aquecido: .NET 24,1 mil, Spring 21,1 mil, com as faixas se sobrepondo. Compare frio com frio e quente com quente.
📊 DataAnnotations x FluentValidation no mesmo app: sem diferença que dê para apontar (24,1 mil x 21,9 mil req/s aquecido, faixas sobrepostas).

Código nos comentários 👇
Próximo post: acesso a dados no MongoDB. Na sua API, SKU repetido devolve 400, 409 ou 500?

#java #springboot #dotnet #aspnetcore #fluentvalidation #api

---

**Primeiro comentário (links):**

📦 Java: https://github.com/LeaoSomogyi/lkd-validacao-erros-6-java
📦 .NET: https://github.com/LeaoSomogyi/lkd-validacao-erros-6-net
🧪 Os dois têm Swagger em /swagger. Mande um POST vazio (`{}`) para os dois e compare as respostas.
📚 Série completa e docker-compose lado a lado: https://github.com/LeaoSomogyi/lkd-java-vs-net-posts
