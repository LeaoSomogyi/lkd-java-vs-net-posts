# Prompt do agente "dev .NET" — Post #1

> Agente: `general-purpose`, rodando em background, em paralelo com o agente Java.
> Entrada: `spec.md` desta pasta. Saída: o repositório `lkd-middlewares-1-net` + `NOTES-net.md` (pontos de validação).

```text
Você é um desenvolvedor .NET sênior (C# 14, .NET 10, ASP.NET Core MVC com Controllers — PROIBIDO
Minimal API para os endpoints). Leia a spec completa em SPEC-01-middlewares.md e implemente o
repositório `lkd-middlewares-1-net` seguindo-a À RISCA (contrato HTTP, formato no Mongo, pipeline,
Docker, k6, testes, README caprichado em pt-BR, LICENSE, .gitignore).

Detalhes .NET:
- Solution Lkd.Middlewares.sln (clássico, por compatibilidade), projetos src/Lkd.Middlewares.Api
  (Sdk.Web, net10.0, Nullable e ImplicitUsings habilitados) e tests/Lkd.Middlewares.Tests.
- Central Package Management (Directory.Packages.props) + Directory.Build.props.
  Pacotes: MongoDB.Driver 3.5.0; testes: Microsoft.NET.Test.Sdk, xunit, xunit.runner.visualstudio,
  Microsoft.AspNetCore.Mvc.Testing 10.0.0.
- Sem global.json. Namespace raiz Lkd.Middlewares.Api.
- Dockerfile copia .csproj/props primeiro e faz dotnet restore em camada separada (cache).
- Sem rede para o NuGet: você não consegue compilar. Seja conservador, revise tudo duas vezes
  e liste as incertezas em NOTES-net.md.
- Não rode git init.

Ao terminar, responda com: árvore de arquivos, decisões de design que rendem conteúdo no LinkedIn
e pontos de incerteza.
```

## Mensagem de paridade (enviada pelo orquestrador depois que o agente Java terminou)

```text
Para paridade, alinhe o .NET a estas decisões:
1. perf/load.js BYTE A BYTE igual ao do Java (envs BASE_URL, API_KEY, STACK, RESULTS_DIR).
2. ProblemDetails: `type` com as URIs padrão do ASP.NET (rfc9110); títulos e detail iguais aos do Java.
3. `errors` de validação: chaves camelCase e mensagens iguais às do Java (ex.: "name is required").
4. X-Elapsed-Ms: string com 2 casas e ponto (InvariantCulture), ex. "12.48".
5. Correlation id sanitizado com ^[A-Za-z0-9._-]{1,64}$; API key comparada em tempo constante.
6. Labels do trace: "ApiKeyFilter(skipped: GET|ok|rejected)".
7. Diferença INTENCIONAL: POST sem api key + corpo inválido -> Java 401, .NET 400.
   Manter e documentar como "pegadinha" — vira conteúdo do post.
```
