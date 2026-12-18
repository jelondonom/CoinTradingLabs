/**
 * Procesos del E2E de Q10: arrancar un servidor con `pnpm`, esperar a que responda, pararlo con
 * sus hijos y saber si un puerto está ocupado. Es lo mismo que usa `global-setup.ts`; cuando entre
 * el PR del paso 7, que reescribe ese archivo, `global-setup.ts` pasará a importar de aquí.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** Ocupado en IPv4 o en IPv6: en Windows `localhost` puede ser `::1`. */
export async function portInUse(port: number): Promise<boolean> {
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
export async function waitFor(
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

/** Espera a que nadie escuche en `port`. Falla si sigue ocupado después de `timeoutMs`. */
export async function waitForPortFree(port: number, timeoutMs = 15_000): Promise<void> {
  const started = Date.now();
  while (await portInUse(port)) {
    if (Date.now() - started > timeoutMs) {
      throw new Error(`El puerto ${port} sigue ocupado: un proceso del E2E quedó vivo.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** `pnpm --filter <app> exec <args>` desde la raíz, con su salida en esta consola. */
export function pnpmExec(
  app: string,
  args: string[],
  env: Record<string, string> = {},
): ChildProcess {
  // Un solo texto con la consola: en Windows `pnpm` es un `.cmd`. Ningún argumento lleva espacios
  // ni viene de afuera.
  return spawn(['pnpm', '--filter', app, 'exec', ...args].join(' '), {
    cwd: ROOT,
    env: { ...process.env, ...env },
    shell: true,
    // Fuera de Windows, un grupo de procesos propio: `stopTree` lo para entero, no solo la consola.
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'inherit', 'inherit'],
  });
}

export function runScript(script: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = pnpmExec('@coin/api', ['tsx', `../../tests/e2e/${script}`]);
    child.once('error', reject);
    child.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${script} terminó con código ${code}.`)),
    );
  });
}

/** Para el proceso `pid` y sus hijos: en Windows `pnpm`, la consola y `node` son procesos aparte. */
export function stopTree(pid: number): void {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      // El grupo ya terminó.
    }
  }
}

export function stop(child: ChildProcess): void {
  if (child.pid && child.exitCode === null) stopTree(child.pid);
}

/** `/health` de un servicio: nombre y segundos encendido, o `null` si no responde. */
export async function health(
  url: string,
): Promise<{ service: string; uptimeSeconds: number } | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const body = (await response.json()) as { service?: unknown; uptimeSeconds?: unknown };
    return typeof body.service === 'string' && typeof body.uptimeSeconds === 'number'
      ? { service: body.service, uptimeSeconds: body.uptimeSeconds }
      : null;
  } catch {
    return null;
  }
}
