/**
 * Arranque del E2E de Q10 (`pnpm e2e:q10`, plan aprobado por el Gerente el 2026-12-13). Igual que
 * `global-setup.ts`, pero sin market-data: lo arranca y lo detiene cada prueba
 * (`market-data-process.ts`).
 *
 * 1. `prepare-e2e.ts`: base `coin_qa_e2e`, cuentas sintéticas y Redis `/8` vacío.
 * 2. La API (3100) y la web con Vite (5273), con el proxy apuntando a 3100 y 3101.
 * 3. Antes de la primera prueba, el proxy NO debe llegar a ningún market-data: si responde, la web
 *    hablaría con el de `pnpm dev`.
 * 4. Al terminar, aunque una prueba falle: para el market-data que haya quedado, para la API y la
 *    web, comprueba que los tres puertos quedaron libres y corre `cleanup-e2e.ts`.
 */
import type { ChildProcess } from 'node:child_process';
import {
  API_PORT,
  E2E_REDIS_URL,
  MARKET_DATA_PORT,
  WEB_PORT,
  WEB_URL,
  e2eDatabaseUrl,
} from './e2e-env.js';
import { stopLeftoverMarketData } from './market-data-process.js';
import {
  health,
  pnpmExec,
  portInUse,
  runScript,
  stop,
  waitFor,
  waitForPortFree,
} from './processes.js';

export default async function q10Setup(): Promise<() => Promise<void>> {
  for (const port of [API_PORT, MARKET_DATA_PORT, WEB_PORT]) {
    if (await portInUse(port)) throw new Error(`El puerto ${port} está ocupado: Q10 lo necesita.`);
  }

  const children: ChildProcess[] = [];
  const teardown = async (): Promise<void> => {
    stopLeftoverMarketData();
    for (const child of children) stop(child);
    try {
      for (const port of [MARKET_DATA_PORT, API_PORT, WEB_PORT]) await waitForPortFree(port);
    } finally {
      await runScript('cleanup-e2e.ts');
    }
  };

  try {
    await runScript('prepare-e2e.ts');
    const api = pnpmExec('@coin/api', ['tsx', 'src/index.ts'], {
      NODE_ENV: 'development',
      LOG_LEVEL: 'warn',
      REDIS_URL: E2E_REDIS_URL,
      DATABASE_URL: e2eDatabaseUrl(),
      API_PORT: String(API_PORT),
      API_ALLOWED_ORIGINS: WEB_URL,
    });
    const web = pnpmExec('@coin/web', ['vite', '--port', String(WEB_PORT), '--strictPort'], {
      API_PORT: String(API_PORT),
      MARKET_DATA_PORT: String(MARKET_DATA_PORT),
    });
    children.push(api, web);
    await waitFor(`http://localhost:${API_PORT}/health`, 'La API', api);
    await waitFor(WEB_URL, 'La web', web);

    const [proxied, own] = await Promise.all([
      health(`${WEB_URL}/api/health`),
      health(`http://localhost:${API_PORT}/health`),
    ]);
    if (
      proxied === null ||
      own === null ||
      Math.abs(proxied.uptimeSeconds - own.uptimeSeconds) > 2
    ) {
      throw new Error(`El proxy de Vite no llega a la API del E2E (${API_PORT}).`);
    }
    if ((await health(`${WEB_URL}/market/health`)) !== null) {
      throw new Error(
        'El proxy de Vite llega a un market-data antes de arrancar el de Q10: ¿es el de pnpm dev?',
      );
    }
  } catch (error) {
    await teardown();
    throw error;
  }
  return teardown;
}
