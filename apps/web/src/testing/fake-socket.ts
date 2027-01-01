import type { SocketLike } from '../lib/ws/live-socket.js';

/** Un WebSocket sin red: la prueba decide cuándo abre, qué trae y cuándo se cierra. */
export class FakeSocket implements SocketLike {
  readyState = 0;
  readonly sent: unknown[] = [];
  /** La red murió: nadie contesta, y cerrar tampoco avisa, porque el navegador espera al servidor. */
  silent = false;
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;

  /** Como los dos servidores, contesta `pong` a cada `ping`. */
  send(data: string): void {
    const message = JSON.parse(data) as { type: string };
    this.sent.push(message);
    if (message.type === 'ping' && !this.silent) this.receive({ type: 'pong', ts: 1 });
  }

  close(code = 1006): void {
    if (this.readyState >= 2) return;
    this.readyState = this.silent ? 2 : 3;
    if (!this.silent) this.onclose?.({ code });
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }

  receive(data: unknown): void {
    this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) });
  }
}
