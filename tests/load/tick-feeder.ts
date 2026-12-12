/**
 * Publica cada segundo un tick fijo de BTCUSD (60.000,00 / 60.010,00) en el Redis de la carga
 * (`/7`), con la llave y el formato que lee la API (`last:BTCUSD`, `tickSchema`). Con el precio
 * fijo, los saldos de la corrida se pueden comprobar después. No usa market-data ni proveedores.
 *
 *   pnpm --filter @coin/api exec tsx ../../tests/load/tick-feeder.ts
 *
 * Corre hasta Ctrl+C.
 */
import { tickSchema } from '@coin/shared';
import { lastTickKey } from '../../apps/api/src/modules/orders/tick-source.js';
import { LOAD_REDIS_URL, assertLocal, redisDbIndex } from './load-env.js';
import { RedisLite } from './redis-lite.js';

assertLocal(LOAD_REDIS_URL);
const redis = await RedisLite.open(LOAD_REDIS_URL, redisDbIndex(LOAD_REDIS_URL));

async function publish(): Promise<void> {
  const tick = tickSchema.parse({
    symbol: 'BTCUSD',
    bid: 60000,
    ask: 60010,
    last: 60005,
    ts: Date.now(),
  });
  await redis.command('SET', lastTickKey('BTCUSD'), JSON.stringify(tick));
}

await publish();
const timer = setInterval(() => {
  publish().catch((error: unknown) => console.error('no se pudo publicar el tick', error));
}, 1000);
console.log(`Tick fijo de BTCUSD cada segundo en ${LOAD_REDIS_URL}. Ctrl+C para parar.`);

process.on('SIGINT', () => {
  clearInterval(timer);
  redis.close();
  process.exit(0);
});
