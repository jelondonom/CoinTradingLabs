/**
 * Limpieza del E2E (la llama el teardown del `globalSetup`, o a mano si una corrida se cortó):
 * borra la base `coin_qa_e2e`, vacía Redis `/8` (nunca el 0) y borra el archivo de códigos.
 *
 *   pnpm --filter @coin/api exec tsx ../../tests/e2e/cleanup-e2e.ts
 */
import { rmSync } from 'node:fs';
import { createDb } from '../../apps/api/src/db/prisma.js';
import { RedisLite } from '../load/redis-lite.js';
import {
  ADMIN_URL,
  CODES_FILE,
  E2E_DB,
  E2E_REDIS_URL,
  assertLocal,
  redisDbIndex,
} from './e2e-env.js';

assertLocal(ADMIN_URL);
assertLocal(E2E_REDIS_URL);

const admin = createDb(ADMIN_URL);
try {
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${E2E_DB} WITH (FORCE)`);
} finally {
  await admin.$disconnect();
}
const redis = await RedisLite.open(E2E_REDIS_URL, redisDbIndex(E2E_REDIS_URL));
try {
  await redis.command('FLUSHDB');
} finally {
  redis.close();
}
rmSync(CODES_FILE, { force: true });
console.log(`E2E: base ${E2E_DB} borrada, ${E2E_REDIS_URL} vaciado y códigos borrados.`);
