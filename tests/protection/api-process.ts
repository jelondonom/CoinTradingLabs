/**
 * La API de verdad en su propio proceso (`apps/api/src/index.ts`). El vigilante que dispara un stop loss
 * arranca con el servidor y `buildApp` no lo trae: por eso las pruebas del disparo no usan `startApi`, y
 * corren con el reloj de verdad.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const API_DIR = fileURLToPath(new URL('../../apps/api/', import.meta.url));

/** Un puerto libre: nunca los de `pnpm dev` ni los del E2E. */
async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

export class ApiProcess {
  private log = '';

  private constructor(
    readonly url: string,
    private readonly child: ChildProcess,
  ) {
    for (const stream of [child.stdout, child.stderr]) {
      stream?.setEncoding('utf8').on('data', (chunk: string) => (this.log += chunk));
    }
    // Si Vitest termina antes de tiempo, la API no se queda viva.
    const killWithParent = () => child.kill('SIGKILL');
    process.once('exit', killWithParent);
    child.once('exit', () => process.off('exit', killWithParent));
  }

  /** La arranca con esas variables y espera a que `/health` responda. */
  static async start(env: Record<string, string>): Promise<ApiProcess> {
    const port = await freePort();
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
      cwd: API_DIR,
      env: {
        ...process.env,
        NODE_ENV: 'development',
        LOG_LEVEL: 'warn',
        API_HOST: '127.0.0.1',
        API_PORT: String(port),
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const api = new ApiProcess(`http://127.0.0.1:${port}`, child);
    await api.ready();
    return api;
  }

  get running(): boolean {
    return this.child.exitCode === null && this.child.signalCode === null;
  }

  /** La corta de golpe, como un reinicio del servidor: no alcanza a cerrar nada. */
  async kill(): Promise<void> {
    if (!this.running) return;
    const exited = once(this.child, 'exit');
    this.child.kill('SIGKILL');
    await exited;
  }

  private async ready(timeoutMs = 60_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      if (!this.running) throw new Error(`La API terminó al arrancar:\n${this.log}`);
      const healthy = await fetch(`${this.url}/health`).then(
        (response) => response.ok,
        () => false,
      );
      if (healthy) return;
      if (Date.now() > deadline) {
        await this.kill();
        throw new Error(`La API no respondió en ${timeoutMs / 1000} s:\n${this.log}`);
      }
      await sleep(100);
    }
  }
}
