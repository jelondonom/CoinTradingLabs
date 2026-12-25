import {
  CANDLES_MAX_LIMIT,
  CANDLE_INTERVALS,
  CANDLE_INTERVAL_MS,
  SYMBOLS,
  type Candle,
  type CandleInterval,
  type InstrumentSymbol,
} from '@coin/shared';
import { periodStart } from '../candles/derive.js';
import type { Queryable } from '../candles/pg-candle-store.js';
import {
  BinanceHttpError,
  CLOCK_SKEW_MS,
  type KlinesRequest,
  type KlinesResult,
} from './binance-klines.js';

/** La serie entera, en orden. Los `NUMERIC` llegan como texto. */
const SELECT_SERIES = `
SELECT open_time, open, high, low, close, volume
FROM candles
WHERE symbol = $1 AND interval = $2::candle_interval
ORDER BY open_time`;

/**
 * El upsert por lotes de `apps/api/prisma/README.md`, pero si la vela ya existe solo cambia el
 * volumen: su OHLC (el punto medio, en las que se armaron en vivo) no se toca.
 */
const REPAIR_CANDLES = `
INSERT INTO candles (symbol, interval, open_time, open, high, low, close, volume)
SELECT * FROM unnest(
  $1::text[], $2::candle_interval[], $3::timestamptz[],
  $4::numeric[], $5::numeric[], $6::numeric[], $7::numeric[], $8::numeric[]
)
ON CONFLICT (symbol, interval, open_time) DO UPDATE SET volume = EXCLUDED.volume`;

/**
 * Peso usado en el último minuto desde el que se espera al siguiente: la mitad del límite de
 * futuros. El límite es por IP y la comparte el servidor.
 */
const MAX_USED_WEIGHT = 1200;

type StoredRow = {
  open_time: Date;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
};

/** Fila a escribir: con el OHLC ya guardado (texto) o el de Binance (número). */
type RepairRow = {
  openTime: number;
  open: string | number;
  high: string | number;
  low: string | number;
  close: string | number;
  volume: number;
};

export type RepairReport = {
  /** Velas que faltaban y se agregaron. */
  added: Record<CandleInterval, number>;
  /** Velas guardadas con volumen 0 a las que se les puso el de Binance. */
  fixed: Record<CandleInterval, number>;
  /** Huecos y ceros de los que Binance no devuelve una vela válida: quedan como están. */
  unavailable: number;
  /** Series que no se pudieron terminar (Binance o la base). */
  failed: number;
};

export type RepairOptions = {
  db: Queryable;
  client: { fetch(request: KlinesRequest): Promise<KlinesResult> };
  symbols?: readonly InstrumentSymbol[];
  intervals?: readonly CandleInterval[];
  /** Una línea por serie con cambios, fallo o descartes, y por cada espera. */
  log?: (message: string) => void;
  /** Intentos por pedido antes de dar la serie por fallida. */
  maxAttempts?: number;
  /** Inyectables para tests. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

const zeroCounts = () =>
  Object.fromEntries(CANDLE_INTERVALS.map((interval) => [interval, 0])) as Record<
    CandleInterval,
    number
  >;

/**
 * Repara lo que ya está en `candles` con las klines de Binance, serie por serie y de la primera
 * vela guardada a la última terminada: agrega las que faltan y pone el volumen en las que quedaron
 * en 0 (antes del stream `kline_1m`, las velas en vivo se guardaban así). Nunca inventa velas ni
 * borra. Se puede repetir: lo ya reparado no vuelve a cambiar.
 */
export async function repairCandles(options: RepairOptions): Promise<RepairReport> {
  const { db, client } = options;
  const log = options.log ?? (() => undefined);
  const maxAttempts = options.maxAttempts ?? 4;
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const report: RepairReport = {
    added: zeroCounts(),
    fixed: zeroCounts(),
    unavailable: 0,
    failed: 0,
  };

  /**
   * Ningún pedido sale antes de esta hora: la pone un 429 o 418 (también si la serie ya se dio por
   * fallida) o acercarse al límite de peso.
   */
  let pausedUntil = 0;

  /** Un pedido a la vez, con reintentos. */
  async function fetchKlines(request: KlinesRequest): Promise<KlinesResult> {
    for (let attempt = 1; ; attempt++) {
      const pause = pausedUntil - now();
      if (pause > 0) {
        log(`Límite de pedidos de Binance: se espera ${Math.ceil(pause / 1000)} s`);
        await sleep(pause);
      }
      try {
        const result = await client.fetch(request);
        // Hasta el minuto siguiente, que es cuando Binance vuelve a contar.
        if ((result.usedWeight ?? 0) > MAX_USED_WEIGHT) {
          pausedUntil = now() + 61_000 - (now() % 60_000);
        }
        return result;
      } catch (error) {
        const http = error instanceof BinanceHttpError ? error : undefined;
        const limited = http?.status === 429 || http?.status === 418;
        const retryable = !http || limited || http.status >= 500;
        if (limited) pausedUntil = now() + (http.retryAfterMs ?? 60_000);
        if (!retryable || attempt >= maxAttempts) throw error;
        if (!limited) await sleep(http?.retryAfterMs ?? 1_000 * 2 ** (attempt - 1));
      }
    }
  }

  async function write(symbol: InstrumentSymbol, interval: CandleInterval, rows: RepairRow[]) {
    if (rows.length === 0) return;
    await db.query(REPAIR_CANDLES, [
      rows.map(() => symbol),
      rows.map(() => interval),
      rows.map((row) => new Date(row.openTime)),
      rows.map((row) => row.open),
      rows.map((row) => row.high),
      rows.map((row) => row.low),
      rows.map((row) => row.close),
      rows.map((row) => row.volume),
    ]);
  }

  async function repairSeries(symbol: InstrumentSymbol, interval: CandleInterval) {
    const intervalMs = CANDLE_INTERVAL_MS[interval];
    const rows = (await db.query(SELECT_SERIES, [symbol, interval])).rows as StoredRow[];
    const stored = new Map(rows.map((row) => [row.open_time.getTime(), row]));
    const first = rows[0]?.open_time.getTime();
    if (first === undefined) return;

    // La última que ya cerró, con el mismo margen de reloj que usa el cliente de klines.
    const lastClosed = periodStart(interval, now() - CLOCK_SKEW_MS) - intervalMs;
    /** Huecos y velas en 0, en orden. */
    const targets: number[] = [];
    for (let openTime = first; openTime <= lastClosed; openTime += intervalMs) {
      const row = stored.get(openTime);
      if (!row || Number(row.volume) === 0) targets.push(openTime);
    }
    const last = targets.at(-1);
    if (last === undefined) return;

    let added = 0;
    let fixed = 0;
    let next = 0;
    while (next < targets.length) {
      const start = targets[next]!;
      const limit = Math.min(CANDLES_MAX_LIMIT, (last - start) / intervalMs + 1);
      const request = { symbol, interval, startTime: start, limit };
      const { closed, rejected } = await fetchKlines(request);
      if (rejected > 0) {
        log(`${symbol} ${interval}: ${rejected} klines descartadas por no cumplir el contrato`);
      }
      const reached = closed.at(-1)?.openTime;
      // Binance no tiene nada desde `start`: lo que queda no se puede llenar.
      if (reached === undefined) break;

      const found = new Map<number, Candle>(closed.map((candle) => [candle.openTime, candle]));
      const batch: RepairRow[] = [];
      let missing = 0;
      let zeros = 0;
      for (; next < targets.length && targets[next]! <= reached; next++) {
        const openTime = targets[next]!;
        const candle = found.get(openTime);
        const row = stored.get(openTime);
        if (!candle) {
          report.unavailable += 1;
        } else if (!row) {
          batch.push(candle);
          missing += 1;
        } else if (candle.volume > 0) {
          const { open, high, low, close } = row;
          batch.push({ openTime, open, high, low, close, volume: candle.volume });
          zeros += 1;
        }
      }
      await write(symbol, interval, batch);
      added += missing;
      fixed += zeros;
      report.added[interval] += missing;
      report.fixed[interval] += zeros;
    }
    report.unavailable += targets.length - next;
    if (added > 0 || fixed > 0) {
      log(`${symbol} ${interval}: ${added} agregadas, ${fixed} con volumen corregido`);
    }
  }

  for (const symbol of options.symbols ?? SYMBOLS) {
    for (const interval of options.intervals ?? CANDLE_INTERVALS) {
      try {
        await repairSeries(symbol, interval);
      } catch (error) {
        report.failed += 1;
        log(`${symbol} ${interval}: no se pudo reparar: ${String(error)}`);
      }
    }
  }
  return report;
}
