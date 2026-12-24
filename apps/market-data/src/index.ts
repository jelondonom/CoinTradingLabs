import { Redis } from 'ioredis';
import { buildApp } from './app.js';
import { createFeed } from './adapters/create-feed.js';
import { PgCandleStore } from './candles/pg-candle-store.js';
import { createPool } from './db/pool.js';
import { loadEnv } from './env.js';
import { RedisTickPublisher } from './gateway/redis-tick-publisher.js';
import { StaleTracker } from './gateway/stale-tracker.js';
import { TickConflator } from './gateway/tick-conflator.js';
import { TradableReader, pgTradableSource } from './gateway/tradable-reader.js';
import { HistoryBackfill } from './history/backfill.js';
import { BinanceKlinesClient } from './history/binance-klines.js';

const env = loadEnv();
const redis = new Redis(env.redisUrl, {
  // Sin cola: si Redis está caído, la escritura falla de inmediato en vez de acumularse.
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  retryStrategy: (attempt) => Math.min(attempt * 500, 5000),
});
// Postgres de la API: `instruments.tradable` (M3) y la tabla `candles` (D-18). Sin DATABASE_URL
// (solo fuera de producción, `env.ts`), todo instrumento es operable y las velas viven en memoria.
// Los registros usan `log` al ocurrir, ya creado: nada escribe antes de `buildApp`.
const pool = env.databaseUrl
  ? createPool(env.databaseUrl, { error: (details, message) => log.error(details, message) })
  : undefined;
// Velas en Postgres solo con precios reales (`FEED=live`). Con el simulado o la repetición, las
// velas tendrían precios que no corresponden a su hora y ensuciarían el historial: van en memoria.
const candleStore =
  pool && env.feed === 'live'
    ? new PgCandleStore({
        db: pool,
        logger: {
          error: (details, message) => log.error(details, message),
          warn: (details, message) => log.warn(details, message),
          info: (details, message) => log.info(details, message),
        },
      })
    : undefined;
// Historial y velas sueltas de Binance, solo con precios reales: con el feed simulado no
// coincidirían (paso 2).
const klines =
  env.feed === 'live'
    ? new BinanceKlinesClient({
        spotUrl: env.binanceSpotRestUrl,
        futuresUrl: env.binanceFuturesRestUrl,
      })
    : undefined;
const app = await buildApp({
  logLevel: env.logLevel,
  checks: {
    redis: async () => (await redis.ping()) === 'PONG',
    ...(env.databaseUrl ? { database: databaseUp } : {}),
  },
  ...(candleStore ? { candleStore } : {}),
  ...(klines
    ? {
        fetchCandle: ({ symbol, interval, openTime }) =>
          klines.fetchClosed(symbol, interval, openTime),
      }
    : {}),
});
const log = app.server.log;
/** Resultado de la última lectura de `tradable` (cada 30 s), no una consulta nueva: así `/health`
 * responde al momento aunque Postgres cuelgue. */
async function databaseUp(): Promise<boolean> {
  return tradableReader?.healthy ?? false;
}
// Sin este manejador, un corte de conexión tumbaría el proceso.
redis.on('error', (error) => log.debug({ err: error }, 'error de conexión con Redis'));
const redisPublisher = new RedisTickPublisher(redis, {
  onFailure: (error) =>
    log.error({ err: error }, 'Redis no acepta precios: el motor no puede ejecutar órdenes'),
  onRecovery: () => log.info('Redis vuelve a aceptar precios'),
});
const conflator = new TickConflator(Math.round(1000 / env.maxTicksPerSecond), (tick) => {
  app.publishTick(tick);
  void redisPublisher.publish(tick);
});
const staleTracker = new StaleTracker({
  onChange: (status) => {
    app.publishStatus(status);
    if (status.stale) log.warn({ symbol: status.symbol }, 'precio desactualizado');
    else log.debug({ symbol: status.symbol }, 'precio vigente');
  },
});
const tradableReader = pool
  ? new TradableReader({
      read: pgTradableSource(pool),
      onChange: (symbol, enabled) => staleTracker.setEnabled(symbol, enabled),
      logger: {
        error: (details, message) => log.error(details, message),
        info: (details, message) => log.info(details, message),
      },
    })
  : undefined;

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  log.info({ signal }, 'cerrando market-data');
  await feed?.stop();
  conflator.stop();
  staleTracker.stop();
  await tradableReader?.stop();
  await app.server.close();
  redis.disconnect();
  await candleStore?.close();
  await pool?.end();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

let feed: ReturnType<typeof createFeed> | undefined;
try {
  feed = createFeed(env, {
    info: (details, message) => log.info(details, message),
    warn: (details, message) => log.warn(details, message),
  });
  if (feed.simulated) {
    log.warn(
      { feed: feed.name },
      feed.name === 'replay'
        ? 'precios GRABADOS de Binance, no actuales: no hay proveedor real conectado'
        : 'precios SIMULADOS: no hay proveedor real conectado',
    );
  }
  const backfill = klines
    ? new HistoryBackfill({
        client: klines,
        target: app,
        logger: {
          info: (details, message) => log.info(details, message),
          warn: (details, message) => log.warn(details, message),
        },
      })
    : undefined;
  // Antes de abrir el puerto: el primer `status` ya sale con `tradable` leído. Si la base falla,
  // se registra y se sigue (todo operable hasta la próxima lectura buena).
  await tradableReader?.start();
  await app.server.listen({ host: env.host, port: env.port });
  conflator.start();
  staleTracker.start();
  const feedName = feed.name;
  // Al arrancar y cada vez que el feed vuelve a conectarse: rellena lo que falte.
  backfill?.schedule();
  await feed.start({
    onTick: (tick) => {
      staleTracker.recordTick(tick.symbol);
      conflator.push(tick);
    },
    // Sin pasar por el agrupador de ticks: son pocos mensajes y el cierre de cada minuto importa.
    onKline: (candle, final) => app.publishKline(candle, final),
    onKlineGap: (since) => void backfill?.scheduleGap(since),
    onStatus: (status) => {
      if (status === 'connected') {
        log.info({ feed: feedName }, 'feed conectado');
        backfill?.schedule();
      } else if (!closing) log.warn({ feed: feedName }, 'feed desconectado');
    },
  });
} catch (error) {
  log.fatal({ err: error }, 'market-data no pudo arrancar');
  process.exit(1);
}
