/**
 * Arma la API real (`buildApp` de `apps/api`) para las pruebas de `tests/security/`, con reloj
 * fijo y secreto de prueba. Por defecto, con límites de peticiones que ninguna prueba alcanza; con
 * `rateLimits: 'd13'`, con los números por defecto de la API (D-13). Se importa por ruta relativa,
 * como el motor en `tests/properties/`, y nunca se modifica.
 */
import { SESSION_COOKIE_NAME } from '@coin/shared';
import { buildApp } from '../../apps/api/src/app.js';
import type { Db } from '../../apps/api/src/db/prisma.js';
import { loadEnv } from '../../apps/api/src/env.js';
import { signToken } from '../../apps/api/src/modules/auth/token.js';
import { AccountQueue } from '../../apps/api/src/modules/orders/account-queue.js';
import { MemoryTickSource } from '../../apps/api/src/modules/orders/tick-source.js';
import { MemoryCounterStore } from '../../apps/api/src/modules/rate-limit/counter-store.js';
import {
  RateLimiter,
  TradingRateLimits,
  type RateLimitConfig,
} from '../../apps/api/src/modules/rate-limit/rate-limiter.js';

export type Api = Awaited<ReturnType<typeof buildApp>>;

/** Hora fija del servidor en estas pruebas. */
export const NOW = 1_800_000_000_000;
const SECRET = 'secreto-de-prueba-de-qa-con-mas-de-32-caracteres';
const SESSION_MS = 60 * 60 * 1000;

/**
 * `unreachable`: ninguna prueba alcanza los límites; aquí se prueba la validación, no los límites.
 * `d13`: los números por defecto de la API (`loadEnv`), sin copiarlos. Las dos toman las llaves de
 * `loadEnv`, así que siguen sirviendo si la API agrega un límite nuevo.
 */
export type RateLimitMode = 'unreachable' | 'd13';

function rateLimits(mode: RateLimitMode): TradingRateLimits {
  const d13 = loadEnv({}).rateLimits;
  const huge = 1_000_000_000;
  const config =
    mode === 'd13'
      ? d13
      : (Object.fromEntries(Object.keys(d13).map((key) => [key, huge])) as RateLimitConfig);
  return new TradingRateLimits(
    new RateLimiter(
      new MemoryCounterStore(),
      () => NOW,
      () => {},
    ),
    config,
  );
}

/**
 * La API real con la base y los precios que reciba. `allowedOrigins` es la lista de `Origin` del WS
 * de cuenta; sin ella, la API usa la de desarrollo. `now` cambia el reloj del servidor (por
 * defecto, `NOW` fijo): la auditoría del ranking lo adelanta para pasar cortes y la caché de 5 s.
 */
export function startApi(
  db: Db,
  ticks = new MemoryTickSource(),
  options: { rateLimits?: RateLimitMode; allowedOrigins?: string[]; now?: () => number } = {},
): Promise<Api> {
  return buildApp({
    checks: {},
    trading: {
      db,
      ticks,
      queue: new AccountQueue(),
      now: options.now ?? (() => NOW),
      tokenSecret: SECRET,
      tokenTtlMs: SESSION_MS,
      rateLimits: rateLimits(options.rateLimits ?? 'unreachable'),
      ...(options.allowedOrigins && { allowedOrigins: options.allowedOrigins }),
    },
  });
}

export type SessionHeaders = { cookie: string };

/**
 * Cabeceras de una sesión válida para la cuenta: solo la cookie `coin_session` con el token
 * firmado (D-04, PR #40). La API no acepta `Authorization: Bearer` (D-23): sin cookie, 401.
 */
export function sessionHeaders(accountId: string, userId: string): SessionHeaders {
  return cookieFor(tokenFor(accountId, userId));
}

/**
 * Token de sesión para la cuenta, firmado como lo firma la API. Por defecto vence en una hora; con
 * `expiresAt` o `secret` se arman tokens vencidos o firmados con otro secreto.
 */
export function tokenFor(
  accountId: string,
  userId: string,
  options: { expiresAt?: number; secret?: string } = {},
): string {
  const expiresAt = options.expiresAt ?? NOW + SESSION_MS;
  return signToken({ userId, accountId, expiresAt }, options.secret ?? SECRET);
}

/** Cabecera `cookie` con el token en `coin_session`, tal cual. */
export function cookieFor(token: string): SessionHeaders {
  return { cookie: `${SESSION_COOKIE_NAME}=${token}` };
}

/**
 * Base de datos falsa que anota cada acceso y lo corta con un error. Si una ruta llega a tocarla,
 * el cuerpo ya pasó la validación; la respuesta de esa petición es un 500 que no significa nada.
 */
export function trackingDb(): { db: Db; touched: string[] } {
  const touched: string[] = [];
  const db = new Proxy(
    {},
    {
      get(_target, property) {
        if (typeof property !== 'string' || property === 'then') return undefined;
        touched.push(property);
        throw new Error(`La prueba cortó el acceso a la base (${property}).`);
      },
    },
  );
  return { db: db as Db, touched };
}
