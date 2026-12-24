// k6 - acesso a dados: paginação, busca dinâmica, agregação e atualização atômica sob concorrência
// -----------------------------------------------------------------------------
// Script IDÊNTICO nos repos lkd-acesso-dados-7-java e lkd-acesso-dados-7-net.
// Só muda o ambiente (variáveis):
//   BASE_URL    URL do app            (default http://localhost:8080)
//   API_KEY     chave para o setup    (default lkd-demo-key)
//   STACK       nome da stack         (default: o "stack" devolvido por /health)
//   RESULTS_DIR pasta do summary JSON (default perf/results)
//
// Um cenário (30s, 50 VUs). Cada iteração faz, sempre na mesma ordem:
//   page     GET /api/products?page=N&size=20&sort=price,desc  -> skip/limit/sort + count
//   search   GET /api/products/search?q=...&minPrice&inStock    -> filtro dinâmico + regex + count
//   get      GET /api/products/{id}                             -> linha de base (busca por _id)
//   stats    GET /api/products/stats                            -> agregação na coleção inteira
//   move     POST .../stock-movements +1 e depois -1            -> findAndModify com $inc em 5 produtos "quentes"
// No teardown, o estoque dos 5 produtos quentes TEM de voltar ao valor inicial (100): cada +1 tem o seu -1.
// Se não voltar, a atualização não foi atômica (métrica stock_drift > 0 reprova o teste).
// NÃO é benchmark definitivo.
// -----------------------------------------------------------------------------
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const API_KEY = __ENV.API_KEY || 'lkd-demo-key';
const RESULTS_DIR = (__ENV.RESULTS_DIR || 'perf/results').replace(/\/$/, '');
const PRODUCTS = 60;
const HOT = 5;
const INITIAL_STOCK = 100;
const WRITE = { 'Content-Type': 'application/json', 'X-Api-Key': API_KEY };
const stockDrift = new Counter('stock_drift');

export const options = {
  setupTimeout: '120s',
  scenarios: {
    app: {
      executor: 'constant-vus',
      exec: 'app',
      vus: 50,
      duration: '30s',
      gracefulStop: '10s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    stock_drift: ['count==0'],
    'http_reqs{scenario:app}': ['count>0'],
    'http_req_duration{scenario:app}': ['p(95)<500'],
    'http_req_duration{endpoint:page}': ['p(95)<500'],
    'http_req_duration{endpoint:search}': ['p(95)<500'],
    'http_req_duration{endpoint:get}': ['p(95)<500'],
    'http_req_duration{endpoint:stats}': ['p(95)<500'],
    'http_req_duration{endpoint:move}': ['p(95)<500'],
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
  const runId = Date.now();
  const marker = `k6r${runId}`;
  const ids = [];
  for (let i = 0; i < PRODUCTS; i++) {
    const payload = JSON.stringify({
      name: `Produto ${marker} ${i}`,
      sku: `K6-${runId}-${i}`,
      price: Number((10 + i * 1.5).toFixed(2)),
      stock: i < HOT ? INITIAL_STOCK : (i % 4 === 0 ? 0 : 10 + i),
    });
    const res = http.post(`${BASE_URL}/api/products`, payload, { headers: WRITE, tags: { endpoint: 'setup' } });
    if (res.status !== 201) {
      throw new Error(`Falha ao criar produto (${res.status}): ${res.body}`);
    }
    ids.push(res.json('id'));
  }
  return { ids, hot: ids.slice(0, HOT), marker, stack };
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

function move(id, delta) {
  return http.post(`${BASE_URL}/api/products/${id}/stock-movements`, JSON.stringify({ delta }), {
    headers: WRITE,
    tags: { endpoint: 'move', name: 'POST /api/products/{id}/stock-movements' },
  });
}

export function app(data) {
  const page = http.get(`${BASE_URL}/api/products?page=${Math.floor(Math.random() * 3)}&size=20&sort=price,desc`, {
    tags: { endpoint: 'page', name: 'GET /api/products?page&size&sort' },
  });
  check(page, { 'page 200 com envelope': (r) => r.status === 200 && r.json('page.size') === 20 });

  const search = http.get(`${BASE_URL}/api/products/search?q=${data.marker}&minPrice=20&inStock=true&size=10&sort=stock,desc`, {
    tags: { endpoint: 'search', name: 'GET /api/products/search' },
  });
  check(search, { 'search 200 com resultados': (r) => r.status === 200 && r.json('page.totalElements') > 0 });

  const one = http.get(`${BASE_URL}/api/products/${pick(data.ids)}`, {
    tags: { endpoint: 'get', name: 'GET /api/products/{id}' },
  });
  check(one, { 'get 200': (r) => r.status === 200 });

  const stats = http.get(`${BASE_URL}/api/products/stats`, {
    tags: { endpoint: 'stats', name: 'GET /api/products/stats' },
  });
  check(stats, { 'stats 200': (r) => r.status === 200 && r.json('count') >= 60 });

  const hot = pick(data.hot);
  const up = move(hot, 1);
  const down = move(hot, -1);
  check(up, { 'move +1 200': (r) => r.status === 200 });
  check(down, { 'move -1 200': (r) => r.status === 200 });
}

export function teardown(data) {
  for (const id of data.hot) {
    const res = http.get(`${BASE_URL}/api/products/${id}`, { tags: { endpoint: 'teardown' } });
    const stock = res.status === 200 ? res.json('stock') : -1;
    if (stock !== INITIAL_STOCK) {
      console.error(`Produto ${id}: estoque ${stock}, esperado ${INITIAL_STOCK}`);
      stockDrift.add(1);
    }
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
