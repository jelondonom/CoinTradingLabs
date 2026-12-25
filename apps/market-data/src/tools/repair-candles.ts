/**
 * Repara una vez las velas guardadas (`history/candle-repair.ts`): agrega las que faltan y pone el
 * volumen de Binance en las que quedaron en 0. Se puede repetir.
 *
 *   pnpm --filter @coin/market-data repair:candles
 *
 * Usa `DATABASE_URL` (del entorno o del `.env` de la raíz) y las URL REST de Binance. Sin llave de
 * API. No se compila para producción (`tsconfig.build.json`).
 */
import { CANDLE_INTERVALS } from '@coin/shared';
import { createPool } from '../db/pool.js';
import { loadEnv } from '../env.js';
import { BinanceKlinesClient } from '../history/binance-klines.js';
import { repairCandles } from '../history/candle-repair.js';

const env = loadEnv();
if (!env.databaseUrl) {
  console.error('Falta DATABASE_URL: no hay velas que reparar.');
  process.exit(2);
}
// Sin usuario ni contraseña: solo para saber qué base se va a cambiar.
const { host, pathname } = new URL(env.databaseUrl);
console.log(`Reparando las velas de ${host}${pathname}`);

const pool = createPool(env.databaseUrl, {
  error: (details, message) => console.error(message, details),
});
try {
  const report = await repairCandles({
    db: pool,
    client: new BinanceKlinesClient({
      spotUrl: env.binanceSpotRestUrl,
      futuresUrl: env.binanceFuturesRestUrl,
    }),
    log: (message) => console.log(message),
  });
  console.table(
    Object.fromEntries(
      CANDLE_INTERVALS.map((interval) => [
        interval,
        { agregadas: report.added[interval], corregidas: report.fixed[interval] },
      ]),
    ),
  );
  console.log(
    `Sin vela válida en Binance: ${report.unavailable}. Series que fallaron: ${report.failed}.` +
      (report.failed > 0 ? ' Vuelve a correrlo.' : ''),
  );
  process.exitCode = report.failed > 0 ? 1 : 0;
} finally {
  await pool.end();
}
