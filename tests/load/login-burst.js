/* global __ENV, open */
/**
 * Ráfaga de apertura del login (D-13, D-23, D-30): todas las cuentas entran desde una misma IP
 * en unos 60 s, como en la apertura del evento con el Wi-Fi compartido. Una parte de los
 * participantes primero se equivoca de código. Cada usuario virtual es un navegador con su propia
 * cookie `coin_device`.
 *
 * Criterio: ningún código válido recibe 429; un código inventado recibe 401, no 429.
 *
 * Solo corre en local o contra staging. Nunca contra producción ni terceros.
 *
 *   k6 run -e API_URL=http://localhost:3100 tests/load/login-burst.js
 *
 * Variables:
 *   API_URL      URL base de la API (obligatoria).
 *   CODES_FILE   CSV `index,code` de `setup-load.ts`. Por defecto `./coin-qa-load.codes.csv`.
 *   SPREAD_S     Segundos en los que se reparten los logins. Por defecto 60.
 *   ERROR_RATE   Parte de los participantes que primero manda un código inventado. Por defecto 0.15.
 */
import { check, fail, sleep } from 'k6';
import exec from 'k6/execution';
import http from 'k6/http';
import { Counter, Rate, Trend } from 'k6/metrics';

const API_URL = __ENV.API_URL;
const SPREAD_S = Number(__ENV.SPREAD_S || 60);
const ERROR_RATE = Number(__ENV.ERROR_RATE || 0.15);

const ALLOWED_HOST =
  /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|([a-z0-9-]+\.)*staging\.[a-z0-9.-]+)(:\d+)?$/i;

/** Códigos de las cuentas sintéticas, en el orden del CSV. */
const CODES = open(__ENV.CODES_FILE || './coin-qa-load.codes.csv')
  .split('\n')
  .slice(1)
  .map((line) => line.trim().split(',')[1])
  .filter(Boolean);

const validTime = new Trend('login_valid_ms', true);
const validOk = new Rate('login_valid_ok');
const valid429 = new Counter('login_valid_429');
const wrongAttempts = new Counter('login_wrong_attempts');
const wrongNot401 = new Counter('login_wrong_not_401');

export const options = {
  scenarios: {
    opening: {
      executor: 'per-vu-iterations',
      vus: CODES.length,
      iterations: 1,
      maxDuration: `${SPREAD_S + 60}s`,
    },
  },
  thresholds: {
    login_valid_ok: ['rate==1'],
    login_valid_429: ['count==0'],
    login_wrong_not_401: ['count==0'],
  },
};

export function setup() {
  if (!API_URL || !ALLOWED_HOST.test(API_URL)) {
    fail(`API_URL debe ser localhost o staging, no ${API_URL}.`);
  }
  if (CODES.length === 0) fail('No hay códigos: corre setup-load.ts primero.');
}

/** Código con el formato de uno real, que no existe. */
function inventedCode() {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 10; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

function login(code) {
  return http.post(`${API_URL}/auth/login`, JSON.stringify({ code }), {
    headers: { 'content-type': 'application/json' },
  });
}

export default function () {
  // Siempre una muestra: un `count==0` sin datos no es evaluable.
  valid429.add(0);
  wrongNot401.add(0);
  sleep(Math.random() * SPREAD_S);
  const code = CODES[exec.scenario.iterationInTest];

  if (Math.random() < ERROR_RATE) {
    const wrong = login(inventedCode());
    wrongAttempts.add(1);
    if (wrong.status !== 401) wrongNot401.add(1);
    sleep(1 + Math.random() * 2);
  }

  const response = login(code);
  validTime.add(response.timings.duration);
  if (response.status === 429) valid429.add(1);
  const ok = check(response, {
    'código válido: 200': (r) => r.status === 200,
    'código válido: cookie coin_session': (r) => Boolean(r.cookies.coin_session),
  });
  validOk.add(ok);
}
