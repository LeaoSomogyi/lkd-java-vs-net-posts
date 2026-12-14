# Texto do post — LinkedIn #4

> Anexar: `carrossel.pdf`, exportado do canvas de design. Publicação: terça, 15/12/2026.
> **Excepcionalmente, um slide a mais neste post:** "E o AutoMapper?" (o showcase nos três + RAM AutoMapper x Mapperly).
> Números do k6 de 14/12/2026 (mediana das rodadas 2 a 5 + medição quente); tabelas completas em `README.md`.

---

Até o post anterior, eu mapeava entidade → DTO à mão nos dois lados. Funciona, até alguém adicionar um campo e esquecer de mapear. Aí não dá erro: dá `null` em produção.

Esse é o **post #4 da série ASP.NET Core 10 vs Spring Boot 4: mapeamento de objetos**.

As duas stacks têm a mesma resposta moderna: **gerar o mapper na compilação**.
🔸 **MapStruct (Java):** annotation processor. Você escreve a interface, ele escreve a implementação.
🔸 **Mapperly (.NET):** source generator. Você escreve o método `partial`, ele escreve o corpo.

Nos dois, esquecer um campo **quebra o build**. E o código gerado do PATCH saiu praticamente igual: um `if (campo != null)` por propriedade.

O que mais me surpreendeu:

1️⃣ **O que um lado tem pronto e o outro escreve à mão:**
• Escolher a forma da resposta em runtime: no Spring, é o `ConversionService` do framework. No .NET com Mapperly, escrevi um registry de ~40 linhas.
• Ler do banco só os campos do DTO: no .NET, o Mapperly gera um `IQueryable` que o driver do Mongo transforma em `$project`. No Spring, escrevi a lista de campos à mão.

2️⃣ **E o AutoMapper?** É o que a maioria dos times .NET usa, então ganhou um slide extra. No MapStruct e no Mapperly, o erro aparece no build; no AutoMapper, só se você chamar `AssertConfigurationIsValid()`.
E a pergunta de sempre, "AutoMapper consome muita RAM?", medida no mesmo app, trocando só o mapper:
📊 Por mapeamento do mesmo objeto complexo: Mapperly 312 B e 90 ns, AutoMapper 424 B e 332 ns.
📊 No app inteiro: +3 MiB ocioso, +13 MiB sob carga e ~2% menos req/s. Custa, mas pouco. A JVM, no mesmo cenário, foi de 258 para 425 MiB: entre stacks, a RAM é do runtime, não do mapper.

3️⃣ **O achado que eu não estava procurando:** o Java da série roda com **SerialGC** desde o post #1. Com 2 CPUs e 1 GB, a JVM não se considera "máquina servidor" e abre mão do G1. Rodei com G1: ~11% mais req/s, p99 quase igual (102 → 99 ms) e +89 MiB de RAM. Com o app recém-iniciado, não era o GC que explicava a distância.

E a performance? k6, 50 usuários simultâneos, 2 CPUs e 1 GB por app:
📊 App recém-iniciado: ASP.NET Core 13,7 mil req/s (Mapperly) e 13,4 mil (AutoMapper); Spring Boot 2,9 mil (3,3 mil com G1).
📊 Container aquecido: Spring 8,7 mil (14,6 mil com G1), ASP.NET 17,5 mil. O JIT do Java ainda estava aquecendo na primeira rodada.

Sobre a licença: desde a versão 15 o AutoMapper é comercial, com uma edição Community gratuita. Sem chave, funciona igual e só avisa no log. A 14, a última MIT, tem um CVE de DoS corrigido só nas versões novas.

Código nos comentários 👇
Próximo post: build e dependências (Maven x NuGet). AutoMapper ainda é o padrão no seu time?

#java #springboot #dotnet #aspnetcore #mapstruct #automapper

---

**Primeiro comentário (links):**

📦 Java: https://github.com/LeaoSomogyi/lkd-mapeamento-4-java
📦 .NET: https://github.com/LeaoSomogyi/lkd-mapeamento-4-net (Mapperly por padrão, `APP_MAPPER=automapper` para o AutoMapper)
🧪 Os dois têm Swagger em /swagger. Compare `GET /api/mapping/showcase` e `GET /api/diagnostics/memory` dos dois lados.
📚 Série completa e docker-compose lado a lado: https://github.com/LeaoSomogyi/lkd-java-vs-net-posts
