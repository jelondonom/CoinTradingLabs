import {
  CANDLES_MAX_LIMIT,
  CANDLE_INTERVALS,
  CANDLE_INTERVAL_MS,
  SYMBOLS,
  type Candle,
  type CandleInterval,
  type InstrumentSymbol,
} from '@coin/shared';
import { describe, expect, it } from 'vitest';
import { BinanceHttpError, type KlinesRequest, type KlinesResult } from './binance-klines.js';
import { HistoryBackfill, type HistoryTarget } from './backfill.js';

const minute = CANDLE_INTERVAL_MS['1m'];
const hour = CANDLE_INTERVAL_MS['1h'];
const start = 30_000_000 * minute;

function candle(symbol: InstrumentSymbol, interval: CandleInterval, openTime: number): Candle {
  return { symbol, interval, openTime, open: 100, high: 101, low: 99, close: 100, volume: 1 };
}

/** Reloj falso: `sleep` lo adelanta y registra cuánto se esperó. */
function fakeClock(initial = start + 10 * minute) {
  let now = initial;
  const sleeps: number[] = [];
  return {
    now: () => now,
    sleep: (ms: number) => {
      sleeps.push(ms);
      now += ms;
      return Promise.resolve();
    },
    sleeps,
  };
}

/** Destino en memoria que registra lo aplicado. */
function memoryTarget(last: Partial<Record<string, number>> = {}) {
  const applied: { closed: readonly Candle[]; current: Candle | undefined }[] = [];
  const target: HistoryTarget = {
    applyHistory: (closed, current) => {
      applied.push({ closed, current });
      return Promise.resolve();
    },
    lastClosedOpenTime: (symbol, interval) => Promise.resolve(last[`${symbol}|${interval}`]),
  };
  return { target, applied };
}

/** Cliente que responde una vela terminada y una en curso por pedido. */
function okClient(requests: KlinesRequest[] = []) {
  return {
    requests,
    fetch: (request: KlinesRequest): Promise<KlinesResult> => {
      requests.push(request);
      return Promise.resolve({
        closed: [candle(request.symbol, request.interval, start)],
        current: candle(request.symbol, request.interval, start + minute),
        rejected: 0,
        usedWeight: requests.length,
      });
    },
  };
}

describe('HistoryBackfill', () => {
  it('sin velas guardadas pide las últimas 1000 de los 31 símbolos y 6 intervalos', async () => {
    const clock = fakeClock();
    const client = okClient();
    const { target, applied } = memoryTarget();
    const backfill = new HistoryBackfill({ client, target, ...clock });

    const report = await backfill.run();

    expect(client.requests).toHaveLength(SYMBOLS.length * CANDLE_INTERVALS.length);
    expect(
      client.requests.every((r) => r.limit === CANDLES_MAX_LIMIT && r.startTime === undefined),
    ).toBe(true);
    expect(applied).toHaveLength(186);
    expect(applied[0]?.current?.openTime).toBe(start + minute);
    expect(report).toMatchObject({ series: 186, failed: 0, candles: 186, usedWeight: 186 });
  });

  it('al reconectar pide solo 1m desde la última; una mayor sin velas se pide entera (paso 3)', async () => {
    const clock = fakeClock(start + 10 * minute + 5_000);
    const client = okClient();
    const { target } = memoryTarget({ 'BTCUSD|1m': start, 'BTCUSD|1h': start - hour });
    const backfill = new HistoryBackfill({
      client,
      target,
      symbols: ['BTCUSD'],
      intervals: ['1m', '1h', '4h'],
      ...clock,
    });
    // La primera corrida del proceso pide todo (paso 4b); la reconexión es la segunda.
    await backfill.run();
    client.requests.length = 0;

    const report = await backfill.run();

    expect(client.requests).toEqual([
      { symbol: 'BTCUSD', interval: '1m', startTime: start, limit: 12 },
      { symbol: 'BTCUSD', interval: '4h', limit: CANDLES_MAX_LIMIT },
    ]);
    expect(report).toMatchObject({ series: 3, skipped: 1, failed: 0 });
  });

  it('si no puede leer el almacén (base caída), repite el relleno hasta poder', async () => {
    const clock = fakeClock(start + 10 * minute + 5_000);
    const client = okClient();
    let down = true;
    const target: HistoryTarget = {
      applyHistory: () => Promise.resolve(),
      lastClosedOpenTime: () => {
        if (down) {
          down = false;
          return Promise.reject(new Error('connect ECONNREFUSED'));
        }
        return Promise.resolve(start);
      },
    };
    const backfill = new HistoryBackfill({
      client,
      target,
      symbols: ['BTCUSD'],
      intervals: ['1m'],
      storeRetryMs: 30_000,
      ...clock,
    });

    backfill.schedule();
    await backfill.idle();

    expect(clock.sleeps).toEqual([30_000]);
    expect(client.requests).toEqual([
      { symbol: 'BTCUSD', interval: '1m', startTime: start, limit: 12 },
    ]);
  });

  it('tras un reinicio con velas guardadas, la primera corrida pide los 6 intervalos desde su última (paso 4b)', async () => {
    const clock = fakeClock(start + 10 * minute + 5_000);
    const client = okClient();
    const { target } = memoryTarget({
      'BTCUSD|1m': start,
      'BTCUSD|1h': start - hour,
      'BTCUSD|1d': start - 24 * hour,
    });
    const backfill = new HistoryBackfill({
      client,
      target,
      symbols: ['BTCUSD'],
      intervals: ['1m', '1h', '1d'],
      ...clock,
    });

    const report = await backfill.run();

    expect(client.requests).toEqual([
      { symbol: 'BTCUSD', interval: '1m', startTime: start, limit: 12 },
      { symbol: 'BTCUSD', interval: '1h', startTime: start - hour, limit: 3 },
      { symbol: 'BTCUSD', interval: '1d', startTime: start - 24 * hour, limit: 3 },
    ]);
    expect(report).toMatchObject({ series: 3, skipped: 0, failed: 0 });
  });

  it('tras una caída de más de 1000 minutos pide también las mayores, desde su última vela (P2)', async () => {
    const clock = fakeClock(start + 10 * minute + 5_000);
    const client = okClient();
    const { target } = memoryTarget({
      'BTCUSD|1m': start - 2000 * minute,
      'BTCUSD|1h': start - 5 * hour,
      'BTCUSD|1d': start - 2000 * 24 * hour,
    });
    const backfill = new HistoryBackfill({
      client,
      target,
      symbols: ['BTCUSD'],
      intervals: ['1m', '1h', '1d'],
      ...clock,
    });

    const report = await backfill.run();

    expect(client.requests).toEqual([
      { symbol: 'BTCUSD', interval: '1m', limit: CANDLES_MAX_LIMIT },
      { symbol: 'BTCUSD', interval: '1h', startTime: start - 5 * hour, limit: 7 },
      { symbol: 'BTCUSD', interval: '1d', limit: CANDLES_MAX_LIMIT },
    ]);
    expect(report.skipped).toBe(0);
  });

  it('decide qué pedir antes de pedir: el historial de 1m de esta corrida no cambia la decisión', async () => {
    const clock = fakeClock(start + 10 * minute + 5_000);
    const client = okClient();
    const stored: Partial<Record<string, number>> = {
      'BTCUSD|1m': start - 2000 * minute,
      'BTCUSD|1h': start - 5 * hour,
    };
    const target: HistoryTarget = {
      // Cada vela guardada mueve la última: si la decisión se tomara después, 1h no se pediría.
      applyHistory: (closed) => {
        for (const c of closed) stored[`${c.symbol}|${c.interval}`] = start + 9 * minute;
        return Promise.resolve();
      },
      lastClosedOpenTime: (symbol, interval) => Promise.resolve(stored[`${symbol}|${interval}`]),
    };
    const backfill = new HistoryBackfill({
      client,
      target,
      symbols: ['BTCUSD'],
      intervals: ['1m', '1h'],
      concurrency: 1,
      ...clock,
    });

    await backfill.run();
    expect(client.requests.map((r) => r.interval)).toEqual(['1m', '1h']);
  });

  it('nunca tiene más de 4 pedidos a la vez', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const client = {
      fetch: async (request: KlinesRequest): Promise<KlinesResult> => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 1));
        inFlight -= 1;
        return { closed: [candle(request.symbol, request.interval, start)], rejected: 0 };
      },
    };
    const backfill = new HistoryBackfill({
      client,
      target: memoryTarget().target,
      symbols: SYMBOLS.slice(0, 5),
      ...fakeClock(),
    });

    await backfill.run();
    expect(maxInFlight).toBe(4);
  });

  it('ante un 429 espera el Retry-After, frena a todas las series y reintenta', async () => {
    const clock = fakeClock();
    const requests: KlinesRequest[] = [];
    let failedOnce = false;
    const client = {
      fetch: (request: KlinesRequest): Promise<KlinesResult> => {
        requests.push(request);
        if (!failedOnce) {
          failedOnce = true;
          return Promise.reject(new BinanceHttpError(429, 3_000, 'demasiados pedidos'));
        }
        return Promise.resolve({ closed: [], rejected: 0 });
      },
    };
    const backfill = new HistoryBackfill({
      client,
      target: memoryTarget().target,
      symbols: ['BTCUSD'],
      intervals: ['1m'],
      ...clock,
    });

    const report = await backfill.run();
    expect(clock.sleeps).toEqual([3_000]);
    expect(requests).toHaveLength(2);
    expect(report.failed).toBe(0);
  });

  it('tras una espera, el reintento pide hasta la vela en curso de ese momento', async () => {
    const clock = fakeClock(start + 10 * minute + 5_000);
    const requests: KlinesRequest[] = [];
    const client = {
      fetch: (request: KlinesRequest): Promise<KlinesResult> => {
        requests.push(request);
        if (requests.length === 1) {
          return Promise.reject(new BinanceHttpError(429, 120_000, 'demasiados pedidos'));
        }
        return Promise.resolve({ closed: [], rejected: 0 });
      },
    };
    const backfill = new HistoryBackfill({
      client,
      target: memoryTarget({ 'BTCUSD|1m': start }).target,
      symbols: ['BTCUSD'],
      intervals: ['1m'],
      ...clock,
    });

    await backfill.run();
    expect(requests.map((r) => [r.startTime, r.limit])).toEqual([
      [start, 12],
      [start, 14],
    ]);
  });

  it('un 400 no se reintenta y una serie caída no frena a las demás', async () => {
    const clock = fakeClock();
    const requests: KlinesRequest[] = [];
    const client = {
      fetch: (request: KlinesRequest): Promise<KlinesResult> => {
        requests.push(request);
        if (request.symbol === 'AAPL') {
          return Promise.reject(new BinanceHttpError(400, undefined, 'símbolo inválido'));
        }
        if (request.symbol === 'ETHUSD') return Promise.reject(new Error('red caída'));
        return Promise.resolve({
          closed: [candle(request.symbol, request.interval, start)],
          rejected: 0,
        });
      },
    };
    const { target, applied } = memoryTarget();
    const backfill = new HistoryBackfill({
      client,
      target,
      symbols: ['AAPL', 'ETHUSD', 'BTCUSD'],
      intervals: ['1m'],
      ...clock,
    });

    const report = await backfill.run();
    expect(requests.filter((r) => r.symbol === 'AAPL')).toHaveLength(1);
    expect(requests.filter((r) => r.symbol === 'ETHUSD')).toHaveLength(4);
    expect(clock.sleeps).toEqual([1_000, 2_000, 4_000]);
    expect(applied.map((a) => a.closed[0]?.symbol)).toEqual(['BTCUSD']);
    expect(report).toMatchObject({ series: 3, failed: 2, candles: 1 });
  });

  it('si no puede leer la última vela guardada, esa serie falla y las demás siguen', async () => {
    const client = okClient();
    const { target, applied } = memoryTarget();
    const backfill = new HistoryBackfill({
      client,
      target: {
        ...target,
        lastClosedOpenTime: (symbol, interval) =>
          symbol === 'AAPL'
            ? Promise.reject(new Error('base caída'))
            : target.lastClosedOpenTime(symbol, interval),
      },
      symbols: ['AAPL', 'BTCUSD'],
      intervals: ['1m'],
      ...fakeClock(),
    });

    const report = await backfill.run();
    expect(client.requests.map((r) => r.symbol)).toEqual(['BTCUSD']);
    expect(applied).toHaveLength(1);
    expect(report).toMatchObject({ series: 2, failed: 1 });
  });

  it('un error dentro del relleno programado se registra y no queda una promesa rechazada', async () => {
    const warnings: string[] = [];
    const backfill = new HistoryBackfill({
      client: okClient(),
      target: memoryTarget().target,
      logger: {
        info: () => {
          throw new Error('logger roto');
        },
        warn: (_details, message) => warnings.push(message),
      },
      symbols: ['BTCUSD'],
      intervals: ['1m'],
      ...fakeClock(),
    });

    backfill.schedule();
    await expect(backfill.idle()).resolves.toBeUndefined();
    expect(warnings).toEqual(['binance: el relleno del historial falló']);
  });

  it('tras un corte del stream de velas repone los 6 intervalos desde entonces, las de 1m primero', async () => {
    const clock = fakeClock(start + 10 * minute + 5_000);
    const client = okClient();
    // Lo guardado llega hasta hace un minuto, pero el stream se cortó en el minuto 3.
    const { target } = memoryTarget({
      'BTCUSD|1m': start + 9 * minute,
      'BTCUSD|5m': start + 5 * minute,
      'BTCUSD|1h': start - hour,
      'ETHUSD|1m': start + 9 * minute,
    });
    const backfill = new HistoryBackfill({
      client,
      target,
      symbols: ['BTCUSD', 'ETHUSD'],
      intervals: ['1m', '5m', '1h'],
      concurrency: 1,
      ...clock,
    });
    await backfill.run();
    client.requests.length = 0;

    backfill.schedule({ since: start + 3 * minute });
    await backfill.idle();

    expect(client.requests.map((r) => [r.symbol, r.interval, r.startTime])).toEqual([
      ['BTCUSD', '1m', start + 3 * minute],
      ['ETHUSD', '1m', start + 3 * minute],
      // 10:00 es el inicio de la vela de 5m que contiene el minuto 3.
      ['BTCUSD', '5m', start],
      ['BTCUSD', '1h', start - hour],
      ['ETHUSD', '5m', undefined],
      ['ETHUSD', '1h', undefined],
    ]);
    // El siguiente relleno vuelve a ser el de siempre.
    client.requests.length = 0;
    backfill.schedule();
    await backfill.idle();
    expect(client.requests.map((r) => r.interval)).toEqual(['1m', '1m', '5m', '1h']);
  });

  it('si Binance falla al reponer un corte, el siguiente relleno vuelve a pedir ese tramo', async () => {
    const clock = fakeClock(start + 10 * minute + 5_000);
    const requests: KlinesRequest[] = [];
    let down = false;
    const client = {
      fetch: (request: KlinesRequest): Promise<KlinesResult> => {
        if (down) return Promise.reject(new BinanceHttpError(400, undefined, 'sin red'));
        requests.push(request);
        return Promise.resolve({ closed: [], rejected: 0 });
      },
    };
    const backfill = new HistoryBackfill({
      client,
      target: memoryTarget({ 'BTCUSD|1m': start + 9 * minute }).target,
      symbols: ['BTCUSD'],
      intervals: ['1m'],
      ...clock,
    });

    down = true;
    backfill.schedule({ since: start + 2 * minute });
    await backfill.idle();
    down = false;
    backfill.schedule();
    await backfill.idle();
    backfill.schedule();
    await backfill.idle();

    expect(requests.map((r) => r.startTime)).toEqual([start + 2 * minute, start + 9 * minute]);
  });

  it('el relleno de un corte de velas sale al cerrar el minuto; los del mismo minuto van juntos', async () => {
    const clock = fakeClock(start + 10 * minute + 5_000);
    const client = okClient();
    const waits: number[] = [];
    let release: () => void = () => undefined;
    const backfill = new HistoryBackfill({
      client,
      target: memoryTarget({ 'BTCUSD|1m': start + 9 * minute }).target,
      symbols: ['BTCUSD'],
      intervals: ['1m'],
      now: clock.now,
      sleep: (ms) => {
        waits.push(ms);
        return new Promise((resolve) => (release = resolve));
      },
    });

    const done = backfill.scheduleGap(start + 8 * minute);
    void backfill.scheduleGap(start + 4 * minute);
    expect(client.requests).toEqual([]);
    release();
    await done;

    // 55 s hasta el cambio de minuto, más el margen con el que REST da la vela por cerrada.
    expect(waits).toEqual([61_000]);
    expect(client.requests.map((r) => r.startTime)).toEqual([start + 4 * minute]);
  });

  it('dos cortes mientras corre: se repone desde el más antiguo', async () => {
    const clock = fakeClock(start + 10 * minute + 5_000);
    const client = okClient();
    const backfill = new HistoryBackfill({
      client,
      target: memoryTarget({ 'BTCUSD|1m': start + 9 * minute }).target,
      symbols: ['BTCUSD'],
      intervals: ['1m'],
      ...clock,
    });

    backfill.schedule();
    backfill.schedule({ since: start + 2 * minute });
    backfill.schedule({ since: start + 6 * minute });
    await backfill.idle();

    expect(client.requests.map((r) => r.startTime)).toEqual([
      start + 9 * minute,
      start + 2 * minute,
    ]);
  });

  it('schedule junta los pedidos que llegan mientras corre en uno solo más', async () => {
    const client = okClient();
    const backfill = new HistoryBackfill({
      client,
      target: memoryTarget().target,
      symbols: ['BTCUSD'],
      intervals: ['1m'],
      ...fakeClock(),
    });

    backfill.schedule();
    backfill.schedule();
    backfill.schedule();
    await backfill.idle();
    expect(client.requests).toHaveLength(2);

    backfill.schedule();
    await backfill.idle();
    expect(client.requests).toHaveLength(3);
  });
});
