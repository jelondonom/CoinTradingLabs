/**
 * Cliente mínimo de Redis (protocolo RESP) con `node:net`, para no sumar una dependencia a
 * `@coin/qa`. Solo lo usan los scripts de carga en local: `SELECT`, `SET` y `FLUSHDB`.
 */
import { connect, type Socket } from 'node:net';

export class RedisLite {
  private buffer = '';
  private readonly waiting: { resolve: (line: string) => void; reject: (e: Error) => void }[] = [];

  private constructor(private readonly socket: Socket) {
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      this.buffer += chunk;
      // Las respuestas de estos comandos son de una línea: `+OK`, `:1` o `-ERR ...`.
      let end = this.buffer.indexOf('\r\n');
      while (end >= 0) {
        const line = this.buffer.slice(0, end);
        this.buffer = this.buffer.slice(end + 2);
        const next = this.waiting.shift();
        if (next) {
          if (line.startsWith('-')) next.reject(new Error(`Redis: ${line.slice(1)}`));
          else next.resolve(line);
        }
        end = this.buffer.indexOf('\r\n');
      }
    });
    socket.on('error', (error) => {
      for (const next of this.waiting.splice(0)) next.reject(error);
    });
  }

  static open(url: string, dbIndex: number): Promise<RedisLite> {
    const { hostname, port } = new URL(url);
    return new Promise((resolve, reject) => {
      const socket = connect(Number(port || 6379), hostname, () => {
        const client = new RedisLite(socket);
        client.command('SELECT', String(dbIndex)).then(() => resolve(client), reject);
      });
      socket.once('error', reject);
    });
  }

  command(...args: string[]): Promise<string> {
    const body = args.map((arg) => `$${Buffer.byteLength(arg)}\r\n${arg}\r\n`).join('');
    return new Promise((resolve, reject) => {
      this.waiting.push({ resolve, reject });
      this.socket.write(`*${args.length}\r\n${body}`);
    });
  }

  close(): void {
    this.socket.end();
  }
}
