import {
  CANDLE_INTERVAL_MS,
  type Candle,
  type CandleInterval,
  type InstrumentSymbol,
} from '@coin/shared';
import { describe, expect, it } from 'vitest';
import type { Queryable } from '../candles/pg-candle-store.js';
import { BinanceHttpError, type KlinesRequest } from './binance-klines.js';
import { repairCandles, type RepairOptions } from './candle-repair.js';

/** 2027-01-15 00:00 UTC: inicio de una vela en los seis intervalos. */
const DAY = Date.UTC(2027, 0, 15);
const MINUTE = CANDLE_INTERVAL_MS['1m'];
/** El minuto `i` desde `DAY`. */
const at = (i: number) => DAY + i * MINUTE;

/** La vela como la da Binance. */
function kline(openTime: number, overrides: Partial<Candle> = {}): Candle {
  return {
    symbol: 'BTCUSD',
    interval: '1m',
    openTime,
    open: 100,
    high: 110,
    low: 90,
    close: 105,
    volume: 7.5,
    ...overrides,
  };
}

/** La vela como está guardada: OHLC del punto medio, distinto del de Binance. */
function stored(openTime: number, volume: number, symbol: InstrumentSymbol = 'BTCUSD') {
  return { symbol, interval: '1m' as CandleInterval, openTime, volume };
}

const MIDPOINT = { open: '101.00', high: '108.00', low: '95.00', close: '102.00' };

/** Base simulada: aplica el upsert como Postgres (si la vela existe, solo cambia el volumen). */
function fakeDb(rows: ReturnType<typeof stored>[]) {
  const key = (symbol: string, interval: string, openTime: number) =>
    `${symbol}|${interval}|${openTime}`;
  const table = new Map(
    rows.map((row) => [
      key(row.symbol, row.interval, row.openTime),
      { ...MIDPOINT, ...row, volume: String(row.volume) },
    ]),
  );
  const writes: unknown[][][] = [];
  const db: Queryable = {
    query: async (sql, params) => {
      if (sql.trim().startsWith('SELECT')) {
        const [symbol, interval] = params as [string, string];
        return {
          rows: [...table.values()]
            .filter((row) => row.symbol === symbol && row.interval === interval)
            .sort((a, b) => a.openTime - b.openTime)
            .map((row) => ({ ...row, open_time: new Date(row.openTime) })),
        };
      }
      const [symbols, intervals, times, open, high, low, close, volume] = params as unknown[][];
      writes.push(params as unknown[][]);
      times!.forEach((time, i) => {
        const symbol = symbols![i] as InstrumentSymbol;
        const interval = intervals![i] as CandleInterval;
        const openTime = (time as Date).getTime();
        const k = key(symbol, interval, openTime);
        const existing = table.get(k);
        table.set(
          k,
          existing
            ? { ...existing, volume: String(volume![i]) }
            : {
                symbol,
                interval,
                openTime,
                open: String(open![i]),
                high: String(high![i]),
                low: String(low![i]),
                close: String(close![i]),
                volume: String(volume![i]),
              },
        );
      });
      return { rows: [] };
    },
  };
  const row = (openTime: number, symbol = 'BTCUSD') => table.get(key(symbol, '1m', openTime));
  return { db, table, writes, row };
}

/** Binance simulado: devuelve desde `startTime`, como mucho `limit`, solo velas terminadas. */
function fakeBinance(candles: Candle[], now: number) {
  const requests: KlinesRequest[] = [];
  const fetch = async (request: KlinesRequest) => {
    requests.push(request);
    const closed = candles
      .filter(
        (candle) =>
          candle.symbol === request.symbol &&
          candle.interval === request.interval &&
          candle.openTime >= request.startTime! &&
          candle.openTime + CANDLE_INTERVAL_MS[candle.interval] <= now,
      )
      .slice(0, request.limit);
    return { closed, rejected: 0 };
  };
  return { client: { fetch }, requests };
}

const minutes = (count: number, overrides: Partial<Candle> = {}) =>
  Array.from({ length: count }, (_, i) => kline(at(i), overrides));

function repair(options: Partial<RepairOptions> & Pick<RepairOptions, 'db' | 'client'>) {
  return repairCandles({
    symbols: ['BTCUSD'],
    intervals: ['1m'],
    now: () => at(7) + 30_000,
    sleep: async () => undefined,
    ...options,
  });
}

describe('repairCandles', () => {
  it('agrega las velas que faltan, hasta la última terminada', async () => {
    const { db, row } = fakeDb([stored(at(0), 1), stored(at(1), 1), stored(at(4), 1)]);
    const { client } = fakeBinance(minutes(10), at(7) + 30_000);

    const report = await repair({ db, client });

    expect(report.added['1m']).toBe(4);
    expect(report.fixed['1m']).toBe(0);
    expect(row(at(2))).toMatchObject({ open: '100', close: '105', volume: '7.5' });
    expect(row(at(6))).toBeDefined();
    // La 7 sigue en curso.
    expect(row(at(7))).toBeUndefined();
  });

  it('pone el volumen de Binance en las velas en 0, sin tocar su OHLC', async () => {
    const { db, row, writes } = fakeDb([stored(at(0), 0), stored(at(1), 0), stored(at(2), 3)]);
    // En el minuto 1 Binance también dice 0: no hubo operaciones y no hay nada que corregir.
    const binance = [kline(at(0)), kline(at(1), { volume: 0 }), kline(at(2), { volume: 9 })];
    const { client } = fakeBinance(binance, at(3) + 30_000);

    const report = await repair({ db, client, now: () => at(3) + 30_000 });

    expect(report.fixed['1m']).toBe(1);
    expect(report.added['1m']).toBe(0);
    expect(row(at(0))).toMatchObject({ ...MIDPOINT, volume: '7.5' });
    expect(row(at(1))?.volume).toBe('0');
    // Con volumen ya guardado no se toca, aunque Binance diga otro.
    expect(row(at(2))?.volume).toBe('3');
    // Se escribe una sola vela, con el OHLC tal como estaba.
    expect(writes).toEqual([
      [['BTCUSD'], ['1m'], [new Date(at(0))], ['101.00'], ['108.00'], ['95.00'], ['102.00'], [7.5]],
    ]);
  });

  it('se puede repetir: la segunda pasada no cambia nada', async () => {
    const { db, writes } = fakeDb([stored(at(0), 0), stored(at(3), 1)]);
    const { client } = fakeBinance(minutes(7), at(7) + 30_000);

    await repair({ db, client });
    const written = writes.length;
    const again = await repair({ db, client });

    expect(again.added['1m']).toBe(0);
    expect(again.fixed['1m']).toBe(0);
    expect(writes).toHaveLength(written);
  });

  it('pide por páginas de 1000 cuando hay más que reparar', async () => {
    const now = at(2501) + 30_000;
    const { db } = fakeDb([stored(at(0), 1), stored(at(2500), 1)]);
    const { client, requests } = fakeBinance(minutes(2502), now);

    const report = await repair({ db, client, now: () => now });

    expect(report.added['1m']).toBe(2499);
    expect(requests.map(({ startTime, limit }) => [startTime, limit])).toEqual([
      [at(1), 1000],
      [at(1001), 1000],
      [at(2001), 499],
    ]);
  });

  it('no inventa lo que Binance no entrega: lo cuenta y lo deja igual', async () => {
    const { db, row } = fakeDb([stored(at(0), 1), stored(at(6), 0)]);
    const binance = [kline(at(1)), kline(at(4))];
    const { client } = fakeBinance(binance, at(7) + 30_000);

    const report = await repair({ db, client });

    // Faltaban 1–5 y el 6 estaba en 0; Binance solo tiene la 1 y la 4.
    expect(report.added['1m']).toBe(2);
    expect(report.unavailable).toBe(4);
    expect(row(at(2))).toBeUndefined();
    expect(row(at(6))?.volume).toBe('0');
  });

  it('una serie sin velas guardadas no pide nada', async () => {
    const { db } = fakeDb([]);
    const { client, requests } = fakeBinance(minutes(5), at(7) + 30_000);

    await repair({ db, client });

    expect(requests).toEqual([]);
  });

  it('tras un 429 espera Retry-After y repite el pedido', async () => {
    const { db } = fakeDb([stored(at(0), 0)]);
    const binance = fakeBinance(minutes(7), at(7) + 30_000);
    const waits: number[] = [];
    let limited = false;
    const client = {
      fetch: async (request: KlinesRequest) => {
        if (!limited) {
          limited = true;
          throw new BinanceHttpError(429, 7_000, 'límite');
        }
        return binance.client.fetch(request);
      },
    };

    const report = await repair({ db, client, sleep: async (ms) => void waits.push(ms) });

    expect(waits).toEqual([7_000]);
    expect(report.failed).toBe(0);
    expect(report.added['1m']).toBe(6);
  });

  it('si el límite agota los intentos, la serie siguiente espera antes de pedir', async () => {
    const { db } = fakeDb([stored(at(0), 0), stored(at(0), 0, 'ETHUSD')]);
    const binance = fakeBinance(minutes(7, { symbol: 'ETHUSD' }), at(7) + 30_000);
    let clock = at(7) + 30_000;
    const waits: number[] = [];
    const client = {
      fetch: async (request: KlinesRequest) => {
        if (request.symbol === 'BTCUSD') throw new BinanceHttpError(429, 7_000, 'límite');
        return binance.client.fetch(request);
      },
    };

    const report = await repair({
      db,
      client,
      symbols: ['BTCUSD', 'ETHUSD'],
      maxAttempts: 2,
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
    });

    // Antes del segundo intento de BTCUSD y antes del primer pedido de ETHUSD.
    expect(waits).toEqual([7_000, 7_000]);
    expect(report.failed).toBe(1);
    expect(report.added['1m']).toBe(6);
  });

  it('avisa de las klines que no cumplen el contrato', async () => {
    const { db } = fakeDb([stored(at(0), 0)]);
    const binance = fakeBinance(minutes(7), at(7) + 30_000);
    const messages: string[] = [];
    const client = {
      fetch: async (request: KlinesRequest) => ({
        ...(await binance.client.fetch(request)),
        rejected: 2,
      }),
    };

    await repair({ db, client, log: (message) => messages.push(message) });

    expect(messages).toContain('BTCUSD 1m: 2 klines descartadas por no cumplir el contrato');
  });

  it('una serie que falla no frena las demás', async () => {
    const { db } = fakeDb([stored(at(0), 0), stored(at(0), 0, 'ETHUSD')]);
    const binance = fakeBinance(minutes(7, { symbol: 'ETHUSD' }), at(7) + 30_000);
    const messages: string[] = [];
    const client = {
      fetch: async (request: KlinesRequest) => {
        if (request.symbol === 'BTCUSD') throw new BinanceHttpError(400, undefined, 'mal pedido');
        return binance.client.fetch(request);
      },
    };

    const report = await repair({
      db,
      client,
      symbols: ['BTCUSD', 'ETHUSD'],
      log: (message) => messages.push(message),
    });

    expect(report.failed).toBe(1);
    expect(report.added['1m']).toBe(6);
    expect(report.fixed['1m']).toBe(1);
    expect(messages[0]).toContain('BTCUSD 1m: no se pudo reparar');
  });

  it('cerca del límite de peso espera al minuto siguiente antes de pedir más', async () => {
    const { db } = fakeDb([stored(at(0), 0), stored(at(0), 0, 'ETHUSD')]);
    const binance = fakeBinance(minutes(7), at(7) + 30_000);
    const waits: number[] = [];
    const client = {
      fetch: async (request: KlinesRequest) => ({
        ...(await binance.client.fetch(request)),
        usedWeight: 1_300,
      }),
    };

    await repair({
      db,
      client,
      symbols: ['BTCUSD', 'ETHUSD'],
      sleep: async (ms) => void waits.push(ms),
    });

    // Van 30 s del minuto: antes del segundo pedido espera lo que queda y un segundo más.
    expect(waits).toEqual([31_000]);
  });
});
