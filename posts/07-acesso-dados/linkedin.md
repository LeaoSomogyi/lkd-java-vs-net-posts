# Texto do post — LinkedIn #7

> Anexar: `carrossel.pdf`, exportado do canvas de design. Publicação prevista: sexta, 25/12/2026 (é Natal: o Leão decide se adia para terça, 29/12).
> Números do k6 de 25/12/2026, Apple M5 na bateria (medianas das rodadas 2 a 5), detalhados em `README.md`.

---

Em Java, esta linha é uma consulta inteira ao banco:

findTop20ByStockLessThanOrderByStockAscIdAsc(int threshold)

Não tem implementação. O nome do método é a consulta.

Em .NET, eu escrevi o método. Em troca, o compilador confere até a média de preço que roda dentro do MongoDB.

Esse é o **post #7 da série ASP.NET Core 10 vs Spring Boot 4: acesso a dados no MongoDB**.

1️⃣ **O que um lado tem pronto e o outro escreve à mão.** Nos dois sentidos:
• Paginação com total: no Spring, um parâmetro Pageable. No .NET, um parser à mão, feito a partir do código-fonte do Spring, para as mesmas URLs darem a mesma página.
• Agregação: no .NET, é LINQ. Renomeou o campo, não compila. No Spring, é um texto dentro de uma anotação, e quem confere os nomes é um teste à mão.

2️⃣ **Duas pessoas editam o mesmo produto.** A segunda não pode apagar o trabalho da primeira sem saber.
• Spring: @Version em um campo, e acabou.
• .NET: a versão entra no filtro do update. Se nada casou, 409.

3️⃣ **Estoque: não leia, some e grave.** Duas requisições leem 10. Uma grava 7, a outra grava 12. O certo era 9. A condição e a soma têm de ir no mesmo comando, e aí as duas stacks são iguais.

4️⃣ **Uma ideia que envelheceu:** "no Spring Data, o nome do campo na consulta é sempre texto". Hoje existe Criteria.where(Product::getPrice), conferido pelo compilador.

Uma pegadinha de cada lado:
• Spring: save() com a versão nula vira INSERT
• .NET: FindOneAndUpdate devolve o documento ANTIGO, a não ser que você peça o novo

E o ponto forte de cada um?
🔸 **Spring Data:** o trabalho repetitivo some. Página, versão e auditoria são anotações.
🔸 **MongoDB.Driver:** a consulta é C#. O erro aparece no build, não em produção.

📊 k6, 50 usuários simultâneos, 2 CPUs e 1 GB por app, com página, busca, agregação e estoque disputado. Frio (primeiros 30 s): .NET 7,5 mil req/s, Spring 2 mil; p95 de 13 ms contra 92 ms. Aquecido: .NET 9,4 mil, Spring 7,6 mil. Compare frio com frio e quente com quente. O .NET frio fica na faixa do Spring quente.
📊 Estoque final depois de milhares de +1 e -1 nos mesmos 5 produtos: voltou a 100 em todas as 20 cargas, nas duas stacks, sem erro HTTP.

Código nos comentários 👇
Próximo post: concorrência, virtual threads x async/await. Na sua API, o que acontece quando duas pessoas salvam o mesmo cadastro?

#java #springboot #dotnet #aspnetcore #mongodb #api

---

**Primeiro comentário (links):**

📦 Java: https://github.com/LeaoSomogyi/lkd-acesso-dados-7-java
📦 .NET: https://github.com/LeaoSomogyi/lkd-acesso-dados-7-net
🧪 Os dois têm Swagger em /swagger. Mande dois PUTs com a mesma `version` e veja o segundo virar 409.
📚 Série completa e docker-compose lado a lado: https://github.com/LeaoSomogyi/lkd-java-vs-net-posts
