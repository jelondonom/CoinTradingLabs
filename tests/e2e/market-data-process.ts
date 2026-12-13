/**
 * market-data del E2E de Q10, controlado por la prueba: la prueba lo arranca, lo detiene de verdad
 * para el caso A (P1 del Gerente) y lo vuelve a arrancar.
 *
 * Al terminar o fallar no puede quedar vivo (nota del Gerente, 2026-12-13): `stop` lo para con sus
 * hijos y espera a que el puerto quede libre, la prueba lo llama en `afterEach`, y el PID queda en
 * `PID_FILE` para que el `globalTeardown` lo pare si el proceso de la prueba murió antes.
 */
import { rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ChildProcess } from 'node:child_process';
import {
  E2E_REDIS_URL,
  MARKET_DATA_PORT,
  MOCK_FEED_SEED,
  WEB_URL,
  e2eDatabaseUrl,
} from './e2e-env.js';
import { health, pnpmExec, stop, stopTree, waitFor, waitForPortFree } from './processes.js';

export const PID_FILE = join(tmpdir(), 'coin-qa-e2e-q10-market-data.pid');

/** Grabación con hueco del caso B (P2 del Gerente): BTCUSDT 3 s, 50 s de silencio y un tick más. */
export const GAP_RECORDING = fileURLToPath(new URL('./fixtures/q10-hueco.jsonl', import.meta.url));

export type Feed = { kind: 'mock' } | { kind: 'replay'; file: string };

export class MarketDataProcess {
  private child: ChildProcess | undefined;

  async start(feed: Feed): Promise<void> {
    if (this.child) throw new Error('market-data ya está arrancado.');
    await waitForPortFree(MARKET_DATA_PORT);
    const child = pnpmExec('@coin/market-data', ['tsx', 'src/index.ts'], {
      NODE_ENV: 'development',
      LOG_LEVEL: 'warn',
      REDIS_URL: E2E_REDIS_URL,
      DATABASE_URL: e2eDatabaseUrl(),
      MARKET_DATA_PORT: String(MARKET_DATA_PORT),
      FEED: feed.kind,
      ...(feed.kind === 'mock'
        ? { MOCK_FEED_SEED: String(MOCK_FEED_SEED) }
        : { REPLAY_FILE: feed.file }),
    });
    this.child = child;
    if (child.pid) writeFileSync(PID_FILE, String(child.pid));
    await waitFor(`http://localhost:${MARKET_DATA_PORT}/health`, 'market-data', child);
    await assertProxyReachesMarketData();
  }

  /** Lo detiene con sus hijos y espera a que el puerto quede libre. Sin proceso, no hace nada. */
  async stop(): Promise<void> {
    const child = this.child;
    this.child = undefined;
    if (child) stop(child);
    rmSync(PID_FILE, { force: true });
    await waitForPortFree(MARKET_DATA_PORT);
  }
}

/** Para el market-data que dejó una prueba que murió sin su `afterEach`. */
export function stopLeftoverMarketData(): void {
  if (!existsSync(PID_FILE)) return;
  const pid = Number(readFileSync(PID_FILE, 'utf8'));
  if (Number.isInteger(pid) && pid > 0) stopTree(pid);
  rmSync(PID_FILE, { force: true });
}

/** La web del E2E habla con este market-data y no con el de `pnpm dev` (3001). */
async function assertProxyReachesMarketData(): Promise<void> {
  const [proxied, own] = await Promise.all([
    health(`${WEB_URL}/market/health`),
    health(`http://localhost:${MARKET_DATA_PORT}/health`),
  ]);
  if (
    proxied === null ||
    own === null ||
    proxied.service !== own.service ||
    Math.abs(proxied.uptimeSeconds - own.uptimeSeconds) > 2
  ) {
    throw new Error(`El proxy de Vite no llega al market-data del E2E (${MARKET_DATA_PORT}).`);
  }
}
