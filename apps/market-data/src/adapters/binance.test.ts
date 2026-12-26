import { createServer, type AddressInfo, type Socket } from 'node:net';
import { SYMBOLS, type Tick } from '@coin/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../env.js';
import {
  FUTURES_KLINE,
  FUTURES_MESSAGES,
  SPOT_KLINE,
  SPOT_MESSAGES,
} from '../normalizer/binance.fixtures.js';
import { BinanceFeedAdapter, type SocketLike } from './binance.js';
import type { FeedStatus } from './feed-adapter.js';

class FakeSocket implements SocketLike {
  closed = false;
  private readonly listeners = new Map<string, Array<(event: { data: unknown }) => void>>();

  constructor(readonly url: string) {}

  addEventListener(type: string, listener: (event: { data: unknown }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  close(): void {
    this.closed = true;
  }
  emit(type: 'open' | 'close' | 'error' | 'message', data?: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener({ data });
  }
}

function setup(
  overrides: {
    symbols?: readonly Tick['symbol'][];
    connectTimeoutMs?: number;
    klines?: boolean;
    futuresUrl?: string;
  } = {},
) {
  const sockets: FakeSocket[] = [];
  const ticks: Tick[] = [];
  const statuses: FeedStatus[] = [];
  const warnings: Array<{ details: object; message: string }> = [];
  const feed = new BinanceFeedAdapter({
    spotUrl: 'wss://spot.test/',
    futuresUrl: 'wss://futures.test',
    random: () => 1,
    logger: {
      info: () => undefined,
      warn: (details, message) => warnings.push({ details, message }),
    },
    createSocket: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    ...overrides,
  });
  const handlers = {
    onTick: (tick: Tick) => ticks.push(tick),
    onStatus: (status: FeedStatus) => statuses.push(status),
  };
  const socketAt = (index: number): FakeSocket => {
    const socket = sockets[index];
    if (!socket) throw new Error(`no existe el socket ${index}`);
    return socket;
  };
  return { feed, handlers, sockets, socketAt, ticks, statuses, warnings };
}

describe('BinanceFeedAdapter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_794_847_990_000);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('se declara real', () => {
    const { feed } = setup();
    expect(feed.name).toBe('binance');
    expect(feed.simulated).toBe(false);
  });

  it('abre una sola conexión por mercado con los streams pedidos', async () => {
    const { feed, handlers, sockets } = setup({
      symbols: ['BTCUSD', 'ETHUSD', 'EURUSD', 'AAPL', 'NVDA', 'XAUUSD'],
    });
    await feed.start(handlers);
    expect(sockets.map((socket) => socket.url)).toEqual([
      'wss://spot.test/stream?streams=btcusdt@bookTicker/ethusdt@bookTicker/eurusdt@bookTicker',
      'wss://futures.test/public/stream?streams=aaplusdt@bookTicker/nvdausdt@bookTicker/xauusdt@bookTicker',
    ]);
    await feed.stop();
  });

  it('con la URL por defecto, futuros no vuelve a la ruta antigua sin /public', async () => {
    const { binanceFuturesWsUrl } = loadEnv({});
    const { feed, handlers, sockets } = setup({ klines: true, futuresUrl: binanceFuturesWsUrl });
    await feed.start(handlers);
    const paths = sockets
      .map((socket) => new URL(socket.url))
      .filter((url) => url.host === 'fstream.binance.com')
      .map((url) => url.pathname);
    expect(paths).toEqual(['/public/stream', '/market/stream']);
    await feed.stop();
  });

  it('con el catálogo completo usa dos conexiones y un stream por símbolo', async () => {
    const { feed, handlers, sockets } = setup();
    await feed.start(handlers);
    expect(sockets).toHaveLength(2);
    const streams = sockets.flatMap((socket) => socket.url.split('streams=')[1]?.split('/') ?? []);
    expect(streams).toHaveLength(SYMBOLS.length);
    expect(new Set(streams).size).toBe(SYMBOLS.length);
    await feed.stop();
  });

  it('no abre conexión a un mercado sin símbolos', async () => {
    const { feed, handlers, sockets } = setup({ symbols: ['BTCUSD'] });
    await feed.start(handlers);
    expect(sockets.map((socket) => socket.url)).toEqual([
      'wss://spot.test/stream?streams=btcusdt@bookTicker',
    ]);
    await feed.stop();
  });

  it('avisa conectado solo cuando todos los mercados están arriba', async () => {
    const { feed, handlers, socketAt, statuses } = setup();
    await feed.start(handlers);
    socketAt(0).emit('open');
    expect(statuses).toEqual([]);
    socketAt(1).emit('open');
    expect(statuses).toEqual(['connected']);
    await feed.stop();
    expect(statuses).toEqual(['connected', 'disconnected']);
  });

  it('entrega ticks normalizados de los mensajes reales grabados', async () => {
    const { feed, handlers, socketAt, ticks } = setup();
    await feed.start(handlers);
    socketAt(0).emit('open');
    socketAt(1).emit('open');
    for (const raw of SPOT_MESSAGES) socketAt(0).emit('message', raw);
    for (const raw of FUTURES_MESSAGES) socketAt(1).emit('message', raw);

    expect(ticks.map((tick) => tick.symbol)).toEqual([
      'BTCUSD',
      'ETHUSD',
      'EURUSD',
      'XAUUSD',
      'NVDA',
      'AAPL',
    ]);
    expect(ticks[0]).toMatchObject({ bid: 64651.84, ask: 64651.85, ts: 1_794_847_990_000 });
    expect(ticks[3]).toMatchObject({ bid: 3863.01, ask: 3863.02, ts: 1_794_847_990_000 });
    await feed.stop();
  });

  it('descarta y registra los mensajes que no cumplen el contrato', async () => {
    const { feed, handlers, socketAt, ticks, warnings } = setup();
    await feed.start(handlers);
    socketAt(0).emit('open');
    socketAt(0).emit('message', 'basura');
    socketAt(0).emit('message', new ArrayBuffer(4));
    socketAt(0).emit('message', FUTURES_MESSAGES[0]);

    expect(ticks).toHaveLength(0);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.details).toMatchObject({ market: 'spot', reason: 'invalid_json' });
    await feed.stop();
  });

  it('reconecta con espera creciente y vuelve a 1 s tras conectar', async () => {
    const { feed, handlers, sockets, socketAt, statuses } = setup();
    await feed.start(handlers);
    socketAt(0).emit('open');
    socketAt(1).emit('open');

    socketAt(0).emit('close');
    expect(statuses).toEqual(['connected', 'disconnected']);
    vi.advanceTimersByTime(999);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);

    socketAt(2).emit('error');
    vi.advanceTimersByTime(1999);
    expect(sockets).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(4);

    socketAt(3).emit('open');
    expect(statuses).toEqual(['connected', 'disconnected', 'connected']);
    socketAt(3).emit('close');
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(5);
    await feed.stop();
  });

  it('la espera de reconexión no pasa de 30 s', async () => {
    // Sin límite de conexión en la ventana: aquí se mide solo la espera entre intentos.
    const { feed, handlers, sockets, socketAt } = setup({
      symbols: ['BTCUSD'],
      connectTimeoutMs: 60_000,
    });
    await feed.start(handlers);
    for (let i = 0; i < 10; i += 1) {
      socketAt(i).emit('close');
      vi.advanceTimersByTime(30_000);
      expect(sockets).toHaveLength(i + 2);
    }
    await feed.stop();
  });

  it('reconecta un mercado que se queda en silencio', async () => {
    const { feed, handlers, sockets, socketAt, statuses, warnings } = setup({
      symbols: ['BTCUSD'],
    });
    await feed.start(handlers);
    socketAt(0).emit('open');
    socketAt(0).emit('message', SPOT_MESSAGES[0]);

    vi.advanceTimersByTime(36_000);
    expect(socketAt(0).closed).toBe(true);
    expect(statuses).toEqual(['connected', 'disconnected']);
    expect(warnings.at(-1)?.details).toMatchObject({ cause: 'sin mensajes' });
    expect(sockets).toHaveLength(2);
    await feed.stop();
  });

  it('corta una conexión que no abre en 10 s y reintenta (DEF-008)', async () => {
    const { feed, handlers, sockets, socketAt, statuses, warnings } = setup({
      symbols: ['BTCUSD'],
    });
    await feed.start(handlers);

    vi.advanceTimersByTime(9_999);
    expect(socketAt(0).closed).toBe(false);
    vi.advanceTimersByTime(1);
    expect(socketAt(0).closed).toBe(true);
    expect(warnings.at(-1)).toMatchObject({
      message: 'binance: mercado caído, se reintenta',
      details: { cause: 'sin respuesta al conectar', attempt: 1, delayMs: 1_000 },
    });
    expect(statuses).toEqual([]);

    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
    // Un evento tardío del socket cortado no cuenta.
    socketAt(0).emit('open');
    expect(statuses).toEqual([]);
    socketAt(1).emit('open');
    expect(statuses).toEqual(['connected']);
    await feed.stop();
  });

  it('una conexión que abre a tiempo no se corta', async () => {
    const { feed, handlers, sockets, socketAt, warnings } = setup({ symbols: ['BTCUSD'] });
    await feed.start(handlers);
    vi.advanceTimersByTime(9_000);
    socketAt(0).emit('open');
    socketAt(0).emit('message', SPOT_MESSAGES[0]);

    vi.advanceTimersByTime(20_000);
    expect(socketAt(0).closed).toBe(false);
    expect(sockets).toHaveLength(1);
    expect(warnings).toEqual([]);
    await feed.stop();
  });

  it('stop mientras conecta no deja temporizadores', async () => {
    const { feed, handlers, sockets, socketAt } = setup();
    await feed.start(handlers);
    await feed.stop();

    expect(socketAt(0).closed).toBe(true);
    expect(socketAt(1).closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(2);
  });

  it('ignora eventos de un socket ya reemplazado', async () => {
    const { feed, handlers, sockets, socketAt, ticks } = setup({ symbols: ['BTCUSD'] });
    await feed.start(handlers);
    socketAt(0).emit('open');
    socketAt(0).emit('close');
    vi.advanceTimersByTime(1000);
    socketAt(1).emit('open');

    socketAt(0).emit('message', SPOT_MESSAGES[0]);
    socketAt(0).emit('close');
    // Menos que el tiempo de silencio, para aislar el efecto del socket viejo.
    vi.advanceTimersByTime(20_000);
    expect(ticks).toHaveLength(0);
    expect(sockets).toHaveLength(2);
    await feed.stop();
  });

  it('tras stop cierra los sockets y no reconecta', async () => {
    const { feed, handlers, sockets, socketAt } = setup();
    await feed.start(handlers);
    socketAt(0).emit('open');
    socketAt(1).emit('close');
    await feed.stop();

    expect(socketAt(0).closed).toBe(true);
    vi.advanceTimersByTime(120_000);
    expect(sockets).toHaveLength(2);
  });

  it('rechaza un segundo start sin stop', async () => {
    const { feed, handlers } = setup();
    await feed.start(handlers);
    await expect(feed.start(handlers)).rejects.toThrow('ya está iniciado');
    await feed.stop();
  });

  describe('con klines de 1m', () => {
    const minute = 60_000;

    function setupKlines(symbols: readonly Tick['symbol'][] = ['BTCUSD', 'XAUUSD']) {
      const context = setup({ symbols, klines: true });
      const klines: Array<{ symbol: string; openTime: number; final: boolean }> = [];
      const gaps: number[] = [];
      const handlers = {
        ...context.handlers,
        onKline: (candle: { symbol: string; openTime: number }, final: boolean) =>
          klines.push({ symbol: candle.symbol, openTime: candle.openTime, final }),
        onKlineGap: (since: number) => gaps.push(since),
      };
      return { ...context, handlers, klines, gaps };
    }

    it('spot los suma a su conexión; futuros abre una tercera por /market', async () => {
      const { feed, handlers, sockets } = setupKlines();
      await feed.start(handlers);
      expect(sockets.map((socket) => socket.url)).toEqual([
        'wss://spot.test/stream?streams=btcusdt@bookTicker/btcusdt@kline_1m',
        'wss://futures.test/public/stream?streams=xauusdt@bookTicker',
        'wss://futures.test/market/stream?streams=xauusdt@kline_1m',
      ]);
      await feed.stop();
    });

    it('entrega los klines aparte de los ticks, y el estado solo mira los precios', async () => {
      const { feed, handlers, socketAt, klines, ticks, statuses } = setupKlines();
      await feed.start(handlers);
      socketAt(0).emit('open');
      socketAt(1).emit('open');
      expect(statuses).toEqual(['connected']);

      socketAt(2).emit('open');
      socketAt(0).emit('message', SPOT_KLINE);
      socketAt(2).emit('message', FUTURES_KLINE);
      socketAt(2).emit('close');

      expect(klines).toEqual([
        { symbol: 'BTCUSD', openTime: 1_798_101_540_000, final: false },
        { symbol: 'XAUUSD', openTime: 1_798_101_540_000, final: false },
      ]);
      expect(ticks).toEqual([]);
      expect(statuses).toEqual(['connected']);
      await feed.stop();
    });

    it('en la conexión de precios, los klines no tapan el silencio', async () => {
      const { feed, handlers, socketAt, warnings } = setupKlines(['BTCUSD']);
      await feed.start(handlers);
      socketAt(0).emit('open');
      for (let i = 0; i < 8; i += 1) {
        vi.advanceTimersByTime(5_000);
        socketAt(0).emit('message', SPOT_KLINE);
      }

      expect(socketAt(0).closed).toBe(true);
      expect(warnings[0]?.details).toMatchObject({ market: 'spot', cause: 'sin mensajes' });
      await feed.stop();
    });

    it('la conexión de velas aguanta 90 s sin mensajes', async () => {
      const { feed, handlers, socketAt, warnings } = setupKlines(['XAUUSD']);
      await feed.start(handlers);
      socketAt(0).emit('open');
      socketAt(1).emit('open');
      for (let i = 0; i < 17; i += 1) {
        vi.advanceTimersByTime(5_000);
        socketAt(0).emit('message', FUTURES_MESSAGES[0]);
      }
      expect(socketAt(1).closed).toBe(false);

      vi.advanceTimersByTime(10_000);
      expect(socketAt(1).closed).toBe(true);
      expect(warnings[0]?.details).toMatchObject({ channel: 'velas', cause: 'sin mensajes' });
      await feed.stop();
    });

    // El reloj falso arranca en el segundo 10 de este minuto.
    const startMinute = 1_794_847_980_000;

    it('el primer kline pide desde el arranque; tras un corte, desde un minuto antes del último', async () => {
      const { feed, handlers, socketAt, gaps } = setupKlines(['XAUUSD']);
      await feed.start(handlers);
      socketAt(1).emit('open');
      expect(gaps).toEqual([]);
      socketAt(1).emit('message', FUTURES_KLINE);
      expect(gaps).toEqual([startMinute - minute]);

      socketAt(1).emit('close');
      vi.advanceTimersByTime(1_000);
      socketAt(2).emit('open');
      expect(gaps).toHaveLength(1);
      socketAt(2).emit('message', FUTURES_KLINE);
      socketAt(2).emit('message', FUTURES_KLINE);

      expect(gaps).toEqual([startMinute - minute, 1_798_101_540_000 - minute]);
      await feed.stop();
    });

    it('una conexión de velas que abre y se cierra en bucle no lanza rellenos', async () => {
      const { feed, handlers, sockets, gaps } = setupKlines(['XAUUSD']);
      await feed.start(handlers);
      sockets.at(-1)?.emit('open');
      sockets.at(-1)?.emit('message', FUTURES_KLINE);
      for (let i = 0; i < 5; i += 1) {
        sockets.at(-1)?.emit('close');
        vi.advanceTimersByTime(1_000);
        sockets.at(-1)?.emit('open');
      }

      expect(sockets).toHaveLength(7);
      expect(gaps).toHaveLength(1);
      await feed.stop();
    });

    it('sin velas en spot avisa sin cortar los precios, y al volver pide el hueco', async () => {
      const { feed, handlers, socketAt, gaps, warnings } = setupKlines(['BTCUSD']);
      await feed.start(handlers);
      socketAt(0).emit('open');
      for (let i = 0; i < 24; i += 1) {
        vi.advanceTimersByTime(5_000);
        socketAt(0).emit('message', SPOT_MESSAGES[0]);
      }

      expect(socketAt(0).closed).toBe(false);
      expect(warnings.map((warning) => warning.message)).toEqual([
        'binance: la conexión de precios no trae velas',
      ]);
      expect(gaps).toEqual([]);

      socketAt(0).emit('message', SPOT_KLINE);
      socketAt(0).emit('message', SPOT_KLINE);
      expect(gaps).toEqual([startMinute - minute]);
      await feed.stop();
    });
  });
});

describe('BinanceFeedAdapter contra un servidor que acepta y nunca contesta (DEF-008)', () => {
  it('corta cada intento de conexión y reintenta', async () => {
    // Acepta la conexión TCP y nunca responde al upgrade: sin límite propio, `new WebSocket`
    // de Node tarda unos 5 minutos en fallar (medido en el paso 6). Que Node suelte la conexión
    // cortada depende de su versión: no se prueba aquí.
    const accepted: Socket[] = [];
    const server = createServer((socket) => {
      accepted.push(socket);
      socket.on('error', () => undefined);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const warnings: Array<{ details: object; message: string }> = [];
    const feed = new BinanceFeedAdapter({
      spotUrl: url,
      futuresUrl: url,
      symbols: ['BTCUSD'],
      connectTimeoutMs: 200,
      backoffBaseMs: 50,
      random: () => 1,
      logger: {
        info: () => undefined,
        warn: (details, message) => warnings.push({ details, message }),
      },
    });
    try {
      await feed.start({ onTick: () => undefined, onStatus: () => undefined });
      // El segundo corte solo ocurre si hubo un segundo intento.
      await vi.waitFor(() => expect(warnings).toHaveLength(2), { timeout: 3_000 });
      for (const [index, warning] of warnings.entries()) {
        expect(warning).toMatchObject({
          message: 'binance: mercado caído, se reintenta',
          details: { market: 'spot', cause: 'sin respuesta al conectar', attempt: index + 1 },
        });
      }
    } finally {
      await feed.stop();
      for (const socket of accepted) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
