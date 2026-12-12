/**
 * Levanta el entorno propio del E2E y lo borra al terminar (Gerente, 2026-12-12: base y Redis
 * propios, sin aviso):
 *
 * 1. `prepare-e2e.ts`: base `coin_qa_e2e`, cuentas sintéticas, velas y Redis `/8` vacío.
 * 2. La API (3100), market-data con `FEED=mock` y semilla fija (3101) y la web con Vite (5273).
 *    El proxy de Vite lee los puertos de `API_PORT` y `MARKET_DATA_PORT` (P1 del Gerente).
 * 3. Al terminar, aunque una prueba falle: para los tres procesos y corre `cleanup-e2e.ts`.
 *
 * Los scripts de base corren con `tsx` desde `@coin/api`, como los de carga, para que Playwright no
 * tenga que cargar Prisma.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';
import {
  API_PORT,
  E2E_REDIS_URL,
  MARKET_DATA_PORT,
  MOCK_FEED_SEED,
  WEB_PORT,
  WEB_URL,
  e2eDatabaseUrl,
} from './e2e-env.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

async function waitFor(url: string, name: string, timeoutMs = 90_000): Promise<void> {
  const started = Date.now();
  for (;;) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Todavía no escucha.
    }
    if (Date.now() - started > timeoutMs) throw new Error(`${name} no respondió en ${url}.`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

/** `pnpm --filter <app> exec <args>` desde la raíz, con su salida en esta consola. */
function pnpmExec(app: string, args: string[], env: Record<string, string> = {}): ChildProcess {
  // Un solo texto con la consola: en Windows `pnpm` es un `.cmd`. Ningún argumento lleva espacios
  // ni viene de afuera.
  return spawn(['pnpm', '--filter', app, 'exec', ...args].join(' '), {
    cwd: ROOT,
    env: { ...process.env, ...env },
    shell: true,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
}

function runScript(script: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = pnpmExec('@coin/api', ['tsx', `../../tests/e2e/${script}`]);
    child.once('error', reject);
    child.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${script} terminó con código ${code}.`)),
    );
  });
}

/** Para el proceso y sus hijos: en Windows `pnpm`, la consola y `node` son procesos aparte. */
function stop(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill('SIGTERM');
  }
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  for (const port of [API_PORT, MARKET_DATA_PORT, WEB_PORT]) {
    if (await portInUse(port))
      throw new Error(`El puerto ${port} está ocupado: el E2E lo necesita.`);
  }

  const children: ChildProcess[] = [];
  const teardown = async (): Promise<void> => {
    for (const child of children) stop(child);
    await runScript('cleanup-e2e.ts');
  };

  try {
    await runScript('prepare-e2e.ts');
    const common = { NODE_ENV: 'development', LOG_LEVEL: 'warn', REDIS_URL: E2E_REDIS_URL };
    children.push(
      pnpmExec('@coin/api', ['tsx', 'src/index.ts'], {
        ...common,
        DATABASE_URL: e2eDatabaseUrl(),
        API_PORT: String(API_PORT),
        API_ALLOWED_ORIGINS: WEB_URL,
      }),
      pnpmExec('@coin/market-data', ['tsx', 'src/index.ts'], {
        ...common,
        DATABASE_URL: e2eDatabaseUrl(),
        MARKET_DATA_PORT: String(MARKET_DATA_PORT),
        FEED: 'mock',
        MOCK_FEED_SEED: String(MOCK_FEED_SEED),
      }),
      pnpmExec('@coin/web', ['vite', '--port', String(WEB_PORT), '--strictPort'], {
        API_PORT: String(API_PORT),
        MARKET_DATA_PORT: String(MARKET_DATA_PORT),
      }),
    );
    await waitFor(`http://localhost:${API_PORT}/health`, 'La API');
    await waitFor(`http://localhost:${MARKET_DATA_PORT}/health`, 'market-data');
    await waitFor(WEB_URL, 'La web');
  } catch (error) {
    await teardown();
    throw error;
  }
  return teardown;
}
