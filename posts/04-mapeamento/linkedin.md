# Texto do post — LinkedIn #4

> Anexar: `carrossel.pdf`, exportado do canvas de design. Publicação: terça, 15/12/2026.
> **Excepcionalmente, um slide a mais neste post:** "E o AutoMapper?" (o showcase nos três + RAM AutoMapper x Mapperly).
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
• Escolher a forma da resposta em runtime (`?shape=card`, `?shape=label`): no Spring, é o `ConversionService` do próprio framework, e o Boot registra os mappers do MapStruct sozinho. No .NET com Mapperly, escrevi um registry de ~40 linhas.
• Ler do banco só os campos que o DTO usa: no .NET, o Mapperly gera um `IQueryable` e o driver do Mongo transforma em `$project`, com a mesma regra de renomeação do mapper. No Spring, escrevi a lista de campos à mão, com um teste para ela não desalinhar do DTO.

2️⃣ **E o AutoMapper?** É o que a maioria dos times .NET usa, então ele ficou no repo como alternativa e ganhou um slide extra. O mesmo objeto complexo mapeado nos três: no MapStruct e no Mapperly, o erro aparece no build; no AutoMapper, só se você chamar `AssertConfigurationIsValid()`. E a pergunta de sempre, "AutoMapper consome muita RAM?", medida no mesmo app, trocando só o mapper:
📊 Bytes e tempo por mapeamento (Mapperly x AutoMapper x MapStruct): [RESULTADO]
📊 RAM ociosa e depois da carga: [RESULTADO]

3️⃣ **O achado que eu não estava procurando:** medindo RAM, descobri que o Java da série roda com **SerialGC** desde o post #1. Com 2 CPUs e 1 GB de limite, a JVM não se considera "máquina servidor" e troca o G1 por um coletor de uma thread só. O .NET, no mesmo container, usa o Server GC. Pode explicar parte da cauda de latência do Java nos posts anteriores.

E a performance? Mesmo teste de carga (k6, 50 usuários simultâneos, 2 CPUs e 1 GB por app): entidade → DTO, conversão escolhida em runtime, projeção de 50 itens no banco, um objeto complexo sem banco e um PATCH.

📊 Com cada app recém-iniciado (mediana de 4 rodadas): [RESULTADO]
📊 Com o container aquecido: [RESULTADO]

[RESULTADO: 1 ou 2 frases de leitura. Lembrar: entre stacks, a RAM é do runtime (JVM x CLR), não do mapper; o custo do AutoMapper de verdade é AutoMapper x Mapperly no mesmo app.]

Sobre a licença: desde a versão 15 o AutoMapper é comercial, com uma edição Community gratuita (receita abaixo de US$ 5 milhões, uso educacional). Sem chave, ele funciona igual e só registra um aviso no log. E a 14, a última MIT, tem um CVE de DoS corrigido só nas versões novas.

Código nos comentários 👇
Próximo post: build e dependências (Maven x NuGet). E aí, AutoMapper ainda é o padrão no seu time?

#java #springboot #dotnet #aspnetcore #mapstruct #automapper

---

**Primeiro comentário (links):**

📦 Java: https://github.com/LeaoSomogyi/lkd-mapeamento-4-java
📦 .NET: https://github.com/LeaoSomogyi/lkd-mapeamento-4-net (Mapperly por padrão, `APP_MAPPER=automapper` para o AutoMapper)
🧪 Os dois têm Swagger em /swagger. Compare `GET /api/mapping/showcase` e `GET /api/diagnostics/memory` dos dois lados.
📚 Série completa e docker-compose lado a lado: https://github.com/LeaoSomogyi/lkd-java-vs-net-posts
