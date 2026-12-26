# Post #7 — Acesso a dados no MongoDB (Spring Data MongoDB x MongoDB.Driver)

| | |
|---|---|
| **Java** | [lkd-acesso-dados-7-java](https://github.com/LeaoSomogyi/lkd-acesso-dados-7-java) — Spring Boot 4.2.1 / Java 25 / Spring Data MongoDB 5.2 |
| **.NET** | [lkd-acesso-dados-7-net](https://github.com/LeaoSomogyi/lkd-acesso-dados-7-net) — ASP.NET Core 10 / MongoDB.Driver 3.14 |
| **Swagger** | Java: http://localhost:8081/swagger · .NET: http://localhost:8082/swagger (Authorize → `lkd-demo-key`) |
| **Post** | [linkedin.md](linkedin.md) · carrossel: `carrossel.pdf` (_a produzir_) |
| **Status** | ✅ CI verde (174 testes Java / 228 testes .NET, Docker, Swagger e smoke test) · ✅ validação local e k6 (25/12/2026, na bateria) |

## O problema

Listar com página e total, buscar com filtros opcionais, calcular uma média, impedir que duas pessoas sobrescrevam o mesmo cadastro.
Toda API de verdade precisa disso, e nada disso é regra de negócio.

Os dois repos são a **mesma API**, gravam o **mesmo documento** e passam no **mesmo smoke test**. O que muda é quem escreve o
acesso a dados:

- **Spring Data**: você declara uma interface, e ele escreve o repositório.
- **MongoDB.Driver**: você escreve o repositório, e o compilador confere cada consulta.

## O nome do método é a consulta

No Java, isto é o código inteiro da consulta "20 produtos com menor estoque":

```java
List<Product> findTop20ByStockLessThanOrderByStockAscIdAsc(int threshold);
```

Não existe implementação. O Spring Data lê o nome, monta a consulta e confere as propriedades: um `findByStokc` derruba o app no
startup, e não uma requisição em produção.

No .NET, é um método de verdade:

```csharp
await _collection
    .Find(p => p.Stock < threshold)
    .Sort(Builders<Product>.Sort.Ascending(p => p.Stock).Ascending(p => p.Id))
    .Limit(LowStockLimit)
    .ToListAsync(cancellationToken);
```

Os dois mandam o mesmo comando ao Mongo: `find({ stock: { $lt: 5 } }).sort({ stock: 1, _id: 1 }).limit(20)`.

## O que um lado tem pronto e o outro precisa codar à mão

| Recurso | Tem pronto | Do outro lado, à mão |
|---|---|---|
| **Paginação** com `page`, `size`, `sort` e total | **Spring**: um parâmetro `Pageable` no controller | **.NET**: parser, envelope e a regra de quando contar |
| **Concorrência otimista** | **Spring**: `@Version` em um campo | **.NET**: filtro por versão, `$inc` e a decisão entre 404 e 409 |
| **Consulta pelo nome do método** | **Spring** | **.NET**: um método por consulta |
| **Auditoria** (`createdAt`, `updatedAt`) | **Spring**: `@CreatedDate` e `@LastModifiedDate` | **.NET**: atribuir em cada gravação, com o `TimeProvider` |
| **Agregação tipada** | **.NET**: LINQ | **Spring**: o pipeline é texto, e um teste confere os nomes dos campos |
| **Valor da consulta conferido pelo compilador** | **.NET**: `Filter.Gte(p => p.Price, "dez")` não compila | **Spring**: `gte(Object)` aceita qualquer coisa |

Para o .NET responder igual ao Spring, o `PageRequestParser` foi escrito a partir do código-fonte do Spring Data: `size=500` vira 100,
`size=abc` vira 20, `page=-1` vira 0, e nada disso é erro. São as mesmas URLs no smoke test dos dois repos.

## A agregação: texto x LINQ

```java
@Aggregation(pipeline = {
    "{ $group: { _id: null, avgPrice: { $avg: '$price' }, ... } }",
    "{ $project: { avgPrice: { $round: ['$avgPrice', 2] }, ... } }"
})
Optional<ProductStats> stats();
```

```csharp
products.GroupBy(_ => 1).Select(g => new ProductStats
{
    AvgPrice = Math.Round(g.Average(p => p.Price), 2),
    // ...
});
```

O driver do .NET traduz o `Math.Round` para `$round`, e a conta inteira roda **no banco**. Se alguém renomear `Price`, o .NET não
compila. No Java, a média passaria a vir nula, sem erro. Por isso o repo Java tem um teste que lê o pipeline e confere se cada `$campo`
existe na entidade.

**Uma correção que vale para muita gente:** a ideia de que "no Spring Data, o nome do campo é sempre texto" envelheceu. Desde o Spring
Data 4.1 (MongoDB 5.1), `Criteria.where(Product::getPrice)` e `new Update().inc(Product::getStock, n)` são conferidos pelo compilador.
O valor e a agregação é que continuam sem essa checagem.

## Duas pessoas, o mesmo cadastro

```mermaid
sequenceDiagram
    participant A as Ana
    participant API as API
    participant B as Bruno

    A->>API: GET produto
    API-->>A: version 0
    B->>API: GET produto
    API-->>B: version 0
    A->>API: PUT com version 0
    API-->>A: 200, agora na version 1
    B->>API: PUT com version 0
    API-->>B: 409 Version conflict
    Note over B: relê e decide o que fazer
```

- **Spring**: `@Version` na entidade. O `save()` filtra pela versão, incrementa e lança `OptimisticLockingFailureException`.
- **.NET**: `FindOneAndUpdateAsync` com `{ _id, version }` no filtro e `$inc` na versão. Se nada casou, uma leitura decide entre 404 e 409.

## Estoque: não leia, some e grave

Duas requisições leem 10. Uma grava 7, a outra grava 12, e o certo era 9. A saída é igual nas duas stacks: mandar a **condição** e a
**soma** no mesmo comando.

```javascript
filtro: { _id, stock: { $gte: 3, $lte: 100003 } }        // saída de 3
update: { $inc: { stock: -3, version: 1 }, $set: { updatedAt } }
```

Aqui o cliente não manda a versão: dois movimentos se somam, e os dois valem. Editar um cadastro depende do que a pessoa viu na tela;
somar ao estoque, não.

O detalhe do Spring Data: o código Java **não escreve** o `$inc` da versão. Como a entidade tem `@Version`, ele é acrescentado
sozinho. Já o `updatedAt` precisa ser escrito, porque a auditoria só age sobre entidades salvas.

## Pegadinhas

1. **No Spring, `save()` com `version` nula é um INSERT.** Em um documento antigo, sem o campo, dá chave duplicada em `_id`.
2. **`findAll(Pageable)` sempre executa o `count`.** Quem pula, quando a página veio incompleta, é o `PageableExecutionUtils`.
3. **O `Pageable` aceita qualquer campo no `sort`.** Um nome errado ordena por nada, sem erro. Os dois repos têm uma lista branca.
4. **Paginação sem desempate repete itens.** Com preços iguais, a ordem pode mudar entre duas páginas. Os dois acrescentam `_id` no fim.
5. **No .NET, a chave duplicada muda de exceção.** `MongoWriteException` no insert, `MongoCommandException` no `FindOneAndUpdate`.
   Capturar só a primeira transforma o 409 do PUT em 500.
6. **No .NET, o `FindOneAndUpdate` devolve o documento ANTIGO** por padrão. É preciso pedir `ReturnDocument.After`.
7. **`?minPrice=19,90` vira 1990 no ASP.NET Core.** O binder de `decimal` aceita vírgula como separador de milhar. O repo troca essa regra, e vira 400.
8. **`{ version: 0 }` não casa com campo ausente.** O filtro da versão 0 precisa aceitar também quem não tem o campo.

## Pontos fortes de cada lado

**Spring Data MongoDB**
- O trabalho repetitivo some: paginação, versão, auditoria e consultas simples são declarações.
- O erro no nome de um método aparece no startup.
- As exceções já vêm traduzidas: `DuplicateKeyException` é a mesma para qualquer banco.

**MongoDB.Driver**
- Campo, valor, update e agregação são C#. Renomear uma propriedade quebra a compilação, não a consulta.
- O que está escrito é o que chega ao banco, e os testes conferem o BSON de cada consulta sem subir um Mongo.
- O LINQ é da linguagem: não precisa de plugin nem de geração de código.

## Performance

Cada iteração do k6 faz uma página ordenada, uma busca com filtros, um GET por id, a agregação na coleção inteira e dois movimentos de
estoque (+1 e -1) em 5 produtos disputados. São 50 VUs por 30 s, com 2 CPUs e 1 GB por app. No fim, o estoque dos 5 produtos tem de voltar ao
valor inicial: se não voltar, o teste reprova.

Medianas das rodadas 2 a 5 (a 1 é warmup), 5 rodadas por stack alternando a ordem, `down -v` entre rodadas, 25/12/2026, Apple M5
**na bateria**, Docker 29.9.3, k6 v2.4.0, 2 CPUs e 1 GB por app, Java 25.0.5 (G1) e .NET 10.0.16. **Cada rodada começa com o container frio.**

| Stack | req/s (mín–máx) | p50 | p95 | p99 (mín–máx) |
|---|---|---|---|---|
| Spring Boot 4 (Spring Data MongoDB) | 1.957 (1.647–2.076) | 6,2 ms | 92,2 ms | 190,2 ms (181,5–210,7) |
| ASP.NET Core 10 (MongoDB.Driver) | 7.544 (7.237–7.911) | 4,7 ms | 13,1 ms | 47,6 ms (42,5–58,4) |

p95 por operação (frio):

| Operação | Spring Boot 4 | ASP.NET Core 10 |
|---|---|---|
| Página (`skip`, `limit`, `sort` e `count`) | 87,7 ms | 14,0 ms |
| Busca com filtros e regex | 89,2 ms | 15,2 ms |
| GET por id | 79,4 ms | 11,8 ms |
| Agregação na coleção inteira | 187,9 ms | 15,1 ms |
| Movimento de estoque atômico | 81,1 ms | 12,2 ms |

### Frio x quente

Mais uma carga de 30 s no mesmo container, logo depois da fria (medianas das rodadas 2 a 5):

| Stack | req/s quente (mín–máx) | p50 | p95 | p99 (mín–máx) |
|---|---|---|---|---|
| Spring Boot 4 | 7.554 (7.262–7.770) | 4,1 ms | 23,7 ms | 59,0 ms (57,4–64,2) |
| ASP.NET Core 10 | 9.351 (9.001–9.769) | 4,7 ms | 9,0 ms | 21,2 ms (19,5–24,7) |

p95 quente por operação (Spring Boot 4 x ASP.NET Core 10): página 24,9 x 9,4 ms · busca 27,6 x 10,4 ms · GET por id 15,9 x 7,6 ms ·
agregação 37,2 x 9,2 ms · movimento 10,5 x 7,7 ms.

Estoque final dos 5 produtos disputados: **voltou ao valor inicial (100) em todas as 20 cargas** (`stock_drift` 0), sem erro HTTP.

**Compare fria com fria e quente com quente.** A distância é grande na fria (o Java paga o aquecimento da JVM dentro da janela de 30 s)
e cai bastante na quente. O .NET frio (7.544 req/s) fica na faixa do Java quente (7.554 req/s).

> **Ressalva:** boa parte do tempo aqui é do próprio Mongo, igual para os dois. O `$group` varre a coleção inteira, então o volume
> precisa ser apagado (`down -v`) entre as rodadas.

## Como reproduzir

```bash
# na raiz deste repositório. O "down -v" evita SKUs repetidos dos posts antigos, que impedem o índice único.
docker compose down -v
export POST=acesso-dados-7 POST_DIR=07-acesso-dados
docker compose up --build -d

# as mesmas URLs, a mesma página
for p in 8081 8082; do curl -s "http://localhost:$p/api/products?size=500&page=-1&sort=price,desc" | jq .page; done

# crie no Java e altere no .NET: a versão vale para os dois
ID=$(curl -s -X POST http://localhost:8081/api/products -H 'Content-Type: application/json' -H 'X-Api-Key: lkd-demo-key' \
  -d '{"name":"Teclado","sku":"KB-001","price":199.90,"stock":10}' | jq -r .id)
for p in 8082 8081; do
  curl -s -X PUT http://localhost:$p/api/products/$ID -H 'Content-Type: application/json' -H 'X-Api-Key: lkd-demo-key' \
    -d '{"name":"Teclado 2","sku":"KB-001","price":149.90,"stock":5,"version":0}' | jq -c '{status, title, version}'
done   # o .NET grava (version 1), e o Java responde 409

# carga, um lado de cada vez
docker compose --profile perf run --rm k6-java
docker compose --profile perf run --rm k6-net
```

## Fontes

- [Spring Data 2026.1](https://spring.io/blog/2026/11/19/spring-data-2026-1-0-generally-available/) e [Spring Boot 4.2](https://spring.io/blog/2026/11/19/spring-boot-4-2-0-available-now/)
- [Release notes do driver C#](https://www.mongodb.com/docs/drivers/csharp/current/reference/release-notes/)
- Código-fonte nas tags usadas: [Spring Data MongoDB 5.2.1](https://github.com/spring-projects/spring-data-mongodb/tree/5.2.1), [Spring Data Commons 4.2.1](https://github.com/spring-projects/spring-data-commons/tree/4.2.1), [MongoDB.Driver 3.14.2](https://github.com/mongodb/mongo-csharp-driver/tree/v3.14.2)
