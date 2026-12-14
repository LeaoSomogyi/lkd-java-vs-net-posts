# Texto do post — LinkedIn #4

> Anexar: `carrossel.pdf`, exportado do canvas de design. Publicação: terça, 15/12/2026.
> **Excepcionalmente, um slide a mais neste post:** "E o AutoMapper?" (o showcase nos três + RAM AutoMapper x Mapperly).
> Números do k6 de 14/12/2026 (mediana das rodadas 2 a 5 + medição quente); tabelas completas em `README.md`.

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
📊 Bytes e tempo por mapeamento do mesmo objeto complexo: Mapperly 312 B e 90 ns, AutoMapper 424 B e 332 ns, MapStruct 552 B e 332 ns.
📊 RAM do processo, ociosa e depois da carga: Mapperly 86 → 173 MiB, AutoMapper 89 → 186 MiB. No mesmo app, o AutoMapper custou +3 MiB ociosos, +13 MiB sob carga e ~2% de req/s. Já a JVM, no mesmo cenário, foi de 258 para 425 MiB.

3️⃣ **O achado que eu não estava procurando:** medindo RAM, descobri que o Java da série roda com **SerialGC** desde o post #1. Com 2 CPUs e 1 GB de limite, a JVM não se considera "máquina servidor" e troca o G1 por um coletor de uma thread só. O .NET, no mesmo container, usa o Server GC. Então rodei o mesmo app com G1 (mesmo heap, só a flag `-XX:+UseG1GC`). Resultado: **a cauda quase não mudou** (p99 de 101,9 para 98,8 ms, p95 igual, ~82 ms), o G1 deu ~11% mais req/s e **custou RAM**: 514 MiB depois da carga, contra 425 MiB. O SerialGC explica pouco da distância para o .NET nessa carga.

E a performance? Mesmo teste de carga (k6, 50 usuários simultâneos, 2 CPUs e 1 GB por app): entidade → DTO, conversão escolhida em runtime, projeção de 50 itens no banco, um objeto complexo sem banco e um PATCH.

📊 Com cada app recém-iniciado (mediana de 4 rodadas): Spring Boot 2.949 req/s (p95 83 ms, p99 102 ms) · Spring Boot com G1 3.282 req/s (p95 82 ms, p99 99 ms) · ASP.NET Core com Mapperly 13.681 req/s (p95 7,6 ms, p99 38 ms) · ASP.NET Core com AutoMapper 13.408 req/s (p95 7,4 ms, p99 40 ms).
📊 Com o container aquecido (2ª execução, uma medição por configuração): Spring Boot 8.674 req/s · com G1 14.634 · Mapperly 17.532 · AutoMapper 14.960.

Leitura: entre stacks, a diferença de RAM é do runtime (JVM x CLR), não do mapper; o custo do AutoMapper de verdade é AutoMapper x Mapperly no mesmo app, e foi pequeno. E o Spring triplica o req/s do frio para o quente (com G1, mais de quatro vezes): o JIT ainda estava aquecendo nos 30 s da primeira rodada.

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
