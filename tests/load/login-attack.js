/* global __ENV, open */
/**
 * Ataque de ingresos y plan B (D-23, runbook §6). Una IP manda códigos inventados, cada uno como un
 * dispositivo nuevo, hasta agotar su techo de fallos. Después comprueba:
 *
 * 1. Quien ya había entrado desde su dispositivo sigue entrando.
 * 2. Un dispositivo nuevo, con un código bueno, no puede: es lo que resuelve el plan B.
 * 3. Mientras una persona corre el plan B en el servidor, cuánto pasa desde que se cruzó la mitad del
 *    techo, que es cuando sale la alerta, hasta que un dispositivo nuevo entra. Pasa con 5 minutos o menos.
 *
 * Va de última: deja la IP sin intentos hasta que termina su ventana de 15 minutos. Los códigos son
 * inventados y no se adivina ninguno: hay 31^10.
 *
 * Solo corre en local o contra staging. Nunca contra producción ni terceros.
 *
 *   k6 run -e STAGING_HOST=<dominio de staging> -e CODES_FILE=<ruta>.codes.csv tests/load/login-attack.js
 *
 * Variables:
 *   API_URL       URL base de la API en local.
 *   STAGING_HOST  Dominio de staging, en vez de API_URL.
 *   CODES_FILE    CSV con la columna `code`. Usa las dos primeras cuentas, que no pueden haber entrado antes:
 *                 la API recuerda 5 dispositivos por cuenta cada 30 días, y cada corrida de k6 gasta uno.
 *                 Con el tope lleno, el dispositivo conocido recibiría 429. Por defecto
 *                 `./coin-qa-load.codes.csv`.
 *   CEILING       Techo de fallos por IP que tiene el servidor. Por defecto 2000 (D-23).
 */
import { check, sleep } from 'k6';
import exec from 'k6/execution';
import http from 'k6/http';
import { Counter, Rate, Trend } from 'k6/metrics';
import { inventedCode, readCodes, targetUrl } from './target.ts';

const API_URL = targetUrl(__ENV, 'API_URL');
const [KNOWN_CODE, NEW_CODE] = readCodes(open(__ENV.CODES_FILE || './coin-qa-load.codes.csv'));
const CEILING = Number(__ENV.CEILING || 2000);

/** `LOGIN_FAILURE_WINDOW_MS` de la API: va por el reloj, a las :00, :15, :30 y :45. */
const WINDOW_MS = 15 * 60_000;
/** Lo que tiene que quedar de la ventana al empezar: el ataque, los 5 minutos y un margen. */
const NEEDED_MS = 10 * 60_000;
const BATCH = 20;
const PROBE_EVERY_S = 3;

const wrongAttempts = new Counter('attack_wrong_attempts');
const unexpected = new Counter('attack_unexpected_status');
const ceilingReached = new Rate('attack_ceiling_reached');
const knownOk = new Rate('attack_known_device_ok');
const newBlocked = new Rate('attack_new_device_blocked');
const recovered = new Rate('attack_recovered');
const recovery = new Trend('attack_recovery_s');

export const options = {
  scenarios: {
    attack: { executor: 'per-vu-iterations', vus: 1, iterations: 1, maxDuration: '40m' },
  },
  thresholds: {
    attack_unexpected_status: ['count==0'],
    attack_ceiling_reached: ['rate==1'],
    attack_known_device_ok: ['rate==1'],
    attack_new_device_blocked: ['rate==1'],
    attack_recovered: ['rate==1'],
    attack_recovery_s: ['max<=300'],
  },
};

/** Un ingreso. Sin `device`, desde un dispositivo nuevo: un navegador sin cookies. */
function request(code, device) {
  const headers = { 'content-type': 'application/json' };
  if (device) headers.cookie = `coin_device=${device}`;
  return [
    'POST',
    `${API_URL}/auth/login`,
    JSON.stringify({ code }),
    { headers, jar: new http.CookieJar(), timeout: '10s' },
  ];
}

/** Corta la prueba en rojo: `fail` solo corta la vuelta, y sin medidas los umbrales pasan. */
const stop = (reason) => exec.test.abort(reason);
const login = (code, device) => http.request(...request(code, device));
const clock = (ms = Date.now()) => new Date(ms).toISOString().slice(11, 19);

export default function () {
  unexpected.add(0);
  if (!NEW_CODE) stop('Hacen falta dos cuentas.');

  const entered = login(KNOWN_CODE);
  if (entered.status !== 200) stop(`El código bueno no entró antes del ataque: ${entered.status}.`);
  const device = entered.cookies.coin_device[0].value;

  const left = WINDOW_MS - (Date.now() % WINDOW_MS);
  if (left < NEEDED_MS) {
    console.log(`Espero a la próxima ventana del límite: ${clock(Date.now() + left)} UTC.`);
    sleep(left / 1000 + 1);
  }
  const windowEndsAt = Math.ceil(Date.now() / WINDOW_MS) * WINDOW_MS;

  let failures = 0;
  let blocked = false;
  let alertAt = 0;
  while (!blocked && failures < CEILING + BATCH) {
    const responses = http.batch(Array.from({ length: BATCH }, () => request(inventedCode())));
    for (const { status } of responses) {
      if (status === 401) failures += 1;
      else if (status === 429) blocked = true;
      else unexpected.add(1);
    }
    if (!alertAt && failures > CEILING / 2) {
      alertAt = Date.now();
      console.log(`${clock()} UTC: la IP pasó de la mitad del techo. Debe salir la alerta.`);
    }
  }
  wrongAttempts.add(failures);
  ceilingReached.add(blocked);
  if (!blocked) stop(`Con ${failures} fallos la API no cortó: ¿el techo es ${CEILING}?`);
  // Con fallos de antes en la misma ventana, el corte llega antes de contar la mitad.
  alertAt ||= Date.now();

  const known = login(KNOWN_CODE, device);
  knownOk.add(check(known, { 'dispositivo conocido: entra': ({ status }) => status === 200 }));
  const fresh = login(NEW_CODE);
  newBlocked.add(check(fresh, { 'dispositivo nuevo: 429': ({ status }) => status === 429 }));
  console.log(
    `${clock()} UTC: techo agotado con ${failures} fallos. Corre el plan B (runbook §6.2).`,
  );

  // Al terminar la ventana entraría cualquiera, también sin plan B: hasta ahí se espera.
  while (Date.now() < windowEndsAt - PROBE_EVERY_S * 1000) {
    // Mientras la API se recrea no responde, o Caddy da 502: se intenta otra vez.
    if (login(NEW_CODE).status === 200) {
      const seconds = (Date.now() - alertAt) / 1000;
      recovery.add(seconds);
      recovered.add(true);
      console.log(`${clock()} UTC: un dispositivo nuevo entró, ${Math.round(seconds)} s después.`);
      return;
    }
    sleep(PROBE_EVERY_S);
  }
  recovered.add(false);
  console.error('Terminó la ventana y ningún dispositivo nuevo entró: el plan B no funcionó.');
}
