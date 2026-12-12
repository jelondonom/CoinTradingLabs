/**
 * Entorno propio de las corridas de carga en local (paso 4 de QA): base `coin_qa_load` y Redis
 * `/7`, para no tocar la base ni el Redis del Backend. Lo comparten `setup-load.ts`,
 * `tick-feeder.ts`, `verify-orders.ts` y `cleanup-load.ts`.
 */
import { fileURLToPath } from 'node:url';

export const LOAD_DB = 'coin_qa_load';

/** Servidor de Postgres local, el mismo de `prepareTestDatabase` (`TEST_DATABASE_ADMIN_URL`). */
export const ADMIN_URL =
  process.env.TEST_DATABASE_ADMIN_URL ?? 'postgresql://coin:coin@localhost:5432/coin';

/** URL de la base de carga en el mismo servidor. */
export function loadDatabaseUrl(): string {
  const url = new URL(ADMIN_URL);
  url.pathname = `/${LOAD_DB}`;
  return url.href;
}

/** Redis de la carga. Nunca el número 0, que es el de `pnpm dev`. */
export const LOAD_REDIS_URL = process.env.LOAD_REDIS_URL ?? 'redis://localhost:6379/7';

/** Archivo con los códigos de las cuentas sintéticas. `*.codes.csv` está en `.gitignore` (G6). */
export const CODES_FILE = fileURLToPath(new URL('./coin-qa-load.codes.csv', import.meta.url));

/** Solo local: estos scripts nunca tocan otro servidor. */
export function assertLocal(url: string): void {
  const host = new URL(url).hostname;
  if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(host)) {
    throw new Error(`Solo en local: ${host} no es localhost.`);
  }
}

/** Número de base de Redis de la URL (`/7` → 7). Se niega a usar el 0. */
export function redisDbIndex(url: string): number {
  const index = Number(new URL(url).pathname.slice(1) || '0');
  if (!Number.isInteger(index) || index <= 0) {
    throw new Error(`La carga usa un Redis propio (/1 a /15), no ${url}.`);
  }
  return index;
}
