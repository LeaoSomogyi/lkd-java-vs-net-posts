// k6 - concorrência: muitas requisições esperando ao mesmo tempo
// -----------------------------------------------------------------------------
// Script IDÊNTICO nos repos lkd-concorrencia-8-java e lkd-concorrencia-8-net.
// Só muda o ambiente (variáveis):
//   BASE_URL    URL do app            (default http://localhost:8080)
//   API_KEY     chave para o setup    (default lkd-demo-key)
//   STACK       nome no arquivo       (default: o "stack" devolvido por /health)
//   RESULTS_DIR pasta do summary JSON (default perf/results)
//
// Dois cenários, um depois do outro:
//   wait    30s, 1000 VUs: GET /api/products/{id}/availability -> busca por _id + 200 ms de espera
//           Teto teórico: 1000 / 0,2 s = 5.000 req/s. Com 200 threads presas, o teto cai para 200 / 0,2 s = 1.000.
//   fanout  20s, 200 VUs: GET /api/products/{id}/quote         -> três esperas em paralelo (100, 150 e 200 ms)
//           Teto teórico: 200 / 0,2 s = 1.000 req/s.
// O mesmo script mede o modo errado de cada stack (threads de plataforma no Java, chamada bloqueante no .NET):
// mude o modo do app e o STACK. Nesse modo, latência alta e até erro são o RESULTADO, não um defeito do teste.
// NÃO é benchmark definitivo.
// -----------------------------------------------------------------------------
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const API_KEY = __ENV.API_KEY || 'lkd-demo-key';
const RESULTS_DIR = (__ENV.RESULTS_DIR || 'perf/results').replace(/\/$/, '');
const PRODUCTS = 50;
const WRITE = { 'Content-Type': 'application/json', 'X-Api-Key': API_KEY };
// Cotações em que algum fornecedor passou do prazo de 500 ms. Não reprova: mostra app sem fôlego.
const quotesIncomplete = new Counter('quotes_incomplete');

export const options = {
  setupTimeout: '120s',
  scenarios: {
    wait: { executor: 'constant-vus', exec: 'wait', vus: 1000, duration: '30s', gracefulStop: '10s' },
    fanout: { executor: 'constant-vus', exec: 'fanout', vus: 200, duration: '20s', startTime: '42s', gracefulStop: '10s' },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_reqs{scenario:wait}': ['count>0'],
    'http_reqs{scenario:fanout}': ['count>0'],
    'http_req_duration{scenario:wait}': ['p(95)<1000'],
    'http_req_duration{scenario:fanout}': ['p(95)<1000'],
  },
  summaryTrendStats: ['avg', 'min', 'p(50)', 'p(95)', 'p(99)', 'max'],
};

function waitUntilHealthy() {
  for (let i = 0; i < 60; i++) {
    const res = http.get(`${BASE_URL}/health`, { tags: { endpoint: 'setup' } });
    if (res.status === 200) {
      return res.json('stack') || 'unknown';
    }
    sleep(1);
  }
  throw new Error(`App não respondeu em ${BASE_URL}/health`);
}

export function setup() {
  const stack = waitUntilHealthy();
  const mode = http.get(`${BASE_URL}/api/concurrency/threads`, { tags: { endpoint: 'setup' } }).json('mode');
  console.log(`stack: ${stack}, modo: ${mode}`);
  const runId = Date.now();
  const ids = [];
  for (let i = 0; i < PRODUCTS; i++) {
    const payload = JSON.stringify({
      name: `Produto k6 ${i}`,
      sku: `K6-${runId}-${i}`,
      price: Number((10 + i * 1.5).toFixed(2)),
      stock: 10 + i,
    });
    const res = http.post(`${BASE_URL}/api/products`, payload, { headers: WRITE, tags: { endpoint: 'setup' } });
    if (res.status !== 201) {
      throw new Error(`Falha ao criar produto (${res.status}): ${res.body}`);
    }
    ids.push(res.json('id'));
  }
  return { ids, stack, mode };
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function wait(data) {
  const res = http.get(`${BASE_URL}/api/products/${pick(data.ids)}/availability`, {
    tags: { endpoint: 'availability', name: 'GET /api/products/{id}/availability' },
  });
  check(res, { 'availability 200': (r) => r.status === 200 });
}

export function fanout(data) {
  const res = http.get(`${BASE_URL}/api/products/${pick(data.ids)}/quote`, {
    tags: { endpoint: 'quote', name: 'GET /api/products/{id}/quote' },
  });
  check(res, { 'quote 200': (r) => r.status === 200 });
  if (res.status === 200 && res.json('complete') !== true) {
    quotesIncomplete.add(1);
  }
}

export function handleSummary(data) {
  const setup = data.setup_data || {};
  const stack = __ENV.STACK || setup.stack || 'unknown';
  return {
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
    [`${RESULTS_DIR}/summary-${stack}.json`]: JSON.stringify(data, null, 2),
  };
}
