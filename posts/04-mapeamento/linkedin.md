# Texto do post — LinkedIn #4

> Anexar: `carrossel.pdf`, exportado do canvas de design. Publicação: terça, 15/12/2026.
> Rascunho: trocar cada [RESULTADO] pelos números do k6 (mediana das rodadas 2 a 5 + medição quente), em `README.md`.

---

"AutoMapper consome muita RAM?" Toda discussão sobre AutoMapper chega nessa pergunta. Resolvi medir.

Esse é o **post #4 da série ASP.NET Core 10 vs Spring Boot 4: mapeamento de objetos** (MapStruct x AutoMapper).

Os dois resolvem o mesmo problema (entidade → DTO sem escrever `new Dto(p.getId(), p.getName(), ...)` à mão) por caminhos opostos:
🔸 **MapStruct (Java):** gera o código do mapper na compilação. Esqueceu um campo? O build quebra.
🔸 **AutoMapper (.NET):** convenção + configuração, transformadas em expressões compiladas no runtime. Achata `supplier.name` em `supplierName` sem uma linha de configuração.

O que mais me surpreendeu:

1️⃣ **O que um lado tem pronto e o outro escreve à mão.** Nos dois sentidos:
• Campo novo no DTO sem origem: no MapStruct, erro de compilação. No AutoMapper, só aparece se você chamar `AssertConfigurationIsValid()`. Escrevi à mão, num teste e no startup. Sem isso, o campo fica vazio e ninguém percebe.
• Ler do banco só os campos que o DTO usa: no AutoMapper, `ProjectTo<T>()` transforma a regra do mapper em `$project` no MongoDB. No Spring, o MapStruct não projeta: escrevi a lista de campos à mão, com um teste para ela não desalinhar do DTO.

2️⃣ **A RAM.** Os dois repos ganharam um endpoint que mostra a memória do processo e quantos bytes cada mapeamento aloca, medidos do mesmo jeito. No .NET, o mesmo app roda também com um mapper gerado na compilação (Mapperly), para isolar o custo do AutoMapper dentro do mesmo runtime.
📊 RAM ociosa e depois da carga: [RESULTADO]
📊 Bytes por mapeamento (AutoMapper x MapStruct x Mapperly): [RESULTADO]

3️⃣ **O achado que eu não estava procurando:** medindo RAM, descobri que o Java da série roda com **SerialGC** desde o post #1. Com 2 CPUs e 1 GB de limite, a JVM não se considera "máquina servidor" e troca o G1 por um coletor de uma thread só. O .NET, no mesmo container, usa o Server GC. Pode explicar parte da cauda de latência do Java nos posts anteriores.

E a performance? Mesmo teste de carga (k6, 50 usuários simultâneos, 2 CPUs e 1 GB por app): entidade → DTO, conversão escolhida em runtime, projeção de 50 itens no banco, um grafo rico sem banco e um PATCH.

📊 Com cada app recém-iniciado (mediana de 4 rodadas): [RESULTADO]
📊 Com o container aquecido: [RESULTADO]

[RESULTADO: 1 ou 2 frases de leitura. Lembrar: entre stacks, a RAM é do runtime (JVM x CLR), não do mapper; o custo do AutoMapper de verdade é AutoMapper x Mapperly no mesmo app.]

Ah, e sobre a licença: desde a versão 15 o AutoMapper é comercial, com uma edição Community gratuita (receita abaixo de US$ 5 milhões, uso educacional). Sem chave, ele funciona igual e só registra um aviso no log. Uso a 16.3, porque a 14 (a última MIT) tem um CVE de DoS que só foi corrigido nas versões novas.

Código nos comentários 👇
Próximo post: build e dependências (Maven x NuGet). E aí, AutoMapper ainda é o padrão no seu time?

#java #springboot #dotnet #aspnetcore #automapper #mapstruct

---

**Primeiro comentário (links):**

📦 Java: https://github.com/LeaoSomogyi/lkd-mapeamento-4-java
📦 .NET: https://github.com/LeaoSomogyi/lkd-mapeamento-4-net
🧪 Os dois têm Swagger em /swagger. Compare `GET /api/diagnostics/memory` dos dois lados.
📚 Série completa e docker-compose lado a lado: https://github.com/LeaoSomogyi/lkd-java-vs-net-posts
