# Texto do post — LinkedIn #5

> Anexar: `carrossel.pdf`, exportado do canvas de design. Publicação prevista: sexta, 18/12/2026.
> Números do k6 (mediana das rodadas 2 a 5) e do tempo de build (mediana de 3 rodadas) de 17/12/2026, em `README.md`.
> Contagem de pacotes e tamanho das imagens: CI de 17/12/2026.

---

Perguntei para a mesma API, nas duas stacks: "de que você é feita?"

Java: 82 pacotes. .NET: 10.

Antes de alguém comemorar: não é o .NET tendo menos código. É **onde o framework mora**. No Spring Boot, Tomcat, Spring e Jackson vão dentro do jar. No ASP.NET Core, o framework vem na imagem base e nem aparece na lista. Imagem Docker final: 149 MB contra 101 MB.

Esse é o **post #5 da série ASP.NET Core 10 vs Spring Boot 4: build e dependências** (Maven x NuGet).

O que mais me surpreendeu:

1️⃣ **O que um lado tem pronto e o outro escreve à mão.** Nos dois sentidos:
• SBOM (a lista de ingredientes do app): no Spring Boot, é declarar um plugin, e o Actuator serve o arquivo por HTTP. No .NET, escrevi a classe que monta o documento.
• Lock file: no NuGet, uma propriedade, com hash de cada pacote. O Maven não tem. Escrevi um teste que quebra o build quando uma versão muda sem ninguém pedir.
• Auditoria de vulnerabilidades: no .NET 10, roda em todo restore, até nas transitivas. No Maven, virou um script que consulta o OSV.dev.

2️⃣ **O mesmo conflito de versões, duas reações.** Pedi uma versão antiga de uma biblioteca que o driver do MongoDB exige mais nova. O Maven usou a antiga, sem nenhum aviso. O NuGet parou com erro. No Maven dá para ligar essa checagem (enforcer), e ela achou 3 rebaixamentos no meu próprio projeto.

3️⃣ **A pegadinha do lock.** `dotnet restore --locked-mode` sem o lock file **passa verde**: o NuGet cria o arquivo e segue. Se alguém apagar o lock num PR, a proteção some em silêncio. Hoje o meu CI confere se o arquivo existe.

E o ponto forte de cada um?
🔸 **Spring Boot:** a lista curada. 5 dependências diretas, quase nenhuma versão escrita, e um time inteiro testando o conjunto.
🔸 **.NET:** segurança no caminho padrão. Auditoria, downgrade como erro e build reprodutível sem configurar nada.

E os números?

📊 **Tempo de build:** com o cache vazio, Maven 17,9 s e .NET 4,3 s. Mudando um arquivo só, 2,2 s e 0,7 s. Um desconto no primeiro: a imagem do SDK do .NET já traz o framework, e a do Maven baixa até os próprios plugins.

📊 **Carga** (k6, 50 usuários simultâneos, 2 CPUs e 1 GB por app, container recém-iniciado): ASP.NET Core com 58,3 mil req/s, Spring com 24,2 mil. Na requisição típica, empate técnico: p50 de 0,54 ms no Java e 0,60 ms no .NET. A distância está na cauda: p99 de 65 ms contra 3 ms, mesmo com o G1 fixo no Java a partir deste post.

Código nos comentários 👇
Próximo post: validação e tratamento de erros. Seu projeto tem lock file commitado?

#java #springboot #dotnet #aspnetcore #maven #nuget

---

**Primeiro comentário (links):**

📦 Java: https://github.com/LeaoSomogyi/lkd-build-dependencias-5-java
📦 .NET: https://github.com/LeaoSomogyi/lkd-build-dependencias-5-net
🧪 Os dois têm Swagger em /swagger. Compare `GET /api/build/dependencies` dos dois lados.
📚 Série completa e docker-compose lado a lado: https://github.com/LeaoSomogyi/lkd-java-vs-net-posts
