/**
 * Limpieza obligatoria al terminar la corrida de carga (Gerente, 2026-12-12): borra la base
 * `coin_qa_load`, vacía el Redis de la carga (`/7`, nunca el 0) y borra el archivo de códigos.
 *
 *   pnpm --filter @coin/api exec tsx ../../tests/load/cleanup-load.ts
 */
import { rmSync } from 'node:fs';
import { createDb } from '../../apps/api/src/db/prisma.js';
import {
  ADMIN_URL,
  CODES_FILE,
  LOAD_DB,
  LOAD_REDIS_URL,
  assertLocal,
  redisDbIndex,
} from './load-env.js';
import { RedisLite } from './redis-lite.js';

assertLocal(ADMIN_URL);
assertLocal(LOAD_REDIS_URL);

const admin = createDb(ADMIN_URL);
try {
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${LOAD_DB} WITH (FORCE)`);
  console.log(`Base ${LOAD_DB} borrada.`);
} finally {
  await admin.$disconnect();
}

const redis = await RedisLite.open(LOAD_REDIS_URL, redisDbIndex(LOAD_REDIS_URL));
try {
  await redis.command('FLUSHDB');
  console.log(`Redis ${LOAD_REDIS_URL} vaciado.`);
} finally {
  redis.close();
}

rmSync(CODES_FILE, { force: true });
console.log(`Archivo de códigos borrado: ${CODES_FILE}`);
