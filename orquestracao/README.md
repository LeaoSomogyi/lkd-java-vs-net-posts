# Orquestração: como cada post é produzido

Cada post da série nasce do mesmo fluxo, com um **orquestrador** (Claude) e **dois agentes desenvolvedores**
trabalhando em paralelo. Esta pasta guarda os insumos de cada post para você ler, reaproveitar e melhorar.

```mermaid
flowchart LR
    T[Segunda: tema da semana] --> S[spec.md<br/>contrato único]
    S --> J[Agente dev Java<br/>Spring Boot 4 / Java 25]
    S --> N[Agente dev .NET<br/>ASP.NET Core 10]
    J --> P{Orquestrador:<br/>revisão de paridade}
    N --> P
    P --> G[Push no GitHub<br/>lkd-tema-N-java / -net]
    G --> V[Leão valida local<br/>docker compose up + k6]
    V --> C[Carrossel + texto<br/>do LinkedIn]
    C --> L[Publicação]
```

## O papel de cada peça

| Peça | O que é | Por que existe |
|---|---|---|
| `spec.md` | Contrato único: domínio, formato no Mongo, endpoints, o que cada stack deve demonstrar, Docker, k6 e estrutura do README | Sem um contrato comum, cada agente "inventa" um pouco e a comparação deixa de ser justa |
| `prompt-dev-java.md` / `prompt-dev-net.md` | Instruções específicas de cada stack (versões, convenções, pacotes) | A spec diz **o quê**; o prompt diz **como** naquela stack |
| Mensagem de paridade | Ajustes que o orquestrador manda para um agente depois de ler o resultado do outro | Pegar diferenças de detalhe (textos de erro, formato de header) antes do push |
| `NOTES-*.md` | Lista de incertezas que cada agente deixa para a validação local | Os agentes não conseguem compilar no ambiente deles, então o primeiro build é o seu |

## Regras da série

- Nomes de repositório: `lkd-[tema]-[número]-java` e `lkd-[tema]-[número]-net`.
- Java 25 + Spring Boot 4 (Spring MVC) e .NET 10 + ASP.NET Core MVC com Controllers (sem Minimal API).
- Arquitetura MVC + Repository, MongoDB compartilhado (banco `lkd`), tudo em Docker.
- Mesmo script k6 nos dois lados, mesmos limites de CPU e memória.
- O objetivo nunca é declarar um vencedor, e sim mostrar o ponto forte de cada stack.
