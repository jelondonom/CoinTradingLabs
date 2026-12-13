/**
 * Levanta el entorno propio del E2E y lo borra al terminar (Gerente, 2026-12-12: base y Redis
 * propios, sin aviso):
 *
 * 1. `prepare-e2e.ts`: base `coin_qa_e2e`, cuentas sintéticas y Redis `/8` vacío.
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

/** Ocupado en IPv4 o en IPv6: en Windows `localhost` puede ser `::1`. */
async function portInUse(port: number): Promise<boolean> {
  return (await listening(port, '127.0.0.1')) || (await listening(port, '::1'));
}

function listening(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, host);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

/** Espera a que `url` responda. Falla al momento si el proceso que lo sirve ya terminó. */
async function waitFor(
  url: string,
  name: string,
  child: ChildProcess,
  timeoutMs = 90_000,
): Promise<void> {
  const started = Date.now();
  for (;;) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`${name} terminó antes de responder en ${url}: mira su salida arriba.`);
    }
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
    // Fuera de Windows, un grupo de procesos propio: `stop` lo para entero, no solo la consola.
    detached: process.platform !== 'win32',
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
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      // El grupo ya terminó.
    }
  }
}

/**
 * La web del E2E tiene que hablar con la API y market-data del E2E, no con las de `pnpm dev` (3000
 * y 3001, la base y el Redis del Backend). Se comprueba de verdad: `/health` pedido a través de la
 * web tiene el mismo servicio y casi la misma antigüedad que el del puerto del E2E, que acaba de
 * arrancar. Si no, se para antes de que corra ninguna prueba.
 */
async function assertProxyReachesE2E(): Promise<void> {
  const pairs = [
    { via: `${WEB_URL}/api/health`, direct: `http://localhost:${API_PORT}/health` },
    { via: `${WEB_URL}/market/health`, direct: `http://localhost:${MARKET_DATA_PORT}/health` },
  ];
  for (const { via, direct } of pairs) {
    const [proxied, own] = await Promise.all([health(via), health(direct)]);
    if (
      proxied === null ||
      own === null ||
      proxied.service !== own.service ||
      Math.abs(proxied.uptimeSeconds - own.uptimeSeconds) > 2
    ) {
      throw new Error(
        `${via} no llega al servidor del E2E (${direct}): ¿el proxy de Vite lee API_PORT y MARKET_DATA_PORT?`,
      );
    }
  }
}

/**
 * Desde el PR #91, con `FEED=mock` market-data guarda las velas en memoria y no lee las de
 * Postgres: no hay historial al arrancar. La gráfica queda `ready` con 2 velas (Q6), así que se
 * espera la segunda vela de 1 minuto del feed simulado (hasta un minuto y algo) antes de las pruebas.
 */
async function waitForTwoCandles(timeoutMs = 150_000): Promise<void> {
  const url = `http://localhost:${MARKET_DATA_PORT}/candles?symbol=BTCUSD&interval=1m`;
  const started = Date.now();
  for (;;) {
    try {
      const body = (await (await fetch(url)).json()) as { candles?: unknown[] };
      if ((body.candles?.length ?? 0) >= 2) return;
    } catch {
      // Todavía no responde.
    }
    if (Date.now() - started > timeoutMs)
      throw new Error(`market-data no juntó 2 velas en ${url}.`);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
}

async function health(url: string): Promise<{ service: string; uptimeSeconds: number } | null> {
  try {
    const body = (await (await fetch(url)).json()) as {
      service?: unknown;
      uptimeSeconds?: unknown;
    };
    return typeof body.service === 'string' && typeof body.uptimeSeconds === 'number'
      ? { service: body.service, uptimeSeconds: body.uptimeSeconds }
      : null;
  } catch {
    return null;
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
    const api = pnpmExec('@coin/api', ['tsx', 'src/index.ts'], {
      ...common,
      DATABASE_URL: e2eDatabaseUrl(),
      API_PORT: String(API_PORT),
      API_ALLOWED_ORIGINS: WEB_URL,
    });
    const marketData = pnpmExec('@coin/market-data', ['tsx', 'src/index.ts'], {
      ...common,
      DATABASE_URL: e2eDatabaseUrl(),
      MARKET_DATA_PORT: String(MARKET_DATA_PORT),
      FEED: 'mock',
      MOCK_FEED_SEED: String(MOCK_FEED_SEED),
    });
    const web = pnpmExec('@coin/web', ['vite', '--port', String(WEB_PORT), '--strictPort'], {
      API_PORT: String(API_PORT),
      MARKET_DATA_PORT: String(MARKET_DATA_PORT),
    });
    children.push(api, marketData, web);
    await waitFor(`http://localhost:${API_PORT}/health`, 'La API', api);
    await waitFor(`http://localhost:${MARKET_DATA_PORT}/health`, 'market-data', marketData);
    await waitFor(WEB_URL, 'La web', web);
    await assertProxyReachesE2E();
    await waitForTwoCandles();
  } catch (error) {
    await teardown();
    throw error;
  }
  return teardown;
}
