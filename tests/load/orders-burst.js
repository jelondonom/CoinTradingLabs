/* global __ENV, open */
/**
 * Ráfagas contra `POST /orders` (D-13, D-30). Dos escenarios a la vez:
 *
 * - `steady`: casi todas las cuentas mandan `ORDERS` órdenes en un minuto (compras por monto y
 *   ventas pequeñas por cantidad). Una parte se reenvía en seguida con el mismo `clientOrderId`,
 *   como un reintento: debe responder 200 con la misma orden. Nunca debería ver un 429.
 * - `over_limit`: las últimas `OVER_ACCOUNTS` cuentas mandan `OVER_ORDERS` órdenes seguidas al
 *   empezar un minuto (el límite es de ventana fija por minuto de reloj): exactamente
 *   `LIMIT_PER_MIN` pasan y el resto recibe 429.
 *
 * Criterios: p95 de `POST /orders` menor a 200 ms; 0 órdenes duplicadas (lo comprueba
 * `verify-orders.ts` en la base); 429 solo al pasar de 30 por minuto.
 *
 * Solo corre en local o contra staging. Nunca contra producción ni terceros.
 *
 *   k6 run --summary-export <ruta>/orders-burst.json -e API_URL=http://localhost:3100 tests/load/orders-burst.js
 *
 * Variables:
 *   API_URL        URL base de la API (obligatoria).
 *   CODES_FILE     CSV `index,code` de `setup-load.ts`. Por defecto `./coin-qa-load.codes.csv`.
 *   ORDERS         Órdenes por cuenta en `steady`. Por defecto 20.
 *   REPLAY_RATE    Parte de las órdenes de `steady` que se reenvía. Por defecto 0.1.
 *   OVER_ACCOUNTS  Cuentas de `over_limit`. Por defecto 10.
 *   OVER_ORDERS    Órdenes por cuenta en `over_limit`. Por defecto 40.
 *   LIMIT_PER_MIN  Límite por cuenta y minuto que se espera (D-13). Por defecto 30.
 */
import { check, fail, sleep } from 'k6';
import http from 'k6/http';
import exec from 'k6/execution';
import { Counter, Rate, Trend } from 'k6/metrics';

const API_URL = __ENV.API_URL;
const ORDERS = Number(__ENV.ORDERS || 20);
const REPLAY_RATE = Number(__ENV.REPLAY_RATE || 0.1);
const OVER_ACCOUNTS = Number(__ENV.OVER_ACCOUNTS || 10);
const OVER_ORDERS = Number(__ENV.OVER_ORDERS || 40);
const LIMIT_PER_MIN = Number(__ENV.LIMIT_PER_MIN || 30);

const ALLOWED_HOST =
  /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|([a-z0-9-]+\.)*staging\.[a-z0-9.-]+)(:\d+)?$/i;

const CODES = open(__ENV.CODES_FILE || './coin-qa-load.codes.csv')
  .split('\n')
  .slice(1)
  .map((line) => line.trim().split(',')[1])
  .filter(Boolean);
const STEADY_ACCOUNTS = CODES.length - OVER_ACCOUNTS;

const orderTime = new Trend('order_ms', true);
const created = new Counter('orders_created');
const replayed = new Counter('orders_replayed');
const replayMismatch = new Counter('orders_replay_mismatch');
const steady429 = new Counter('orders_steady_429');
const unexpected = new Counter('orders_unexpected_status');
const overExact = new Rate('orders_over_limit_exact');

export const options = {
  setupTimeout: '180s',
  scenarios: {
    steady: {
      executor: 'per-vu-iterations',
      exec: 'steady',
      vus: Math.max(STEADY_ACCOUNTS, 1),
      iterations: 1,
      maxDuration: '3m',
    },
    over_limit: {
      executor: 'per-vu-iterations',
      exec: 'overLimit',
      vus: OVER_ACCOUNTS,
      iterations: 1,
      maxDuration: '3m',
    },
  },
  thresholds: {
    order_ms: ['p(95)<200'],
    // Por escenario, para ver si la latencia viene del uso normal o de la ráfaga sobre el límite.
    'order_ms{scenario:steady}': ['p(95)<200'],
    'order_ms{scenario:over_limit}': ['p(95)<200'],
    orders_replay_mismatch: ['count==0'],
    orders_steady_429: ['count==0'],
    orders_unexpected_status: ['count==0'],
    orders_over_limit_exact: ['rate==1'],
  },
};

/** Entra con cada código y devuelve la cookie de sesión de cada cuenta, en el orden del CSV. */
export function setup() {
  if (!API_URL || !ALLOWED_HOST.test(API_URL)) {
    fail(`API_URL debe ser localhost o staging, no ${API_URL}.`);
  }
  if (STEADY_ACCOUNTS < 1) fail('No hay cuentas: corre setup-load.ts primero.');
  const sessions = [];
  for (let start = 0; start < CODES.length; start += 50) {
    const batch = CODES.slice(start, start + 50).map((code) => [
      'POST',
      `${API_URL}/auth/login`,
      JSON.stringify({ code }),
      { headers: { 'content-type': 'application/json' } },
    ]);
    for (const response of http.batch(batch)) {
      if (response.status !== 200) fail(`login de preparación: ${response.status}`);
      sessions.push(`coin_session=${response.cookies.coin_session[0].value}`);
    }
  }
  return { sessions };
}

/** Los contadores de error siempre tienen una muestra: un `count==0` sin datos no es evaluable. */
function touchCounters() {
  steady429.add(0);
  replayMismatch.add(0);
  unexpected.add(0);
}

function post(cookie, body) {
  const response = http.post(`${API_URL}/orders`, JSON.stringify(body), {
    headers: { 'content-type': 'application/json', cookie },
    // La cookie va a mano: el jar de k6 no debe mezclar sesiones.
    jar: null,
  });
  if (response.status === 200 || response.status === 201) {
    orderTime.add(response.timings.duration);
  }
  return response;
}

/** Compra por monto (100 a 2.000 USD) o venta de 0,001 BTC (unos 60 USD). */
function randomOrder() {
  if (Math.random() < 0.7) {
    const amountUsd = Math.round((100 + Math.random() * 1900) * 100) / 100;
    return {
      symbol: 'BTCUSD',
      side: 'buy',
      type: 'market',
      amountUsd,
      clientOrderId: crypto.randomUUID(),
    };
  }
  return {
    symbol: 'BTCUSD',
    side: 'sell',
    type: 'market',
    quantity: 0.001,
    clientOrderId: crypto.randomUUID(),
  };
}

export function steady(data) {
  // Cada iteración de este escenario es una cuenta distinta: 0 a STEADY_ACCOUNTS − 1.
  const cookie = data.sessions[exec.scenario.iterationInTest];
  touchCounters();
  // Escalonadas en el minuto: unas 20 por cuenta y por minuto, por debajo del límite de 30.
  sleep(Math.random() * 3);
  for (let i = 0; i < ORDERS; i++) {
    const body = randomOrder();
    const first = post(cookie, body);
    if (first.status === 429) steady429.add(1);
    else if (first.status !== 201) unexpected.add(1);
    else created.add(1);

    if (first.status === 201 && Math.random() < REPLAY_RATE) {
      const again = post(cookie, body);
      if (again.status === 429) steady429.add(1);
      else if (again.status !== 200) unexpected.add(1);
      else {
        replayed.add(1);
        if (again.json('id') !== first.json('id')) replayMismatch.add(1);
      }
    }
    sleep(2.5 + Math.random());
  }
}

export function overLimit(data) {
  // Las últimas OVER_ACCOUNTS cuentas del CSV, una por iteración.
  const cookie = data.sessions[STEADY_ACCOUNTS + exec.scenario.iterationInTest];
  touchCounters();
  // Espera al segundo 1 del próximo minuto: así las órdenes caen en la misma ventana del límite.
  const msToNextMinute = 60_000 - (Date.now() % 60_000);
  sleep((msToNextMinute + 1000) / 1000);

  let accepted = 0;
  let limited = 0;
  for (let i = 0; i < OVER_ORDERS; i++) {
    const response = post(cookie, randomOrder());
    if (response.status === 201) {
      accepted += 1;
      created.add(1);
    } else if (response.status === 429) limited += 1;
    else unexpected.add(1);
  }
  overExact.add(accepted === LIMIT_PER_MIN && limited === OVER_ORDERS - LIMIT_PER_MIN);
  check(null, {
    [`over_limit: ${LIMIT_PER_MIN} aceptadas`]: () => accepted === LIMIT_PER_MIN,
    [`over_limit: ${OVER_ORDERS - LIMIT_PER_MIN} con 429`]: () =>
      limited === OVER_ORDERS - LIMIT_PER_MIN,
  });
}
