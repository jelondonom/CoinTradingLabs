import { Redis } from 'ioredis';
import pg from 'pg';
import { buildApp } from './app.js';
import { createDb } from './db/prisma.js';
import { loadEnv } from './env.js';
import { AccountQueue } from './modules/orders/account-queue.js';
import { SnapshotScheduler } from './modules/leaderboard/snapshot-scheduler.js';
import { InstrumentCache } from './modules/orders/instrument-cache.js';
import { OrderSlots, orderSlotsFor } from './modules/orders/order-slots.js';
import { ProtectionWatcher, listenToTicks } from './modules/orders/protection-watcher.js';
import { RedisTickSource } from './modules/orders/tick-source.js';
import { RedisCounterStore } from './modules/rate-limit/counter-store.js';
import { RateLimiter, TradingRateLimits } from './modules/rate-limit/rate-limiter.js';
import { MemoryAccountEvents } from './ws/account-events.js';

const env = loadEnv();

const pool = new pg.Pool({
  connectionString: env.databaseUrl,
  connectionTimeoutMillis: 2000,
});

const redis = new Redis(env.redisUrl, {
  // Sin cola: si Redis está caído, el chequeo falla de inmediato en vez de quedar esperando.
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  retryStrategy: (attempt) => Math.min(attempt * 500, 5000),
});

const ticks = new RedisTickSource(redis);
const db = createDb(env.databaseUrl, env.databasePoolMax);
const now = () => Date.now();

// Fail-open: sin Redis la petición pasa (ver `rate-limiter.ts`). El aviso sale como máximo cada
// 10 s para no inundar el log con una línea por petición durante un corte.
let lastRateLimitWarningAt = 0;
const rateLimiter = new RateLimiter(new RedisCounterStore(redis), now, (error) => {
  if (now() - lastRateLimitWarningAt < 10_000) return;
  lastRateLimitWarningAt = now();
  app.log.warn({ err: error }, 'límite de peticiones sin Redis: las peticiones pasan');
});

const queue = new AccountQueue();
const orderSlots = new OrderSlots(orderSlotsFor(env.databasePoolMax));
const instruments = new InstrumentCache(db, now);
const events = new MemoryAccountEvents((error) =>
  app.log.error({ err: error }, 'ws de cuenta: un oyente falló'),
);

// D-42: cierra las posiciones cuyo stop loss o take profit cruzó el precio. Comparte con las rutas la
// cola por cuenta, la fila de órdenes y los eventos del WS.
const protections = new ProtectionWatcher({
  db,
  ticks,
  queue,
  now,
  events,
  orderSlots,
  instruments,
  log: { error: (details, message) => app.log.error(details, message) },
});

const app = await buildApp({
  logLevel: env.logLevel,
  trustProxy: env.trustProxy,
  trading: {
    db,
    ticks,
    queue,
    now,
    tokenSecret: env.authTokenSecret,
    tokenTtlMs: env.authTokenTtlMs,
    rateLimits: new TradingRateLimits(rateLimiter, env.rateLimits),
    secureCookies: env.nodeEnv === 'production',
    allowedOrigins: env.allowedOrigins,
    // DEF-006: como máximo `DATABASE_POOL_MAX − 4` transacciones de orden a la vez.
    orderSlots,
    instruments,
    events,
    protections,
  },
  checks: {
    postgres: async () => {
      await pool.query('SELECT 1');
      return true;
    },
    redis: async () => (await redis.ping()) === 'PONG',
  },
});

// Sin estos manejadores, un corte de conexión tumbaría el proceso.
pool.on('error', (error) => app.log.error({ err: error }, 'error en el pool de Postgres'));
redis.on('error', (error) => app.log.debug({ err: error }, 'error de conexión con Redis'));

let closing = false;

// Una conexión de Redis que escucha un canal no puede hacer nada más: esta es solo para los precios.
// Espera a Redis lo que haga falta y se vuelve a suscribir sola después de un corte.
const tickFeed = redis.duplicate({ enableOfflineQueue: true, maxRetriesPerRequest: null });
tickFeed.on('error', (error) => app.log.debug({ err: error }, 'error de conexión con Redis'));
listenToTicks(tickFeed, protections).catch((error: unknown) => {
  // Queda el repaso de cada segundo.
  if (!closing) app.log.error({ err: error }, 'stop loss y take profit: sin avisos de precio');
});

// D-25: fotos del ranking en cada corte (un solo proceso de API, A2).
const snapshots = new SnapshotScheduler({ db, ticks, now, log: app.log });

async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  app.log.info({ signal }, 'cerrando api');
  await Promise.all([snapshots.stop(), protections.stop()]);
  await app.close();
  tickFeed.disconnect();
  redis.disconnect();
  await db.$disconnect();
  await pool.end();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ host: env.host, port: env.port });
  snapshots.start();
  protections.start();
} catch (error) {
  app.log.fatal({ err: error }, 'la api no pudo arrancar');
  process.exit(1);
}
