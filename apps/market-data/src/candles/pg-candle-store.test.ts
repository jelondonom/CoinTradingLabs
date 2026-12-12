import { CANDLE_INTERVAL_MS, type Candle } from '@coin/shared';
import { describe, expect, it } from 'vitest';
import {
  PgCandleStore,
  SELECT_CANDLES,
  UPSERT_CANDLES,
  type Queryable,
} from './pg-candle-store.js';

const minute = CANDLE_INTERVAL_MS['1m'];
const T0 = 29_000_000 * minute;

function candle(openTime: number, close = 100, overrides: Partial<Candle> = {}): Candle {
  return {
    symbol: 'BTCUSD',
    interval: '1m',
    openTime,
    open: 100,
    high: Math.max(101, close),
    low: Math.min(99, close),
    close,
    volume: 0,
    ...overrides,
  };
}

type Upsert = { openTimes: number[]; closes: number[] };

/**
 * Base falsa: guarda lo que llega por `UPSERT_CANDLES` y lo devuelve en `SELECT_CANDLES` como lo
 * haría `pg` (NUMERIC como texto, TIMESTAMPTZ como Date). `gate` detiene los INSERT hasta abrirlo.
 */
function fakeDb() {
  const rows = new Map<number, Candle>();
  const upserts: Upsert[] = [];
  let failWith: ((candles: number[]) => unknown) | undefined;
  let gate: Promise<void> | undefined;
  let openGate: () => void = () => {};
  const db: Queryable = {
    query: async (sql, params) => {
      if (sql === UPSERT_CANDLES) {
        const openTimes = (params[2] as Date[]).map((date) => date.getTime());
        if (gate) await gate;
        const error = failWith?.(openTimes);
        if (error) throw error;
        upserts.push({ openTimes, closes: params[6] as number[] });
        openTimes.forEach((openTime, i) =>
          rows.set(openTime, candle(openTime, (params[6] as number[])[i])),
        );
        return { rows: [] };
      }
      expect(sql).toBe(SELECT_CANDLES);
      const [symbol, interval, from, to, limit] = params as [
        string,
        string,
        Date | null,
        Date | null,
        number,
      ];
      const selected = [...rows.values()]
        .filter(
          (c) =>
            c.symbol === symbol &&
            c.interval === interval &&
            (!from || c.openTime >= from.getTime()) &&
            (!to || c.openTime <= to.getTime()),
        )
        .sort((a, b) => b.openTime - a.openTime)
        .slice(0, limit)
        .map((c) => ({
          open_time: new Date(c.openTime),
          open: c.open.toFixed(8),
          high: c.high.toFixed(8),
          low: c.low.toFixed(8),
          close: c.close.toFixed(8),
          volume: c.volume.toFixed(8),
        }));
      return { rows: selected };
    },
  };
  return {
    db,
    rows,
    upserts,
    fail: (fn: typeof failWith) => {
      failWith = fn;
    },
    hold: () => {
      gate = new Promise((resolve) => {
        openGate = () => {
          gate = undefined;
          resolve();
        };
      });
    },
    release: () => openGate(),
  };
}

function setup(options: { maxPending?: number } = {}) {
  const fake = fakeDb();
  const logs: Array<{ level: string; message: string }> = [];
  const sleeps: number[] = [];
  const store = new PgCandleStore({
    db: fake.db,
    logger: {
      error: (_d, message) => logs.push({ level: 'error', message }),
      warn: (_d, message) => logs.push({ level: 'warn', message }),
      info: (_d, message) => logs.push({ level: 'info', message }),
    },
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    ...options,
  });
  return { ...fake, store, logs, sleeps };
}

const query = { symbol: 'BTCUSD', interval: '1m', limit: 1000 } as const;

describe('PgCandleStore (paso 4b)', () => {
  it('guarda por lotes y lee con NUMERIC convertido a número, en orden ascendente', async () => {
    const { store, upserts } = setup();
    await store.addClosed([candle(T0, 100.5), candle(T0 + minute, 101.25)]);
    await store.close();
    expect(upserts).toHaveLength(1);
    expect(await store.query(query)).toEqual([candle(T0, 100.5), candle(T0 + minute, 101.25)]);
  });

  it('una vela recién cerrada se ve en query aunque su INSERT no haya terminado', async () => {
    const { store, hold, release, upserts } = setup();
    hold();
    await store.addClosed([candle(T0, 100)]);
    expect(upserts).toHaveLength(0);
    expect(await store.query(query)).toEqual([candle(T0, 100)]);
    expect(store.pendingCount()).toBe(1);
    release();
    await store.close();
    expect(store.pendingCount()).toBe(0);
    expect(await store.query(query)).toEqual([candle(T0, 100)]);
  });

  it('una vela repetida en espera va una sola vez y queda la última versión', async () => {
    const { store, hold, release, upserts } = setup();
    hold();
    await store.addClosed([candle(T0, 100)]);
    // El primer lote ya salió con la vela; llegan dos versiones más mientras espera.
    await store.addClosed([candle(T0 + minute, 100), candle(T0, 102), candle(T0, 103)]);
    release();
    await store.close();
    expect(upserts.at(-1)).toEqual({ openTimes: [T0 + minute, T0], closes: [100, 103] });
    expect(new Set(upserts.at(-1)?.openTimes).size).toBe(upserts.at(-1)?.openTimes.length);
    expect((await store.query(query)).map((c) => c.close)).toEqual([103, 100]);
  });

  it('una versión que llega durante el INSERT de la anterior no se pierde', async () => {
    const { store, hold, release } = setup();
    hold();
    await store.addClosed([candle(T0, 100)]);
    await store.addClosed([candle(T0, 105)]);
    expect((await store.query(query)).map((c) => c.close)).toEqual([105]);
    release();
    await store.close();
    expect((await store.query(query)).map((c) => c.close)).toEqual([105]);
  });

  it('con la base caída reintenta con espera creciente y registra la caída y la vuelta una vez', async () => {
    const { store, fail, logs, sleeps, upserts } = setup();
    let failures = 3;
    fail(() => (failures-- > 0 ? new Error('connect ECONNREFUSED') : undefined));
    await store.addClosed([candle(T0)]);
    await store.close();
    expect(sleeps).toEqual([1_000, 2_000, 4_000]);
    expect(upserts).toHaveLength(1);
    expect(logs.filter((l) => l.level === 'error')).toHaveLength(1);
    expect(logs.filter((l) => l.message.startsWith('Postgres vuelve'))).toHaveLength(1);
  });

  it('una vela que viola una regla CHECK se registra y se descarta; las demás se guardan', async () => {
    const { store, fail, logs } = setup();
    const bad = T0 + minute;
    fail((openTimes) =>
      openTimes.includes(bad) ? Object.assign(new Error('check'), { code: '23514' }) : undefined,
    );
    await store.addClosed([candle(T0), candle(bad), candle(T0 + 2 * minute)]);
    await store.close();
    expect((await store.query(query)).map((c) => c.openTime)).toEqual([T0, T0 + 2 * minute]);
    expect(logs.filter((l) => l.message.startsWith('vela rechazada'))).toHaveLength(1);
    expect(store.pendingCount()).toBe(0);
  });

  it('un símbolo sin fila en instruments se registra una vez y no consulta vela por vela', async () => {
    const { store, fail, logs, db } = setup();
    const eth = [T0 + minute, T0 + 2 * minute, T0 + 3 * minute];
    let attempts = 0;
    const query = db.query;
    db.query = async (sql, params) => {
      attempts += 1;
      return query(sql, params);
    };
    fail((openTimes) =>
      openTimes.some((t) => eth.includes(t))
        ? Object.assign(new Error('fk'), { code: '23503' })
        : undefined,
    );
    await store.addClosed([candle(T0), ...eth.map((t) => candle(t, 100, { symbol: 'ETHUSD' }))]);
    await store.close();
    // Lote entero (falla), BTCUSD sola (bien) y la primera de ETHUSD (falla): 3 consultas.
    expect(attempts).toBe(3);
    expect(logs.filter((l) => l.level === 'error').map((l) => l.message)).toEqual([
      'símbolo sin fila en instruments (¿falta db:seed?): sus velas se descartan',
    ]);
    expect(store.pendingCount()).toBe(0);
  });

  it('lee el rango y el límite, sumando las velas en espera', async () => {
    const { store, hold, release } = setup();
    await store.addClosed([candle(T0), candle(T0 + minute), candle(T0 + 2 * minute)]);
    await store.idle();
    hold();
    await store.addClosed([candle(T0 + 3 * minute)]);
    const result = await store.query({ ...query, from: T0 + minute, limit: 2 });
    expect(result.map((c) => c.openTime)).toEqual([T0 + 2 * minute, T0 + 3 * minute]);
    const other = await store.query({ ...query, interval: '5m' });
    expect(other).toEqual([]);
    release();
    await store.idle();
    expect(store.pendingCount()).toBe(0);
  });

  it('con demasiadas velas en espera descarta las más viejas y lo registra', async () => {
    const { store, hold, release, logs } = setup({ maxPending: 2 });
    hold();
    await store.addClosed([candle(T0), candle(T0 + minute), candle(T0 + 2 * minute)]);
    expect(store.pendingCount()).toBe(2);
    expect(logs.some((l) => l.message.startsWith('demasiadas velas'))).toBe(true);
    release();
  });
});
