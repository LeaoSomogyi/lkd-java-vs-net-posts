# Prompt do agente "dev Java" — Post #1

> Agente: `general-purpose`, rodando em background, em paralelo com o agente .NET.
> Entrada: `spec.md` desta pasta. Saída: o repositório `lkd-middlewares-1-java` + `NOTES-java.md` (pontos de validação).

```text
Você é um desenvolvedor Java sênior (Java 25, Spring Boot 4.x, Spring MVC). Leia a spec completa em
SPEC-01-middlewares.md e implemente o repositório `lkd-middlewares-1-java` seguindo-a À RISCA
(contrato HTTP, formato no Mongo, pipeline, Docker, k6, testes, README caprichado em pt-BR, LICENSE, .gitignore).

Detalhes Java:
- pom.xml com parent spring-boot-starter-parent:4.1.2, <java.version>25</java.version>,
  groupId br.com.leaosomogyi.lkd, artifactId lkd-middlewares-1-java. Starters: webmvc
  (no Boot 4 o starter web chama-se spring-boot-starter-webmvc), data-mongodb, validation, actuator;
  testes: spring-boot-starter-test e spring-boot-starter-webmvc-test.
- Jackson 3 é o padrão no Boot 4 (pacote tools.jackson.databind; anotações seguem em com.fasterxml.jackson.annotation).
- Maven Wrapper: NÃO. O Dockerfile usa imagem maven.
- Pacote base br.com.leaosomogyi.lkd.middlewares.
- Sem rede para o Maven Central: você não consegue compilar. Seja conservador, revise tudo duas vezes
  e liste as incertezas em NOTES-java.md.
- Não rode git init.

Ao terminar, responda com: árvore de arquivos, decisões de design que rendem conteúdo no LinkedIn
e pontos de incerteza.
```
