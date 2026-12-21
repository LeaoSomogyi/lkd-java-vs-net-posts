// k6 - quanto custa errar? Validação, 404 e 409 comparados com o caminho feliz
// -----------------------------------------------------------------------------
// Script IDÊNTICO nos repos lkd-validacao-erros-6-java e lkd-validacao-erros-6-net.
// Só muda o ambiente (variáveis):
//   BASE_URL    URL do app            (default http://localhost:8080)
//   API_KEY     chave para o setup    (default lkd-demo-key)
//   STACK       nome da stack         (default: o "stack" devolvido por /health)
//   RESULTS_DIR pasta do summary JSON (default perf/results)
// O arquivo final leva o motor de validação (GET /api/validation):
//   summary-spring-boot-4-bean-validation.json, summary-aspnetcore-10-data-annotations.json,
//   summary-aspnetcore-10-fluent-validation.json
//
// Um cenário (30s, 50 VUs). Cada iteração faz as 5 chamadas, sempre na mesma ordem:
//   get-ok     GET de um produto que existe (200)            -> linha de base
//   invalid    POST com 4 campos inválidos (400)             -> validação + ProblemDetails com errors
//   not-found  GET de um id que não existe (404)             -> exceção de domínio até o tratamento central
//   duplicate  POST com SKU que já existe (409)              -> ida ao Mongo + índice único + tradução da exceção
//   malformed  POST com JSON quebrado (400 Invalid JSON)     -> erro do framework antes do controller
// As respostas 4xx acima são ESPERADAS e não contam como falha (setResponseCallback).
// NÃO é benchmark definitivo.
// -----------------------------------------------------------------------------
import http from 'k6/http';
import { check, sleep } from 'k6';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const API_KEY = __ENV.API_KEY || 'lkd-demo-key';
const RESULTS_DIR = (__ENV.RESULTS_DIR || 'perf/results').replace(/\/$/, '');
const PRODUCTS = 50;
const MISSING_ID = '000000000000000000000000';
const WRITE = { 'Content-Type': 'application/json', 'X-Api-Key': API_KEY };
const INVALID = JSON.stringify({ name: '', sku: 'kb 1', price: 0.001, stock: -1 });
const MALFORMED = '{"name":"Teclado","sku":';

http.setResponseCallback(http.expectedStatuses(200, 201, 400, 404, 409));

export const options = {
  setupTimeout: '120s',
  scenarios: {
    app: {
      executor: 'constant-vus',
      exec: 'app',
      vus: 50,
      duration: '30s',
      gracefulStop: '5s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_reqs{scenario:app}': ['count>0'],
    'http_req_duration{scenario:app}': ['p(95)<500'],
    'http_req_duration{endpoint:get-ok}': ['p(95)<500'],
    'http_req_duration{endpoint:invalid}': ['p(95)<500'],
    'http_req_duration{endpoint:not-found}': ['p(95)<500'],
    'http_req_duration{endpoint:duplicate}': ['p(95)<500'],
    'http_req_duration{endpoint:malformed}': ['p(95)<500'],
  },
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)'],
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
  const validation = http.get(`${BASE_URL}/api/validation`, { tags: { endpoint: 'setup' } });
  if (validation.status !== 200) {
    throw new Error(`Falha ao ler o motor de validação (${validation.status})`);
  }

  const ids = [];
  const skus = [];
  const runId = Date.now();
  for (let i = 0; i < PRODUCTS; i++) {
    const sku = `K6-${runId}-${i}`;
    const payload = JSON.stringify({
      name: `Produto k6 ${i}`,
      sku,
      price: Number((10 + i * 1.5).toFixed(2)),
      stock: 100 + i,
    });
    const res = http.post(`${BASE_URL}/api/products`, payload, { headers: WRITE, tags: { endpoint: 'setup' } });
    if (res.status !== 201) {
      throw new Error(`Falha ao criar produto (${res.status}): ${res.body}`);
    }
    ids.push(res.json('id'));
    skus.push(sku);
  }
  return { ids, skus, stack, engine: validation.json('engine') || 'unknown' };
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function app(data) {
  const ok = http.get(`${BASE_URL}/api/products/${pick(data.ids)}`, {
    tags: { endpoint: 'get-ok', name: 'GET /api/products/{id}' },
  });
  check(ok, { 'get 200': (r) => r.status === 200 });

  const invalid = http.post(`${BASE_URL}/api/products`, INVALID, {
    headers: WRITE,
    tags: { endpoint: 'invalid', name: 'POST /api/products (400 validação)' },
  });
  check(invalid, {
    'invalid 400 com 4 campos': (r) => r.status === 400 && Object.keys(r.json('errors') || {}).length === 4,
  });

  const missing = http.get(`${BASE_URL}/api/products/${MISSING_ID}`, {
    tags: { endpoint: 'not-found', name: 'GET /api/products/{id} (404)' },
  });
  check(missing, { 'not found 404': (r) => r.status === 404 });

  const duplicate = http.post(
    `${BASE_URL}/api/products`,
    JSON.stringify({ name: 'Duplicado', sku: pick(data.skus), price: 10.5, stock: 1 }),
    { headers: WRITE, tags: { endpoint: 'duplicate', name: 'POST /api/products (409)' } },
  );
  check(duplicate, { 'duplicate 409': (r) => r.status === 409 });

  const malformed = http.post(`${BASE_URL}/api/products`, MALFORMED, {
    headers: WRITE,
    tags: { endpoint: 'malformed', name: 'POST /api/products (400 JSON)' },
  });
  check(malformed, { 'malformed 400': (r) => r.status === 400 && r.json('title') === 'Invalid JSON' });
}

export function handleSummary(data) {
  const setup = data.setup_data || {};
  const stack = __ENV.STACK || setup.stack || 'unknown';
  const engine = setup.engine || 'unknown';
  return {
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
    [`${RESULTS_DIR}/summary-${stack}-${engine}.json`]: JSON.stringify(data, null, 2),
  };
}
