import { createServer, type AddressInfo, type Socket } from 'node:net';
import { CANDLE_INTERVAL_MS, candleSchema } from '@coin/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  BinanceHttpError,
  BinanceKlinesClient,
  CLOCK_SKEW_MS,
  parseKlines,
} from './binance-klines.js';

const minute = CANDLE_INTERVAL_MS['1m'];
const start = 30_000_000 * minute;
const now = start + 2 * minute + 30_000;

/** Fila con la forma real de Binance (12 campos), como la de `/api/v3/klines`. */
function row(index: number, prices = ['100.123', '101.5', '99.25', '100.5'], volume = '12.5') {
  const openTime = start + index * minute;
  return [openTime, ...prices, volume, openTime + minute - 1, '1250', 42, '6', '600', '0'];
}

function jsonResponse(body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

describe('parseKlines', () => {
  it('separa las velas terminadas de la vela en curso y redondea a pricePrecision', () => {
    const result = parseKlines('BTCUSD', '1m', [row(0), row(1), row(2)], now);

    expect(result.closed.map((c) => c.openTime)).toEqual([start, start + minute]);
    expect(result.closed[0]).toEqual({
      symbol: 'BTCUSD',
      interval: '1m',
      openTime: start,
      open: 100.12,
      high: 101.5,
      low: 99.25,
      close: 100.5,
      volume: 12.5,
    });
    expect(result.current).toMatchObject({ openTime: start + 2 * minute, volume: 12.5 });
    expect(result.rejected).toBe(0);
    for (const candle of [...result.closed, result.current]) {
      expect(candleSchema.safeParse(candle).success).toBe(true);
    }
  });

  it('solo la última fila puede ser la vela en curso', () => {
    const result = parseKlines('BTCUSD', '1m', [row(0), row(1)], start);
    expect(result.closed.map((c) => c.openTime)).toEqual([start]);
    expect(result.current?.openTime).toBe(start + minute);
  });

  it('con el reloj local adelantado, la última fila recién cerrada sigue siendo la vela en curso', () => {
    // closeTime de la fila 1 = start + 2 min - 1; el reloj local va casi CLOCK_SKEW_MS adelante.
    const justClosed = start + 2 * minute - 1 + CLOCK_SKEW_MS - 1;
    const result = parseKlines('BTCUSD', '1m', [row(0), row(1)], justClosed);
    expect(result.closed.map((c) => c.openTime)).toEqual([start]);
    expect(result.current?.openTime).toBe(start + minute);
  });

  it('una última fila ya cerrada es una vela terminada', () => {
    const result = parseKlines('BTCUSD', '1m', [row(0), row(1)], start + 10 * minute);
    expect(result.closed).toHaveLength(2);
    expect(result.current).toBeUndefined();
  });

  it('descarta filas fuera de formato, desalineadas o que no cumplen el contrato de vela', () => {
    const misaligned = row(1);
    misaligned[0] = start + minute + 1;
    const rows = [
      row(0),
      ['no', 'es', 'kline'],
      misaligned,
      row(2, ['100', '99', '101', '100']), // high menor que low
      row(3, ['0', '0', '0', '0']), // precio no positivo
      { openTime: start },
    ];
    const result = parseKlines('BTCUSD', '1m', rows, start + 10 * minute);
    expect(result.closed.map((c) => c.openTime)).toEqual([start]);
    expect(result.rejected).toBe(5);
  });
});

describe('BinanceKlinesClient', () => {
  const options = {
    spotUrl: 'https://spot.example/',
    futuresUrl: 'https://futures.example',
    now: () => now,
  };

  it('pide al mercado de cada símbolo con sus parámetros y lee el peso usado', async () => {
    const fetchMock = vi.fn((_input: string | URL | Request, _init?: RequestInit) =>
      Promise.resolve(jsonResponse([row(0), row(1)], { 'x-mbx-used-weight-1m': '7' })),
    );
    const client = new BinanceKlinesClient({ ...options, fetch: fetchMock });

    const spot = await client.fetch({ symbol: 'BTCUSD', interval: '1m', limit: 1000 });
    await client.fetch({ symbol: 'WTIUSD', interval: '4h', startTime: start, limit: 3 });

    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      'https://spot.example/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=1000',
      `https://futures.example/fapi/v1/klines?symbol=CLUSDT&interval=4h&limit=3&startTime=${start}`,
    ]);
    expect(spot.usedWeight).toBe(7);
    expect(spot.closed).toHaveLength(2);
  });

  it('un error HTTP lanza BinanceHttpError con Retry-After en milisegundos y suelta el cuerpo', async () => {
    const response = new Response('{}', { status: 429, headers: { 'retry-after': '3' } });
    const fetchMock = vi.fn(() => Promise.resolve(response));
    const client = new BinanceKlinesClient({ ...options, fetch: fetchMock });

    const error = await client
      .fetch({ symbol: 'AAPL', interval: '1d', limit: 10 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BinanceHttpError);
    expect(error).toMatchObject({ status: 429, retryAfterMs: 3000 });
    expect(response.bodyUsed).toBe(true);
  });

  it('fetchClosed trae la vela terminada de ese openTime, y nada si sigue en curso', async () => {
    const urls: string[] = [];
    const client = new BinanceKlinesClient({
      spotUrl: 'https://spot.test',
      futuresUrl: 'https://futures.test',
      fetch: (url) => {
        urls.push(String(url));
        return Promise.resolve(jsonResponse([row(1)]));
      },
      now: () => now,
    });

    await expect(client.fetchClosed('BTCUSD', '1m', start + minute)).resolves.toMatchObject({
      openTime: start + minute,
      volume: 12.5,
    });
    expect(urls[0]).toContain(`startTime=${start + minute}`);
    expect(urls[0]).toContain('limit=1');
    // La fila de `now` es la que está en curso; y otra vela no sirve.
    await expect(client.fetchClosed('BTCUSD', '1m', start)).resolves.toBeUndefined();
  });

  it('una respuesta que no es una lista es un error', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse({ code: -1121 })));
    const client = new BinanceKlinesClient({ ...options, fetch: fetchMock });

    await expect(client.fetch({ symbol: 'AAPL', interval: '1d', limit: 10 })).rejects.toThrow(
      /fuera de formato/,
    );
  });
});

describe('BinanceKlinesClient contra un servidor que acepta y nunca contesta (DEF-008)', () => {
  it('el pedido falla al pasar su tope', async () => {
    // Que Node suelte la conexión abortada depende de su versión: no se prueba aquí.
    const accepted: Socket[] = [];
    const server = createServer((socket) => {
      accepted.push(socket);
      socket.on('error', () => undefined);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const client = new BinanceKlinesClient({
      spotUrl: url,
      futuresUrl: url,
      requestTimeoutMs: 200,
    });
    try {
      const startedAt = Date.now();
      await expect(client.fetch({ symbol: 'BTCUSD', interval: '1m', limit: 2 })).rejects.toThrow(
        /aborted|timeout/i,
      );
      expect(Date.now() - startedAt).toBeLessThan(2_000);
      expect(accepted.length).toBeGreaterThanOrEqual(1);
    } finally {
      for (const socket of accepted) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
