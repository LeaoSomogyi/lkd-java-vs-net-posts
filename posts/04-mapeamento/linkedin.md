# Texto do post — LinkedIn #4

> Anexar: `carrossel.pdf`, exportado do canvas de design. Publicação: terça, 15/12/2026.
> Rascunho: trocar cada [RESULTADO] pelos números do k6 (mediana das rodadas 2 a 5 + medição quente), em `README.md`.

---

Até o post anterior, eu mapeava entidade → DTO à mão nos dois lados. `new ProductResponse(p.getId(), p.getName(), ...)`. Funciona, até o dia em que alguém adiciona um campo e esquece de mapear. Aí não dá erro: dá `null` em produção.

Esse é o **post #4 da série ASP.NET Core 10 vs Spring Boot 4: mapeamento de objetos**.

As duas stacks têm a mesma resposta moderna: **gerar o mapper na compilação**.
🔸 **MapStruct (Java):** annotation processor. Você escreve a interface, ele escreve o `ProductMapperImpl.java`.
🔸 **Mapperly (.NET):** source generator. Você escreve o método `partial`, ele escreve o corpo.

Nos dois, esquecer um campo **quebra o build**. E o código gerado do PATCH saiu praticamente igual nos dois: um `if (campo != null)` por propriedade. Nada de reflection.

O que mais me surpreendeu:

1️⃣ **O que um lado tem pronto e o outro escreve à mão.** Nos dois sentidos:
• Escolher a forma da resposta em runtime (`?shape=card`, `?shape=label`): no Spring, é o `ConversionService` do próprio framework. O mapper do MapStruct estende `Converter` e o Boot registra sozinho. No .NET, não existe conversor genérico (o `IMapper.Map<T>()` era do AutoMapper): escrevi um registry de ~40 linhas.
• Ler do banco só os campos que o DTO usa: no .NET, o Mapperly gera um `IQueryable` e o driver do Mongo transforma em `$project`, com a mesma regra de renomeação do mapper. No Spring, o MapStruct não projeta: escrevi a lista de campos à mão, e um teste para ela não desalinhar do DTO.

2️⃣ **Estilo.** Para achatar `supplier.name` em `supplierName`, o MapStruct quer uma anotação. O Mapperly deduz pelo nome. Um é explícito, o outro é convenção, e os dois param o build se ficar campo sem origem.

3️⃣ **E o AutoMapper?** Ficou de fora do código, de propósito. Ele faz o mesmo trabalho em runtime, virou comercial na versão 15, e a 14 (a última MIT) tem um CVE de DoS corrigido só nas versões pagas. Não é crítica a quem mantém (cobrar é direito dele), é só o contexto de por que o Mapperly virou a escolha padrão em projeto novo.

E a performance? Mesmo teste de carga (k6, 50 usuários simultâneos, 2 CPUs e 1 GB por app): entidade → DTO, shape escolhido em runtime, projeção de 50 itens no banco, um grafo rico sem banco e um PATCH.

📊 Com cada app recém-iniciado (mediana de 4 rodadas): [RESULTADO]
📊 Com o container aquecido: [RESULTADO]

[RESULTADO: 1 ou 2 frases de leitura dos números. Lembrar que mapper gerado custa quase nada; o que pesa é HTTP, banco e JIT.]

Código nos comentários 👇
Próximo post: build e dependências (Maven x NuGet). Você ainda mapeia DTO à mão?

#java #springboot #dotnet #aspnetcore #backend #mapstruct

---

**Primeiro comentário (links):**

📦 Java: https://github.com/LeaoSomogyi/lkd-mapeamento-4-java
📦 .NET: https://github.com/LeaoSomogyi/lkd-mapeamento-4-net
🧪 Os dois têm Swagger em /swagger. Compare `GET /api/mapping/showcase` dos dois lados: é o mesmo JSON.
📚 Série completa e docker-compose lado a lado: https://github.com/LeaoSomogyi/lkd-java-vs-net-posts
