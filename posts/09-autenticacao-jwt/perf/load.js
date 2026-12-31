// k6 - autenticação JWT: quanto custa validar um token RS256 em cada stack
// -----------------------------------------------------------------------------
// Script IDÊNTICO nos repos lkd-autenticacao-jwt-9-java e lkd-autenticacao-jwt-9-net.
// Só muda o ambiente (variáveis):
//   BASE_URL     URL do app            (default http://localhost:8080)
//   KEYCLOAK_URL URL do Keycloak       (default http://localhost:8180; no compose, http://keycloak:8080)
//   STACK        nome da stack         (default: o "stack" devolvido por /health)
//   RESULTS_DIR  pasta do summary JSON (default perf/results)
//
// Um cenário (30s, 50 VUs). Cada iteração faz, sempre na mesma ordem:
//   anon       GET /api/products/{id} sem token                  -> 200 (linha de base: rota pública, com Mongo)
//   me         GET /api/auth/me com o token do lkd-writer        -> 200 (assinatura RS256 + claims, sem Mongo)
//   forbidden  DELETE /api/products/{id} com o lkd-writer        -> 403 (autenticou e barrou no scope)
//   forged     GET /api/auth/me com o payload adulterado         -> 401 (a assinatura não confere)
// O Keycloak só participa do setup: o que se mede é a validação com o JWKS já em cache.
// NÃO é benchmark definitivo.
// -----------------------------------------------------------------------------
import http from 'k6/http';
import encoding from 'k6/encoding';
import { check, sleep } from 'k6';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const KEYCLOAK_URL = (__ENV.KEYCLOAK_URL || 'http://localhost:8180').replace(/\/$/, '');
const RESULTS_DIR = (__ENV.RESULTS_DIR || 'perf/results').replace(/\/$/, '');
const PRODUCTS = 20;
const MISSING_ID = '000000000000000000000000';

// 401 e 403 são o resultado certo de duas das quatro chamadas: não contam como falha.
http.setResponseCallback(http.expectedStatuses(200, 201, 204, 401, 403));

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
    'http_reqs{scenario:app}': ['count>0'],
    'http_req_duration{scenario:app}': ['p(95)<500'],
    'http_req_duration{endpoint:anon}': ['p(95)<500'],
    'http_req_duration{endpoint:me}': ['p(95)<500'],
    'http_req_duration{endpoint:forbidden}': ['p(95)<500'],
    'http_req_duration{endpoint:forged}': ['p(95)<500'],
  },
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)'],
};

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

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

function clientCredentials(clientId) {
  const res = http.post(
    `${KEYCLOAK_URL}/realms/lkd/protocol/openid-connect/token`,
    { grant_type: 'client_credentials', client_id: clientId, client_secret: `${clientId}-secret` },
    { tags: { endpoint: 'setup' } },
  );
  if (res.status !== 200) {
    throw new Error(`Sem token para ${clientId} (${res.status}): ${res.body}`);
  }
  return res.json('access_token');
}

// Acrescenta um scope no payload e mantém a assinatura original: o ataque que a assinatura existe para barrar.
function forge(token) {
  const [header, payload, signature] = token.split('.');
  const claims = JSON.parse(encoding.b64decode(payload, 'rawurl', 's'));
  claims.scope = 'products:write products:delete';
  return [header, encoding.b64encode(JSON.stringify(claims), 'rawurl'), signature].join('.');
}

export function setup() {
  const stack = waitUntilHealthy();
  const writer = clientCredentials('lkd-writer');
  const admin = clientCredentials('lkd-admin');
  const runId = Date.now();
  const ids = [];
  for (let i = 0; i < PRODUCTS; i++) {
    const payload = JSON.stringify({ name: `Produto k6 ${i}`, sku: `K6-${runId}-${i}`, price: 10.5 + i, stock: 10 + i });
    const res = http.post(`${BASE_URL}/api/products`, payload, {
      headers: { 'Content-Type': 'application/json', ...bearer(writer) },
      tags: { endpoint: 'setup' },
    });
    if (res.status !== 201) {
      throw new Error(`Falha ao criar produto (${res.status}): ${res.body}`);
    }
    ids.push(res.json('id'));
  }
  return { ids, writer, admin, forged: forge(writer), stack };
}

export function app(data) {
  const id = data.ids[Math.floor(Math.random() * data.ids.length)];

  const anon = http.get(`${BASE_URL}/api/products/${id}`, {
    tags: { endpoint: 'anon', name: 'GET /api/products/{id}' },
  });
  check(anon, { 'anon 200': (r) => r.status === 200 });

  const me = http.get(`${BASE_URL}/api/auth/me`, {
    headers: bearer(data.writer),
    tags: { endpoint: 'me', name: 'GET /api/auth/me' },
  });
  check(me, { 'me 200 com o scope': (r) => r.status === 200 && r.json('scopes.0') === 'products:write' });

  const forbidden = http.del(`${BASE_URL}/api/products/${MISSING_ID}`, null, {
    headers: bearer(data.writer),
    tags: { endpoint: 'forbidden', name: 'DELETE /api/products/{id}' },
  });
  check(forbidden, { 'forbidden 403': (r) => r.status === 403 });

  const forged = http.get(`${BASE_URL}/api/auth/me`, {
    headers: bearer(data.forged),
    tags: { endpoint: 'forged', name: 'GET /api/auth/me (adulterado)' },
  });
  check(forged, { 'forged 401': (r) => r.status === 401 });
}

export function teardown(data) {
  for (const id of data.ids) {
    http.del(`${BASE_URL}/api/products/${id}`, null, { headers: bearer(data.admin), tags: { endpoint: 'teardown' } });
  }
}

export function handleSummary(data) {
  const setup = data.setup_data || {};
  const stack = __ENV.STACK || setup.stack || 'unknown';
  // O summary vai para o repositório: os tokens do setup não entram nele.
  const { setup_data, ...summary } = data;
  return {
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
    [`${RESULTS_DIR}/summary-${stack}.json`]: JSON.stringify(summary, null, 2),
  };
}
