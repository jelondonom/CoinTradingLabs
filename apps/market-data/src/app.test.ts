import {
  CANDLE_INTERVAL_MS,
  WS_MARKET_PATH,
  candlesResponseSchema,
  healthResponseSchema,
  marketServerMessageSchema,
  marketSummaryResponseSchema,
  type InstrumentSymbol,
  type MarketClientMessage,
  type MarketServerMessage,
  type SymbolStatus,
  type Tick,
} from '@coin/shared';
import { once } from 'node:events';
import { connect as tcpConnect, type Socket } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type MarketDataApp } from './app.js';
import type { CandleStore } from './candles/candle-store.js';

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
    /**
     * Espera a que llegue todo lo enviado antes: el servidor responde los mensajes en orden.
     * No mezclar con un `ping` manual pendiente: su `pong` haría volver antes de tiempo.
     */
    async sync() {
      const from = messages.length;
      socket.send(JSON.stringify({ type: 'ping' }));
      while (!messages.slice(from).some((message) => message.type === 'pong')) {
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
    },
    close: () => socket.close(),
  };
}

describe('market-data', () => {
  describe('GET /candles con las velas de los ticks', () => {
    const minute = 60_000;
    const start = 30_000_000 * minute;
    const tickAt = (last: number, ts: number) =>
      ({ symbol: 'BTCUSD', bid: last - 1, ask: last + 1, last, ts }) satisfies Tick;

    it('el historial de Binance pisa las velas en vivo del mismo minuto, sin repetir, y siembra la vela en curso', async () => {
      app = await buildApp();
      app.publishTick(tickAt(100, start + 30_000));
      app.publishTick(tickAt(110, start + minute + 1_000));
      const binance = (index: number, open: number) => ({
        symbol: 'BTCUSD' as const,
        interval: '1m' as const,
        openTime: start + index * minute,
        open,
        high: open + 5,
        low: open - 5,
        close: open,
        volume: 3,
      });

      await app.applyHistory([binance(-1, 90), binance(0, 95)], binance(1, 108));
      expect(await app.lastClosedOpenTime('BTCUSD', '1m')).toBe(start);

      const response = await app.server.inject({
        method: 'GET',
        url: '/candles?symbol=BTCUSD&interval=1m',
      });
      const { candles } = candlesResponseSchema.parse(response.json());
      expect(candles.map((c) => [(c.openTime - start) / minute, c.open, c.volume])).toEqual([
        [-1, 90, 3],
        [0, 95, 3],
        [1, 108, 3],
      ]);
      expect(candles.at(-1)).toMatchObject({ high: 113, low: 103, close: 110 });
    });

    it('el historial de 1m de una reconexión completa la vela de 1h que cerró el feed (paso 3)', async () => {
      app = await buildApp();
      const hour = 60 * minute;
      const historyMinute = (index: number, high: number, close: number) => ({
        symbol: 'BTCUSD' as const,
        interval: '1m' as const,
        openTime: start + index * minute,
        open: 100,
        high,
        low: 100,
        close,
        volume: 4,
      });
      app.publishTick(tickAt(100, start + 1_000));
      // El feed se cae y vuelve a las hh:03: ese tick cierra la vela de 1h solo con lo visto.
      app.publishTick(tickAt(120, start + hour + 3 * minute + 1_000));

      await app.applyHistory([historyMinute(1, 130, 125), historyMinute(59, 150, 140)], undefined);

      const response = await app.server.inject({
        method: 'GET',
        url: '/candles?symbol=BTCUSD&interval=1h',
      });
      const { candles } = candlesResponseSchema.parse(response.json());
      expect(candles).toEqual([
        {
          symbol: 'BTCUSD',
          interval: '1h',
          openTime: start,
          open: 100,
          high: 150,
          low: 100,
          close: 140,
          // La suma de los dos minutos que llegaron de Binance.
          volume: 8,
        },
        expect.objectContaining({ openTime: start + hour, open: 120, close: 120 }),
      ]);
    });

    it('devuelve las velas terminadas y la vela en curso al final', async () => {
      app = await buildApp();
      app.publishTick(tickAt(100, start + 1_000));
      app.publishTick(tickAt(105, start + 30_000));
      app.publishTick(tickAt(110, start + minute + 1_000));
      app.publishTick(tickAt(120, start + 2 * minute + 1_000));

      const response = await app.server.inject({
        method: 'GET',
        url: '/candles?symbol=BTCUSD&interval=1m',
      });
      expect(response.statusCode).toBe(200);
      const { candles } = candlesResponseSchema.parse(response.json());
      expect(candles.map((c) => [c.openTime - start, c.open, c.high, c.close])).toEqual([
        [0, 100, 105, 105],
        [minute, 110, 110, 110],
        [2 * minute, 120, 120, 120],
      ]);
    });

    it.each([
      ['rechaza la promesa', () => Promise.reject(new Error('almacén caído'))],
      [
        'lanza sin devolver la promesa',
        () => {
          throw new Error('almacén caído');
        },
      ],
    ])('si el almacén %s, el tick igual llega a los clientes', async (_, addClosed) => {
      const failingStore: CandleStore = { addClosed, query: () => Promise.resolve([]) };
      app = await buildApp({ candleStore: failingStore });
      const client = await connect(app);
      client.send({ type: 'subscribe', symbols: ['BTCUSD'] });
      await client.waitFor(2);

      app.publishTick(tickAt(100, start + 1_000));
      app.publishTick(tickAt(110, start + minute + 1_000));
      await client.waitFor(4);
      expect(client.messages.slice(2)).toMatchObject([
        { type: 'tick', data: { last: 100 } },
        { type: 'tick', data: { last: 110 } },
      ]);
      client.close();
    });
  });

  it('GET /summary sale de las mismas velas de 15 min que GET /candles', async () => {
    app = await buildApp();
    const quarter = CANDLE_INTERVAL_MS['15m'];
    const open = Math.floor(Date.now() / quarter) * quarter;
    const tick = (last: number, ts: number): Tick => ({
      symbol: 'BTCUSD',
      bid: last - 1,
      ask: last + 1,
      last,
      ts,
    });
    app.publishTick(tick(100, open - quarter + 1_000));
    app.publishTick(tick(130, open - quarter + 2_000));
    app.publishTick(tick(120, open + 1_000));

    const get = async (url: string) => (await app!.server.inject({ method: 'GET', url })).json();
    const { candles } = candlesResponseSchema.parse(
      await get('/candles?symbol=BTCUSD&interval=15m'),
    );
    const { symbols } = marketSummaryResponseSchema.parse(await get('/summary'));

    expect(symbols).toEqual([
      {
        symbol: 'BTCUSD',
        open24h: 100,
        high24h: 130,
        low24h: 100,
        volumeUsd24h: 0,
        closes: candles.map((candle) => candle.close),
      },
    ]);
  });

  it('GET /health cumple el contrato', async () => {
    app = await buildApp();
    const response = await app.server.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);
    expect(healthResponseSchema.parse(response.json()).service).toBe('market-data');
  });

  describe('GET /health por feed', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    /** `BTCUSD` es de spot y `XAUUSD` de futuros. */
    const publish = (target: MarketDataApp, ...symbols: InstrumentSymbol[]) => {
      for (const symbol of symbols) {
        target.publishTick({ symbol, bid: 99, ask: 101, last: 100, ts: 60_000 });
      }
    };
    const health = async (target: MarketDataApp) => {
      const response = await target.server.inject({ method: 'GET', url: '/health' });
      expect(response.statusCode).toBe(200);
      return healthResponseSchema.parse(response.json());
    };
    const bothUp = { feed: 'up', feed_spot: 'up', feed_futures: 'up' };

    it('sin precios está degradado y con spot y futuros dice ok', async () => {
      app = await buildApp();
      expect(await health(app)).toMatchObject({
        status: 'degraded',
        checks: { feed: 'down', feed_spot: 'down', feed_futures: 'down' },
      });
      publish(app, 'BTCUSD', 'XAUUSD');
      expect(await health(app)).toMatchObject({ status: 'ok', checks: bothUp });
    });

    it.each([
      { cae: 'futuros', llega: 'BTCUSD', feed_spot: 'up', feed_futures: 'down' },
      { cae: 'spot', llega: 'XAUUSD', feed_spot: 'down', feed_futures: 'up' },
    ] as const)('si cae solo $cae lo dice y queda degradado', async (caso) => {
      app = await buildApp();
      publish(app, caso.llega);
      expect(await health(app)).toMatchObject({
        status: 'degraded',
        checks: { feed: 'up', feed_spot: caso.feed_spot, feed_futures: caso.feed_futures },
      });
    });

    it('un feed que pasa 10 s sin precios cae, y vuelve con el siguiente', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(1_000_000);
      app = await buildApp();
      publish(app, 'BTCUSD', 'XAUUSD');
      vi.setSystemTime(1_009_999);
      expect(await health(app)).toMatchObject({ status: 'ok', checks: bothUp });

      vi.setSystemTime(1_010_000);
      publish(app, 'BTCUSD');
      expect(await health(app)).toMatchObject({
        status: 'degraded',
        checks: { feed: 'up', feed_spot: 'up', feed_futures: 'down' },
      });

      publish(app, 'XAUUSD');
      expect(await health(app)).toMatchObject({ status: 'ok', checks: bothUp });
    });

    it('otro chequeo caído degrada aunque haya precios', async () => {
      app = await buildApp({ checks: { redis: () => Promise.resolve(false) } });
      publish(app, 'BTCUSD', 'XAUUSD');
      expect(await health(app)).toMatchObject({
        status: 'degraded',
        checks: { ...bothUp, redis: 'down' },
      });
    });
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

  describe('candleSymbols en subscribe (contrato 2.1)', () => {
    type Client = Awaited<ReturnType<typeof connect>>;

    /** Publica un tick de cada símbolo y devuelve de cuáles llegaron ticks y de cuáles velas. */
    async function publishAll(client: Client, symbols: InstrumentSymbol[]) {
      await client.sync();
      const from = client.messages.length;
      for (const symbol of symbols) {
        app?.publishTick({ symbol, bid: 99, ask: 101, last: 100, ts: 60_000 });
      }
      await client.sync();
      const received = client.messages.slice(from);
      const symbolsOf = (type: 'tick' | 'candle') =>
        received.flatMap((message) => (message.type === type ? [message.data.symbol] : []));
      return { ticks: symbolsOf('tick'), candles: symbolsOf('candle') };
    }

    it('con candleSymbols llegan velas solo de esos símbolos y ticks de todos', async () => {
      app = await buildApp();
      const client = await connect(app);

      client.send({
        type: 'subscribe',
        symbols: ['BTCUSD', 'ETHUSD', 'AAPL'],
        candleInterval: '1m',
        candleSymbols: ['BTCUSD'],
      });
      const received = await publishAll(client, ['BTCUSD', 'ETHUSD', 'AAPL']);
      expect(received).toEqual({ ticks: ['BTCUSD', 'ETHUSD', 'AAPL'], candles: ['BTCUSD'] });
      client.close();
    });

    it('sin candleSymbols llegan velas de todos, también de un símbolo sumado después', async () => {
      app = await buildApp();
      const client = await connect(app);

      client.send({ type: 'subscribe', symbols: ['BTCUSD'], candleInterval: '1m' });
      client.send({ type: 'subscribe', symbols: ['ETHUSD'] });
      const received = await publishAll(client, ['BTCUSD', 'ETHUSD']);
      expect(received.candles).toEqual(['BTCUSD', 'ETHUSD']);
      client.close();
    });

    it('un subscribe sin candleInterval no cambia la lista de velas', async () => {
      app = await buildApp();
      const client = await connect(app);

      client.send({
        type: 'subscribe',
        symbols: ['BTCUSD'],
        candleInterval: '1m',
        candleSymbols: ['BTCUSD'],
      });
      client.send({ type: 'subscribe', symbols: ['ETHUSD'] });
      const received = await publishAll(client, ['BTCUSD', 'ETHUSD']);
      expect(received).toEqual({ ticks: ['BTCUSD', 'ETHUSD'], candles: ['BTCUSD'] });
      client.close();
    });

    it('otro subscribe con candleInterval y sin candleSymbols vuelve a todos', async () => {
      app = await buildApp();
      const client = await connect(app);

      client.send({
        type: 'subscribe',
        symbols: ['BTCUSD', 'ETHUSD'],
        candleInterval: '1m',
        candleSymbols: ['BTCUSD'],
      });
      client.send({ type: 'subscribe', symbols: ['BTCUSD'], candleInterval: '5m' });
      const received = await publishAll(client, ['BTCUSD', 'ETHUSD']);
      expect(received.candles).toEqual(['BTCUSD', 'ETHUSD']);
      client.close();
    });

    it('unsubscribe quita el símbolo de candleSymbols y no vuelve sin candleInterval', async () => {
      app = await buildApp();
      const client = await connect(app);

      client.send({
        type: 'subscribe',
        symbols: ['BTCUSD', 'ETHUSD'],
        candleInterval: '1m',
        candleSymbols: ['BTCUSD', 'ETHUSD'],
      });
      client.send({ type: 'unsubscribe', symbols: ['ETHUSD'] });
      client.send({ type: 'subscribe', symbols: ['ETHUSD'] });
      const received = await publishAll(client, ['BTCUSD', 'ETHUSD']);
      expect(received).toEqual({ ticks: ['BTCUSD', 'ETHUSD'], candles: ['BTCUSD'] });
      client.close();
    });

    it('si candleSymbols queda vacía no llegan velas hasta otro subscribe con candleInterval (A11.1)', async () => {
      app = await buildApp();
      const client = await connect(app);

      client.send({
        type: 'subscribe',
        symbols: ['BTCUSD', 'ETHUSD'],
        candleInterval: '1m',
        candleSymbols: ['BTCUSD'],
      });
      client.send({ type: 'unsubscribe', symbols: ['BTCUSD'] });
      client.send({ type: 'subscribe', symbols: ['BTCUSD'] });
      expect(await publishAll(client, ['BTCUSD', 'ETHUSD'])).toEqual({
        ticks: ['BTCUSD', 'ETHUSD'],
        candles: [],
      });

      client.send({ type: 'subscribe', symbols: ['ETHUSD'], candleInterval: '1m' });
      expect((await publishAll(client, ['BTCUSD', 'ETHUSD'])).candles).toEqual([
        'BTCUSD',
        'ETHUSD',
      ]);
      client.close();
    });

    it('rechaza candleSymbols sin candleInterval o con un símbolo fuera de symbols', async () => {
      app = await buildApp();
      const client = await connect(app);

      client.send({ type: 'subscribe', symbols: ['BTCUSD'], candleSymbols: ['BTCUSD'] });
      client.send({
        type: 'subscribe',
        symbols: ['BTCUSD'],
        candleInterval: '1m',
        candleSymbols: ['ETHUSD'],
      });
      await client.waitFor(2);
      expect(client.messages).toMatchObject([
        { type: 'error', code: 'invalid_message' },
        { type: 'error', code: 'invalid_message' },
      ]);
      client.close();
    });
  });

  describe('volumen de los klines (stream de Binance)', () => {
    const minute = 60_000;
    const start = 30_000_000 * minute;
    const tickAt = (last: number, ts: number) =>
      ({ symbol: 'BTCUSD', bid: last - 1, ask: last + 1, last, ts }) satisfies Tick;
    const kline = (openTime: number, volume: number) => ({
      symbol: 'BTCUSD' as const,
      interval: '1m' as const,
      openTime,
      open: 100,
      high: 120,
      low: 90,
      close: 110,
      volume,
    });

    /** Binance venía cerrando los minutos; un cliente suscrito a las velas de `interval`. */
    async function subscribed(interval: '1m' | '5m') {
      app = await buildApp();
      app.publishKline(kline(start - minute, 1), true);
      const client = await connect(app);
      client.send({ type: 'subscribe', symbols: ['BTCUSD'], candleInterval: interval });
      await client.sync();
      const from = client.messages.length;
      /** Lo que llegó desde la suscripción: `tick`, o la vela como [minuto, volumen]. */
      const received = async () => {
        await client.sync();
        return client.messages
          .slice(from)
          .flatMap((message): Array<'tick' | [number, number]> =>
            message.type === 'tick'
              ? ['tick']
              : message.type === 'candle'
                ? [[(message.data.openTime - start) / minute, message.data.volume]]
                : [],
          );
      };
      return { server: app, client, received };
    }

    it('la vela nueva espera el cierre de la anterior y llega después de ella; el precio no', async () => {
      const { server, client, received } = await subscribed('1m');
      server.publishTick(tickAt(100, start + 10_000));
      server.publishKline(kline(start, 0), false);
      server.publishTick(tickAt(110, start + minute + 200));
      expect(await received()).toEqual(['tick', [0, 0], 'tick']);

      server.publishKline(kline(start, 9), true);
      server.publishTick(tickAt(111, start + minute + 900));
      expect(await received()).toEqual(['tick', [0, 0], 'tick', [0, 9], [1, 0], 'tick', [1, 0]]);

      const response = await server.server.inject({
        method: 'GET',
        url: '/candles?symbol=BTCUSD&interval=1m',
      });
      const { candles } = candlesResponseSchema.parse(response.json());
      expect(candles.map((c) => [(c.openTime - start) / minute, c.close, c.volume])).toEqual([
        [-1, 110, 1],
        [0, 100, 9],
        [1, 111, 0],
      ]);
      client.close();
    });

    it('si el cierre no llega, la vela nueva sale a los 3 s', async () => {
      const { server, client, received } = await subscribed('1m');
      server.publishTick(tickAt(100, start + 10_000));
      server.publishKline(kline(start, 0), false);
      server.publishTick(tickAt(110, start + minute + 2_999));
      server.publishTick(tickAt(120, start + minute + 3_000));

      expect(await received()).toEqual(['tick', [0, 0], 'tick', 'tick', [1, 0]]);
      client.close();
    });

    it('si el cierre llega después de la vela nueva, la anterior ya no se envía', async () => {
      const { server, client, received } = await subscribed('1m');
      server.publishTick(tickAt(100, start + 10_000));
      server.publishKline(kline(start, 0), false);
      server.publishTick(tickAt(110, start + minute + 3_000));
      server.publishKline(kline(start, 9), true);

      expect(await received()).toEqual(['tick', [0, 0], 'tick', [1, 0]]);
      client.close();
    });

    it('una vela mayor que sigue en su período no se retiene', async () => {
      const { server, client, received } = await subscribed('5m');
      server.publishTick(tickAt(100, start + 10_000));
      server.publishKline(kline(start, 0), false);
      server.publishTick(tickAt(110, start + minute + 200));

      expect(await received()).toEqual(['tick', [0, 0], 'tick', [0, 0]]);
      client.close();
    });

    it('completa con Binance el volumen de una vela mayor sin todos sus minutos', async () => {
      const fetchCandle = vi.fn(({ openTime }: { openTime: number }) =>
        Promise.resolve({ ...kline(openTime, 77), interval: '5m' as const }),
      );
      app = await buildApp({ fetchCandle, confirmDelayMs: 1 });
      // Arrancó en el minuto 3: a la vela de 5m le faltan los tres primeros.
      app.publishTick(tickAt(100, start + 3 * minute + 1_000));
      app.publishKline(kline(start + 3 * minute, 1), true);
      app.publishKline(kline(start + 4 * minute, 1), true);
      app.publishTick(tickAt(101, start + 5 * minute + 100));

      const stored = async () => {
        const response = await app!.server.inject({
          method: 'GET',
          url: `/candles?symbol=BTCUSD&interval=5m&to=${start}`,
        });
        return candlesResponseSchema.parse(response.json()).candles;
      };
      await vi.waitFor(async () =>
        expect(await stored()).toMatchObject([{ open: 100, volume: 77 }]),
      );
      expect(fetchCandle).toHaveBeenCalledWith({
        symbol: 'BTCUSD',
        interval: '5m',
        openTime: start,
      });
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

  describe('ping del protocolo cada 30 s', () => {
    let silent: Socket | undefined;

    // Solo `setInterval` es simulado: la red y los demás temporizadores son los de verdad.
    beforeEach(() => void vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }));
    afterEach(() => {
      silent?.destroy();
      vi.useRealTimers();
    });

    /** Abre el WebSocket a mano y después no contesta nada, como quien perdió la red. */
    async function connectSilent(target: MarketDataApp): Promise<Socket> {
      const address = new URL(await target.server.listen({ host: '127.0.0.1', port: 0 }));
      const socket = tcpConnect(Number(address.port), address.hostname);
      socket.on('error', () => {});
      const request = [
        `GET ${WS_MARKET_PATH} HTTP/1.1`,
        `Host: ${address.host}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        'Sec-WebSocket-Version: 13',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
      ];
      socket.write(`${request.join('\r\n')}\r\n\r\n`);
      const [reply] = (await once(socket, 'data')) as [Buffer];
      expect(reply.toString()).toMatch(/^HTTP\/1\.1 101 /);
      return socket;
    }

    it('corta a quien no contesta, en el ciclo siguiente al ping', async () => {
      app = await buildApp();
      silent = await connectSilent(app);
      expect(app.clientCount()).toBe(1);

      const received = once(silent, 'data');
      vi.advanceTimersByTime(30_000);
      expect((await received)[0]).toEqual(Buffer.from([0x89, 0x00])); // un `ping` vacío
      expect(app.clientCount()).toBe(1);

      const closed = once(silent, 'close');
      vi.advanceTimersByTime(30_000);
      await closed;
      await vi.waitFor(() => expect(app!.clientCount()).toBe(0));
    });

    it('no corta a quien contesta: sigue conectado y recibiendo precios', async () => {
      app = await buildApp();
      const client = await connect(app);
      client.send({ type: 'subscribe', symbols: ['BTCUSD'] });
      await client.sync();

      for (let cycle = 0; cycle < 3; cycle += 1) {
        vi.advanceTimersByTime(30_000);
        // Dos idas y vueltas: al terminar, el servidor ya recibió el `pong` del protocolo.
        await client.sync();
        await client.sync();
      }
      app.publishTick({ symbol: 'BTCUSD', bid: 99, ask: 101, last: 100, ts: Date.now() });
      await client.sync();

      expect(app.clientCount()).toBe(1);
      expect(client.messages.map((message) => message.type)).toContain('tick');
      client.close();
    });
  });
});
