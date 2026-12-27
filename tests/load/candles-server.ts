/**
 * market-data de la carga, en el puerto 3101: las rutas y el almacén de Postgres de verdad, sin
 * proveedores. Guarda en `coin_qa_load` 1.000 velas inventadas de cada símbolo y temporalidad, como
 * las que deja el historial de Binance, y las sirve. Va después de `setup-load.ts`.
 *
 *   pnpm --filter @coin/market-data exec tsx ../../tests/load/candles-server.ts
 *
 * Corre hasta Ctrl+C. Las velas se van con la base, en `cleanup-load.ts`.
 */
import { CANDLE_INTERVALS, CANDLES_MAX_LIMIT, SYMBOLS } from '@coin/shared';
import { buildApp } from '../../apps/market-data/src/app.js';
import { PgCandleStore } from '../../apps/market-data/src/candles/pg-candle-store.js';
import { createPool } from '../../apps/market-data/src/db/pool.js';
import { candleSeries } from './candle-series.js';
import { assertLocal, loadDatabaseUrl } from './load-env.js';

const PORT = 3101;

const databaseUrl = loadDatabaseUrl();
assertLocal(databaseUrl);
const logger = {
  error: (details: object, message: string) => console.error(message, details),
  warn: (details: object, message: string) => console.warn(message, details),
  info: (details: object, message: string) => console.log(message, details),
};
const pool = createPool(databaseUrl, logger);
// Sin la base (falta `setup-load.ts`) falla aquí: el almacén reintentaría sin parar.
await pool.query('SELECT 1 FROM candles LIMIT 1');

const candleStore = new PgCandleStore({ db: pool, logger });
const now = Date.now();
let saved = 0;
for (const symbol of SYMBOLS) {
  for (const interval of CANDLE_INTERVALS) {
    const candles = candleSeries(symbol, interval, CANDLES_MAX_LIMIT, now);
    await candleStore.addClosed(candles);
    saved += candles.length;
  }
  await candleStore.idle();
}

const app = await buildApp({ logLevel: 'warn', candleStore });
await app.server.listen({ host: '127.0.0.1', port: PORT });
console.log(`${saved} velas guardadas; sirviendo en http://localhost:${PORT}. Ctrl+C para parar.`);

process.on('SIGINT', () => {
  void (async () => {
    await app.server.close();
    await candleStore.close();
    await pool.end();
    process.exit(0);
  })();
});
