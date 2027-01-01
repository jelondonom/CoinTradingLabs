import type { MarketServerMessage } from '@coin/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSocket } from '../../testing/fake-socket.js';
import type { SocketState } from './live-socket.js';
import { createMarketSocket } from './market-socket.js';

function setup() {
  const sockets: FakeSocket[] = [];
  const states: SocketState[] = [];
  const messages: MarketServerMessage[] = [];
  const client = createMarketSocket({
    url: 'ws://test/ws/market',
    onMessage: (message) => messages.push(message),
    onState: (state) => states.push(state),
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    random: () => 1,
  });
  return { client, sockets, states, messages };
}

describe('createMarketSocket', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('envía la suscripción al abrir', () => {
    const { client, sockets, states } = setup();
    client.subscribe(['BTCUSD', 'AAPL'], '5m');
    expect(sockets[0]?.sent).toEqual([]);
    sockets[0]?.open();
    expect(sockets[0]?.sent).toEqual([
      { type: 'subscribe', symbols: ['BTCUSD', 'AAPL'], candleInterval: '5m' },
    ]);
    expect(states).toEqual(['connecting', 'open']);
  });

  it('entrega solo los mensajes que cumplen el contrato', () => {
    const { sockets, messages } = setup();
    sockets[0]?.open();
    sockets[0]?.receive('no es json');
    sockets[0]?.receive({ type: 'tick', data: { symbol: 'BTCUSD' } });
    sockets[0]?.receive({
      type: 'tick',
      data: { symbol: 'BTCUSD', bid: 99, ask: 101, last: 100, ts: 1 },
    });
    expect(messages).toHaveLength(1);
  });

  it('reconecta sola y repite la suscripción', () => {
    const { client, sockets, states } = setup();
    client.subscribe(['BTCUSD'], '1m');
    sockets[0]?.open();
    sockets[0]?.close();
    expect(states.at(-1)).toBe('reconnecting');

    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
    sockets[1]?.open();
    expect(states.at(-1)).toBe('open');
    expect(sockets[1]?.sent).toEqual([
      { type: 'subscribe', symbols: ['BTCUSD'], candleInterval: '1m' },
    ]);
  });

  it('envía candleSymbols y lo repite al reconectar (contrato 2.1)', () => {
    const { client, sockets } = setup();
    client.subscribe(['BTCUSD', 'AAPL'], '5m', ['AAPL']);
    sockets[0]?.open();
    const expected = {
      type: 'subscribe',
      symbols: ['BTCUSD', 'AAPL'],
      candleInterval: '5m',
      candleSymbols: ['AAPL'],
    };
    expect(sockets[0]?.sent).toEqual([expected]);

    sockets[0]?.close();
    vi.advanceTimersByTime(500);
    sockets[1]?.open();
    expect(sockets[1]?.sent).toEqual([expected]);
  });

  it('no reconecta después de close()', () => {
    const { client, sockets, states } = setup();
    sockets[0]?.open();
    client.close();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(states).toEqual(['connecting', 'open']);
  });
});
