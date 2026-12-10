# Texto do post — LinkedIn #3

> Anexar: `carrossel.pdf`, exportado do canvas de design. Publicação: sexta, 11/12/2026.
> Números do k6 de 10/12/2026 (mediana das rodadas 2 a 5), em `README.md`.

---

Escrevi um teste para provar que o Jackson falha quando chega um campo desconhecido no JSON. O teste quebrou.

No **Jackson 3**, isso vem desligado por padrão. Aquela história de "o Jackson é estrito e o Spring Boot afrouxa" ficou no Jackson 2.

Esse é o **post #3 da série ASP.NET Core 10 vs Spring Boot 4: serialização JSON** (Jackson 3 x System.Text.Json).

Coloquei os dois para devolver **o mesmo JSON**, conferido por um smoke test idêntico nos dois repos. O caminho até ele é que muda:

🔸 **Jackson 3 + Spring Boot:** acento, enum como texto, datas ISO e escala do decimal já saem certos. O resto é YAML e anotação.
🔸 **System.Text.Json:** conservador por padrão (escapa o "â", enum vira número). Tudo fica explícito num único método em C#.

O que mais me surpreendeu:

1️⃣ **O que um lado tem pronto e o outro escreve à mão.** E vale nos dois sentidos:
• `@JsonView` (o mesmo DTO, recortes diferentes por endpoint) é uma anotação no Spring. No .NET, escrevi à mão: atributo, modifier do resolver e filtro, com as opções em cache.
• Mix-in (renomear um campo de uma classe que não é sua): `@JacksonMixin` no Spring, modifier no .NET.
• Já o streaming de um array JSON direto do cursor do banco, pronto no .NET (a action devolve `IAsyncEnumerable<T>`), eu escrevi à mão no Spring: `StreamingResponseBody` + `JsonGenerator`, fechando o cursor com cuidado.

2️⃣ **Campo duplicado no JSON.** `{"name":"A","name":"B"}`: qual vale? O .NET 10 ganhou `AllowDuplicateProperties = false` para recusar. No Jackson, é o `STRICT_DUPLICATE_DETECTION`. Nos dois, a API devolve 400.

3️⃣ **Erro com tipo x erro como texto.** No Spring, o erro de leitura chega como exceção tipada (`UnrecognizedPropertyException`). No ASP.NET, chega como mensagem no ModelState. E um polimórfico sem o campo `type` viraria 500 no .NET se ninguém tratasse.

E a performance? Mesmo teste de carga (k6, 50 usuários simultâneos, 2 CPUs e 1 GB por app): objeto simples, objeto rico, leitura polimórfica e um array de 50 itens em streaming.

📊 O ASP.NET sustentou 34,6 mil req/s, contra 3,5 mil do Spring. O p99 ficou em 8 ms contra 99 ms.
📊 O que mais pesou nos dois foi o array em streaming: p99 de 10,6 ms no .NET e 188 ms no Java.

Mas olha o detalhe: no Java, o showcase e o quote (só JSON, sem banco) têm p50 de 1,6 ms e a mesma cauda de ~70 ms dos endpoints que vão ao Mongo. É o mesmo padrão do post #2, quando medi o container batendo no limite de 2 CPUs. Esse teste mede a carga inteira (HTTP, banco, runtime), não o serializador isolado.

Código nos comentários 👇
Próximo post: mapeamento de objetos (MapStruct x AutoMapper x Mapperly). Você deixa sua API aceitar campo desconhecido?

#java #springboot #dotnet #aspnetcore #backend #json

---

**Primeiro comentário (links):**

📦 Java: https://github.com/LeaoSomogyi/lkd-serializacao-json-3-java
📦 .NET: https://github.com/LeaoSomogyi/lkd-serializacao-json-3-net
🧪 Os dois têm Swagger em /swagger. Compare `GET /api/json/showcase` dos dois lados: é o mesmo JSON.
📚 Série completa e docker-compose lado a lado: https://github.com/LeaoSomogyi/lkd-java-vs-net-posts
