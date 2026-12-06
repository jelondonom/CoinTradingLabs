import { WS_CLOSE_UNAUTHORIZED, type AccountServerMessage, type AccountView } from '@coin/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAccountSocket, type AccountSocketLike } from './account-socket.js';
import type { SocketState } from './market-socket.js';

class FakeSocket implements AccountSocketLike {
  readyState = 0;
  sent: unknown[] = [];
  onopen: AccountSocketLike['onopen'] = null;
  onmessage: AccountSocketLike['onmessage'] = null;
  onclose: AccountSocketLike['onclose'] = null;

  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }

  close(code?: number): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.({ code: code ?? 1006 });
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }

  receive(data: unknown): void {
    this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) });
  }
}

const ACCOUNT: AccountView = {
  id: '6f9c1d2e-0000-4000-8000-000000000001',
  currency: 'USD',
  initialBalance: 100_000,
  balance: 99_000,
  equity: 100_010,
  leverage: 1,
  realizedPnl: 0,
  unrealizedPnl: 10,
  createdAt: 1,
  updatedAt: 2,
};

function setup() {
  const sockets: FakeSocket[] = [];
  const states: SocketState[] = [];
  const messages: AccountServerMessage[] = [];
  const onUnauthorized = vi.fn();
  const client = createAccountSocket({
    url: 'ws://test/ws/account',
    onMessage: (message) => messages.push(message),
    onState: (state) => states.push(state),
    onUnauthorized,
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    random: () => 1,
  });
  return { client, sockets, states, messages, onUnauthorized };
}

describe('createAccountSocket', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('entrega solo los mensajes que cumplen el contrato', () => {
    const { sockets, states, messages } = setup();
    sockets[0]?.open();
    sockets[0]?.receive('no es json');
    sockets[0]?.receive({ type: 'account.update', data: { balance: 1 } });
    sockets[0]?.receive({ type: 'account.update', data: ACCOUNT });
    expect(messages).toEqual([{ type: 'account.update', data: ACCOUNT }]);
    expect(states).toEqual(['connecting', 'open']);
  });

  it('un cierre 4401 avisa una vez y no reconecta', () => {
    const { sockets, states, onUnauthorized } = setup();
    sockets[0]?.open();
    sockets[0]?.close(WS_CLOSE_UNAUTHORIZED);
    vi.advanceTimersByTime(60_000);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(sockets).toHaveLength(1);
    expect(states).toEqual(['connecting', 'open']);
  });

  it('un error unauthorized cierra, avisa y no reconecta', () => {
    const { sockets, messages, onUnauthorized } = setup();
    sockets[0]?.open();
    sockets[0]?.receive({ type: 'error', code: 'unauthorized', message: 'sesión vencida' });
    vi.advanceTimersByTime(60_000);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(messages).toEqual([]);
    expect(sockets[0]?.readyState).toBe(3);
    expect(sockets).toHaveLength(1);
  });

  it('otros errores llegan como mensaje y no cierran', () => {
    const { sockets, messages, onUnauthorized } = setup();
    sockets[0]?.open();
    sockets[0]?.receive({ type: 'error', code: 'invalid_message', message: 'no' });
    expect(messages).toHaveLength(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('un cierre sin código (por ejemplo, 403 por Origin) reconecta solo', () => {
    const { sockets, states, onUnauthorized } = setup();
    sockets[0]?.close();
    expect(states.at(-1)).toBe('reconnecting');
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
    sockets[1]?.open();
    expect(states.at(-1)).toBe('open');
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('manda ping y cierra la conexión si el servidor queda en silencio', () => {
    const { sockets, states } = setup();
    sockets[0]?.open();
    vi.advanceTimersByTime(20_000);
    expect(sockets[0]?.sent).toEqual([{ type: 'ping' }]);
    vi.advanceTimersByTime(40_000);
    expect(states.at(-1)).toBe('reconnecting');
  });

  it('no reconecta ni avisa después de close()', () => {
    const { client, sockets, states, onUnauthorized } = setup();
    sockets[0]?.open();
    client.close();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(states).toEqual(['connecting', 'open']);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
