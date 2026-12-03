import {
  WS_MARKET_PATH,
  healthResponseSchema,
  marketServerMessageSchema,
  type MarketClientMessage,
  type MarketServerMessage,
  type SymbolStatus,
  type Tick,
} from '@coin/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type MarketDataApp } from './app.js';

let app: MarketDataApp | undefined;

afterEach(async () => {
  await app?.server.close();
  app = undefined;
});

/** Abre un WebSocket contra el servidor de prueba y acumula los mensajes recibidos. */
async function connect(target: MarketDataApp) {
  const address = await target.server.listen({ host: '127.0.0.1', port: 0 });
  const socket = new WebSocket(address.replace('http', 'ws') + WS_MARKET_PATH);
  const messages: MarketServerMessage[] = [];
  const waiters: Array<() => void> = [];
  socket.addEventListener('message', (event) => {
    messages.push(marketServerMessageSchema.parse(JSON.parse(String(event.data))));
    waiters.splice(0).forEach((resolve) => resolve());
  });
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve());
    socket.addEventListener('error', () => reject(new Error('no se pudo conectar')));
  });

  return {
    messages,
    send: (message: MarketClientMessage | Record<string, unknown>) =>
      socket.send(JSON.stringify(message)),
    async waitFor(count: number) {
      while (messages.length < count) {
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
    },
    close: () => socket.close(),
  };
}

describe('market-data', () => {
  it('GET /health cumple el contrato', async () => {
    app = await buildApp();
    const response = await app.server.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);
    expect(healthResponseSchema.parse(response.json()).service).toBe('market-data');
  });

  it('entrega ticks y velas solo de los símbolos suscritos', async () => {
    app = await buildApp();
    const client = await connect(app);

    client.send({ type: 'subscribe', symbols: ['BTCUSD'], candleInterval: '1m' });
    await client.waitFor(2);
    expect(client.messages[0]).toEqual({ type: 'subscribed', symbols: ['BTCUSD'] });
    expect(client.messages[1]).toMatchObject({ type: 'status', data: { symbol: 'BTCUSD' } });

    app.publishTick({ symbol: 'ETHUSD', bid: 3499, ask: 3501, last: 3500, ts: 60_000 });
    app.publishTick({ symbol: 'BTCUSD', bid: 94_990, ask: 95_010, last: 95_000, ts: 60_000 });
    await client.waitFor(4);

    expect(client.messages.slice(2).map((message) => message.type)).toEqual(['tick', 'candle']);
    expect(client.messages[2]).toMatchObject({ data: { symbol: 'BTCUSD', last: 95_000 } });
    expect(client.messages[3]).toMatchObject({ data: { interval: '1m', open: 95_000 } });
    client.close();
  });

  it('informa el estado al suscribirse y en cada cambio, solo de los símbolos suscritos', async () => {
    app = await buildApp();
    app.publishStatus({ symbol: 'AAPL', stale: false, marketOpen: true, ts: 1_000 });
    const client = await connect(app);

    client.send({ type: 'subscribe', symbols: ['AAPL', 'BTCUSD'] });
    await client.waitFor(3);
    expect(client.messages[1]).toEqual({
      type: 'status',
      data: { symbol: 'AAPL', stale: false, marketOpen: true, ts: 1_000 },
    });
    // Sin precio todavía, el símbolo se informa como desactualizado.
    expect(client.messages[2]).toMatchObject({
      type: 'status',
      data: { symbol: 'BTCUSD', stale: true, marketOpen: false },
    });

    app.publishStatus({ symbol: 'ETHUSD', stale: true, marketOpen: false, ts: 2_000 });
    app.publishStatus({ symbol: 'AAPL', stale: true, marketOpen: false, ts: 3_000 });
    await client.waitFor(4);
    expect(client.messages[3]).toEqual({
      type: 'status',
      data: { symbol: 'AAPL', stale: true, marketOpen: false, ts: 3_000 },
    });
    expect(client.messages).toHaveLength(4);
    client.close();
  });

  describe('último tick al suscribirse (D-28)', () => {
    const btcTick: Tick = { symbol: 'BTCUSD', bid: 94_990, ask: 95_010, last: 95_000, ts: 60_000 };
    const ethTick: Tick = { symbol: 'ETHUSD', bid: 3499, ask: 3501, last: 3500, ts: 61_000 };

    it('llega el último tick publicado justo después del status', async () => {
      app = await buildApp();
      app.publishTick({ ...btcTick, bid: 93_990, ask: 94_010, last: 94_000, ts: 59_000 });
      app.publishTick(btcTick);
      const client = await connect(app);

      client.send({ type: 'subscribe', symbols: ['BTCUSD'] });
      await client.waitFor(3);
      expect(client.messages.map((message) => message.type)).toEqual([
        'subscribed',
        'status',
        'tick',
      ]);
      expect(client.messages[2]).toEqual({ type: 'tick', data: btcTick });
      client.close();
    });

    it('volver a suscribirse al mismo símbolo reenvía su status y su último tick', async () => {
      app = await buildApp();
      app.publishTick(btcTick);
      const client = await connect(app);

      client.send({ type: 'subscribe', symbols: ['BTCUSD'] });
      client.send({ type: 'subscribe', symbols: ['BTCUSD'] });
      await client.waitFor(6);
      expect(client.messages.map((message) => message.type)).toEqual([
        'subscribed',
        'status',
        'tick',
        'subscribed',
        'status',
        'tick',
      ]);
      client.close();
    });

    it('un símbolo sin precio solo recibe su status', async () => {
      app = await buildApp();
      app.publishTick(btcTick);
      const client = await connect(app);

      client.send({ type: 'subscribe', symbols: ['AAPL'] });
      client.send({ type: 'ping' });
      await client.waitFor(3);
      expect(client.messages.map((message) => message.type)).toEqual([
        'subscribed',
        'status',
        'pong',
      ]);
      client.close();
    });

    it('con varios símbolos, cada tick va después de su status', async () => {
      app = await buildApp();
      app.publishTick(btcTick);
      app.publishTick(ethTick);
      const client = await connect(app);

      client.send({ type: 'subscribe', symbols: ['BTCUSD', 'ETHUSD'] });
      await client.waitFor(5);
      expect(client.messages.slice(1)).toMatchObject([
        { type: 'status', data: { symbol: 'BTCUSD' } },
        { type: 'tick', data: btcTick },
        { type: 'status', data: { symbol: 'ETHUSD' } },
        { type: 'tick', data: ethTick },
      ]);
      client.close();
    });

    it('con el precio obsoleto llegan el status obsoleto y el último tick', async () => {
      app = await buildApp();
      app.publishTick(btcTick);
      const staleStatus: SymbolStatus = {
        symbol: 'BTCUSD',
        stale: true,
        marketOpen: false,
        ts: 120_000,
      };
      app.publishStatus(staleStatus);
      const client = await connect(app);

      client.send({ type: 'subscribe', symbols: ['BTCUSD'] });
      await client.waitFor(3);
      expect(client.messages.slice(1)).toEqual([
        { type: 'status', data: staleStatus },
        { type: 'tick', data: btcTick },
      ]);
      client.close();
    });
  });

  it('responde ping y rechaza mensajes fuera de contrato', async () => {
    app = await buildApp();
    const client = await connect(app);

    client.send({ type: 'ping' });
    client.send({ type: 'subscribe', symbols: ['JPM'] });
    await client.waitFor(2);

    expect(client.messages[0]?.type).toBe('pong');
    expect(client.messages[1]).toMatchObject({ type: 'error', code: 'invalid_message' });
    client.close();
  });
});
