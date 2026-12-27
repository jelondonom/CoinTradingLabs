/* global __ENV, open */
/**
 * Lo que pide cada PC mientras mira la terminal, sin operar. Cada usuario virtual es un PC con su
 * cuenta, y hace lo mismo que la web:
 *
 * - `GET /candles` con 1.000 velas: al entrar (todos, BTCUSD de 1 minuto) y cada vez que cambia de
 *   símbolo o de temporalidad.
 * - `GET /leaderboard`: al entrar y después una vez por minuto, más 0 a 5 s al azar, para el puesto
 *   de la barra de arriba.
 * - `GET /summary`: con el mismo ritmo, el resumen de 24 h de todos los símbolos (ADR-0007).
 *
 * Criterios: p95 menor a 200 ms en las tres, ninguna respuesta distinta de 200 y ninguna incompleta.
 *
 * Solo corre en local o contra staging. Nunca contra producción ni terceros.
 *
 *   k6 run -e API_URL=http://localhost:3100 -e MARKET_URL=http://localhost:3101 tests/load/screen-reads.js
 *
 * Variables:
 *   API_URL      URL base de la API (obligatoria). En staging, `https://staging.<dominio>/api`.
 *   MARKET_URL   URL base de market-data (obligatoria). En staging, `https://staging.<dominio>/market`.
 *   CODES_FILE   CSV `index,code` de `setup-load.ts`. Por defecto `./coin-qa-load.codes.csv`.
 *   PCS          Cuántos PC. Por defecto, uno por cuenta del CSV.
 *   SPREAD_S     Segundos en los que se reparten las entradas. Por defecto 60.
 *   HOLD_S       Segundos con todos adentro. Por defecto 300.
 *   CHANGE_S     Cada cuánto cambia cada PC de símbolo o de temporalidad, en promedio. Por defecto 30.
 *   MIN_CANDLES  Velas que debe traer cada respuesta. Por defecto 1000. En staging, 1: un símbolo
 *                nuevo no tiene 1.000 velas de un día. Con menos de 90, también baja lo que se le
 *                exige al resumen.
 */
import { fail, sleep } from 'k6';
import exec from 'k6/execution';
import http from 'k6/http';
import { Counter, Trend } from 'k6/metrics';

const API_URL = __ENV.API_URL;
const MARKET_URL = __ENV.MARKET_URL;
const SPREAD_S = Number(__ENV.SPREAD_S || 60);
const HOLD_S = Number(__ENV.HOLD_S || 300);
const CHANGE_S = Number(__ENV.CHANGE_S || 30);
const MIN_CANDLES = Number(__ENV.MIN_CANDLES || 1000);

/** `CANDLES_MAX_LIMIT` de `@coin/shared`: k6 no puede importarlo. */
const LIMIT = 1000;
const INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d'];
/** De las cuatro clases, los más vistos: el resto pesa igual. */
const SYMBOLS = ['BTCUSD', 'ETHUSD', 'AAPL', 'NVDA', 'XAUUSD', 'EURUSD'];
/** Cuántos símbolos hay en `SYMBOLS` de `@coin/shared`: el resumen los trae todos. */
const SYMBOL_COUNT = 31;
/**
 * Cierres que debe traer cada símbolo del resumen: son 96 o 97, los de 24 h cada 15 min. En local las
 * velas inventadas no avanzan y cada 15 min falta uno más: por eso el margen.
 */
const MIN_CLOSES = Math.min(MIN_CANDLES, 90);
/** Cada cuánto pide la web el puesto propio y el resumen, y el tope de lo que suma al azar. */
const REFRESH_MS = 60_000;
const REFRESH_SPREAD_MS = 5_000;

const ALLOWED_HOST =
  /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|([a-z0-9-]+\.)*staging\.[a-z0-9.-]+)(:\d+)?(\/[a-z]+)?$/i;

const CODES = open(__ENV.CODES_FILE || './coin-qa-load.codes.csv')
  .split('\n')
  .slice(1)
  .map((line) => line.trim().split(',')[1])
  .filter(Boolean);
const PCS = Number(__ENV.PCS || CODES.length);

const candlesTime = new Trend('candles_ms', true);
const candlesBytes = new Trend('candles_bytes');
const rankTime = new Trend('leaderboard_ms', true);
const summaryTime = new Trend('summary_ms', true);
const unexpected = new Counter('unexpected_status');
const badCandles = new Counter('candles_incomplete');
const badRank = new Counter('leaderboard_incomplete');
const badSummary = new Counter('summary_incomplete');

export const options = {
  setupTimeout: '180s',
  scenarios: {
    screens: {
      executor: 'per-vu-iterations',
      vus: PCS,
      iterations: 1,
      maxDuration: `${SPREAD_S + HOLD_S + 60}s`,
    },
  },
  thresholds: {
    candles_ms: ['p(95)<200'],
    leaderboard_ms: ['p(95)<200'],
    summary_ms: ['p(95)<200'],
    unexpected_status: ['count==0'],
    candles_incomplete: ['count==0'],
    leaderboard_incomplete: ['count==0'],
    summary_incomplete: ['count==0'],
  },
};

/** Entra con cada código y devuelve la cookie de cada cuenta, en el orden del CSV. */
export function setup() {
  for (const [name, url] of Object.entries({ API_URL, MARKET_URL })) {
    if (!url || !ALLOWED_HOST.test(url)) fail(`${name} debe ser localhost o staging, no ${url}.`);
  }
  if (CODES.length < PCS) fail(`Hay ${CODES.length} cuentas para ${PCS} PC: corre setup-load.ts.`);
  const sessions = [];
  for (let start = 0; start < PCS; start += 50) {
    const batch = CODES.slice(start, Math.min(start + 50, PCS)).map((code) => [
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
  return { sessions, endsAt: Date.now() + (SPREAD_S + HOLD_S) * 1000 };
}

/** Como un navegador: Caddy comprime en staging, y ese trabajo también cuenta. k6 descomprime solo. */
const GZIP = { 'accept-encoding': 'gzip' };

/**
 * `true` si el cuerpo es JSON y cumple. Un 200 con otra cosa (la página de la web, si falta `/market`
 * en la URL) cuenta como incompleto: sin esto, el error cortaría el PC y la prueba saldría en verde.
 */
function bodyIs(response, isValid) {
  try {
    return isValid(response.json());
  } catch {
    return false;
  }
}

/** Las velas pedidas, todas y en orden: una respuesta corta sería más rápida y engañaría. */
function isComplete(body, symbol, interval) {
  const { candles } = body;
  return (
    body.symbol === symbol &&
    body.interval === interval &&
    candles.length >= MIN_CANDLES &&
    candles.every((candle, i) => i === 0 || candle.openTime > candles[i - 1].openTime)
  );
}

function getCandles(symbol, interval) {
  const response = http.get(
    `${MARKET_URL}/candles?symbol=${symbol}&interval=${interval}&limit=${LIMIT}`,
    { headers: GZIP },
  );
  if (response.status !== 200) return unexpected.add(1);
  candlesTime.add(response.timings.duration);
  candlesBytes.add(response.body.length);
  if (!bodyIs(response, (body) => isComplete(body, symbol, interval))) badCandles.add(1);
}

function getRank(cookie) {
  const response = http.get(`${API_URL}/leaderboard?cutoff=live`, {
    headers: { ...GZIP, cookie },
    // La cookie va a mano: el jar de k6 no debe mezclar sesiones.
    jar: null,
  });
  if (response.status !== 200) return unexpected.add(1);
  rankTime.add(response.timings.duration);
  if (!bodyIs(response, ({ rows, me }) => rows.length > 0 && me.rank >= 1)) badRank.add(1);
}

/** Todos los símbolos, cada uno con los cierres de su mini-gráfica. */
function isSummaryComplete({ symbols }) {
  return (
    symbols.length >= SYMBOL_COUNT && symbols.every(({ closes }) => closes.length >= MIN_CLOSES)
  );
}

function getSummary() {
  const response = http.get(`${MARKET_URL}/summary`, { headers: GZIP });
  if (response.status !== 200) return unexpected.add(1);
  summaryTime.add(response.timings.duration);
  if (!bodyIs(response, isSummaryComplete)) badSummary.add(1);
}

const inAMinute = () => Date.now() + REFRESH_MS + Math.random() * REFRESH_SPREAD_MS;
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export default function (data) {
  const cookie = data.sessions[exec.scenario.iterationInTest];
  // Los contadores de error siempre tienen una muestra: un `count==0` sin datos no es evaluable.
  for (const counter of [unexpected, badCandles, badRank, badSummary]) counter.add(0);

  sleep(Math.random() * SPREAD_S);
  let symbol = 'BTCUSD';
  let interval = '1m';
  let nextCandles = Date.now();
  let nextRank = Date.now();
  let nextSummary = Date.now();
  const next = () => Math.min(nextCandles, nextRank, nextSummary);
  while (next() < data.endsAt) {
    sleep(Math.max(next() - Date.now(), 0) / 1000);
    if (next() === nextCandles) {
      getCandles(symbol, interval);
      if (Math.random() < 0.5) symbol = pick(SYMBOLS);
      else interval = pick(INTERVALS);
      nextCandles = Date.now() + (0.5 + Math.random()) * CHANGE_S * 1000;
    } else if (next() === nextRank) {
      getRank(cookie);
      nextRank = inAMinute();
    } else {
      getSummary();
      nextSummary = inAMinute();
    }
  }
}
