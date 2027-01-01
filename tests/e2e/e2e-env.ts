/**
 * Entorno propio del E2E (paso 6 de QA): base `coin_qa_e2e`, Redis `/8` y puertos distintos de
 * `pnpm dev` (3000, 3001 y 5173), para no chocar con nadie. Lo comparten la configuración de
 * Playwright, el `globalSetup` y las pruebas.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const E2E_DB = 'coin_qa_e2e';
export const E2E_REDIS_URL = process.env.E2E_REDIS_URL ?? 'redis://localhost:6379/8';
export const API_PORT = 3100;
export const MARKET_DATA_PORT = 3101;
export const WEB_PORT = 5273;
export const WEB_URL = `http://localhost:${WEB_PORT}`;

/** Semilla del feed simulado: los precios cambian igual en cada corrida. */
export const MOCK_FEED_SEED = 20270101;

/** Códigos de las cuentas sintéticas. `*.codes.csv` está en `.gitignore` (G6). */
export const CODES_FILE = fileURLToPath(new URL('./coin-qa-e2e.codes.csv', import.meta.url));

/**
 * Cuentas que crea el `globalSetup`: una por caso y por proyecto, para que no se crucen. `feed` es la
 * del E2E de Q10 (`feed-down.q10.ts`). `early` está en una competencia que todavía no empieza.
 */
export const ACCOUNT_CASES = [
  'flow',
  'minimum',
  'sell',
  'feed',
  'symbols',
  'cancel',
  'screens',
  'keyboard',
  'escape',
  'target',
  'side',
  'figures',
  'double-tap',
  'network',
  'early',
  'result',
  'part',
] as const;
export type AccountCase = (typeof ACCOUNT_CASES)[number];
export const PROJECTS = ['mobile', 'desktop'] as const;
export type ProjectName = (typeof PROJECTS)[number];

export function accountKey(project: ProjectName, accountCase: AccountCase): string {
  return `${project}-${accountCase}`;
}

/** Código de inscripción de la cuenta `key`, del archivo que escribió el `globalSetup`. */
export function codeFor(key: string): string {
  const line = readFileSync(CODES_FILE, 'utf8')
    .split('\n')
    .find((row) => row.startsWith(`${key},`));
  if (!line) throw new Error(`No hay código para ${key}: ¿corrió el globalSetup?`);
  return line.split(',')[1]!.trim();
}

/** Servidor de Postgres local y las dos guardas de los scripts de carga: solo localhost y nunca el
 * Redis 0. */
export { ADMIN_URL, assertLocal, redisDbIndex } from '../load/load-env.js';
import { ADMIN_URL } from '../load/load-env.js';

/** URL de la base del E2E en el mismo servidor. */
export function e2eDatabaseUrl(): string {
  const url = new URL(ADMIN_URL);
  url.pathname = `/${E2E_DB}`;
  return url.href;
}
