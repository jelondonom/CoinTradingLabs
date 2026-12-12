import type { Candle, CandleInterval, InstrumentSymbol } from '@coin/shared';
import type { CandleQuery, CandleStore } from './candle-store.js';

/** Upsert por lotes: el SQL de `apps/api/prisma/README.md` ("Upsert por lotes"), tal cual. */
export const UPSERT_CANDLES = `
INSERT INTO candles (symbol, interval, open_time, open, high, low, close, volume)
SELECT * FROM unnest(
  $1::text[], $2::candle_interval[], $3::timestamptz[],
  $4::numeric[], $5::numeric[], $6::numeric[], $7::numeric[], $8::numeric[]
)
ON CONFLICT (symbol, interval, open_time) DO UPDATE SET
  open = EXCLUDED.open, high = EXCLUDED.high, low = EXCLUDED.low,
  close = EXCLUDED.close, volume = EXCLUDED.volume`;

/** Las últimas `limit` velas del rango; la llave primaria cubre la consulta. */
export const SELECT_CANDLES = `
SELECT open_time, open, high, low, close, volume
FROM candles
WHERE symbol = $1 AND interval = $2::candle_interval
  AND ($3::timestamptz IS NULL OR open_time >= $3)
  AND ($4::timestamptz IS NULL OR open_time <= $4)
ORDER BY open_time DESC
LIMIT $5`;

type CandleRow = {
  open_time: Date;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
};

export type Queryable = {
  query: (sql: string, params: unknown[]) => Promise<{ rows: unknown[] }>;
};

export type PgCandleStoreLogger = {
  error: (details: object, message: string) => void;
  warn: (details: object, message: string) => void;
  info: (details: object, message: string) => void;
};

export type PgCandleStoreOptions = {
  db: Queryable;
  logger: PgCandleStoreLogger;
  /** Filas por `INSERT`: el historial del arranque son ~186 000 velas. */
  batchSize?: number;
  /** Velas en espera como máximo con la base caída; pasado eso se descartan las más viejas. */
  maxPending?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

/** Errores de datos: reintentar no sirve. CHECK (23514), llave foránea (23503), tipo o valor. */
const DATA_ERROR_CODES = new Set(['23514', '23503', '22003', '22P02', '22007', '22008']);

function isDataError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && DATA_ERROR_CODES.has(code);
}

const candleKey = (symbol: string, interval: string, openTime: number) =>
  `${symbol}|${interval}|${openTime}`;
const keyOf = (candle: Candle) => candleKey(candle.symbol, candle.interval, candle.openTime);

/**
 * Velas terminadas en la tabla `candles` del Backend (D-18), con `pg`. Las escrituras van en una
 * sola cola, en orden de llegada: una vela vieja nunca pisa a una más nueva del mismo minuto.
 * `addClosed` vuelve en el acto; hasta que su `INSERT` termina, la vela queda en espera y
 * `query` la ve igual (sin hueco entre el cierre y el guardado). Con la base caída se reintenta
 * con espera creciente y los precios siguen; una vela que viola una regla se registra y se
 * descarta (regla 5 del README).
 */
export class PgCandleStore implements CandleStore {
  private readonly db: Queryable;
  private readonly logger: PgCandleStoreLogger;
  private readonly batchSize: number;
  private readonly maxPending: number;
  private readonly backoffBaseMs: number;
  private readonly backoffMaxMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  /** En espera, en orden de llegada. Una vela repetida reemplaza a la anterior (queda la última). */
  private readonly pending = new Map<string, Candle>();
  private writing: Promise<void> | undefined;
  private closing = false;
  private failing = false;

  constructor(options: PgCandleStoreOptions) {
    this.db = options.db;
    this.logger = options.logger;
    this.batchSize = options.batchSize ?? 5_000;
    this.maxPending = options.maxPending ?? 400_000;
    this.backoffBaseMs = options.backoffBaseMs ?? 1_000;
    this.backoffMaxMs = options.backoffMaxMs ?? 30_000;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  async addClosed(candles: readonly Candle[]): Promise<void> {
    for (const candle of candles) {
      const key = keyOf(candle);
      // Borrar antes de poner: la vela pasa al final de la cola, después de lo ya pedido.
      this.pending.delete(key);
      this.pending.set(key, candle);
    }
    this.trimPending();
    this.writing ??= this.drain().finally(() => {
      this.writing = undefined;
    });
  }

  async query({ symbol, interval, from, to, limit }: CandleQuery): Promise<Candle[]> {
    const { rows } = await this.db.query(SELECT_CANDLES, [
      symbol,
      interval,
      from === undefined ? null : new Date(from),
      to === undefined ? null : new Date(to),
      limit,
    ]);
    const byTime = new Map<number, Candle>();
    for (const row of rows as CandleRow[]) {
      const candle = fromRow(symbol, interval, row);
      byTime.set(candle.openTime, candle);
    }
    // Las que esperan su `INSERT` mandan: son más nuevas que lo guardado.
    for (const candle of this.pending.values()) {
      if (candle.symbol !== symbol || candle.interval !== interval) continue;
      if (from !== undefined && candle.openTime < from) continue;
      if (to !== undefined && candle.openTime > to) continue;
      byTime.set(candle.openTime, candle);
    }
    return [...byTime.values()].sort((a, b) => a.openTime - b.openTime).slice(-limit);
  }

  /** Se resuelve cuando la cola de escritura queda vacía (o se cierra el almacén). */
  async idle(): Promise<void> {
    while (this.writing) await this.writing;
  }

  /** Velas que todavía esperan su `INSERT`. */
  pendingCount(): number {
    return this.pending.size;
  }

  /**
   * Al cerrar: espera la cola como mucho `timeoutMs` y deja de reintentar. Lo que quede sin
   * guardar lo vuelve a traer el historial de Binance al arrancar.
   */
  async close(timeoutMs = 5_000): Promise<void> {
    const writing = this.writing;
    if (writing) {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      });
      await Promise.race([writing, timeout]);
      clearTimeout(timer);
    }
    this.closing = true;
    if (this.pending.size > 0) {
      this.logger.warn({ pending: this.pending.size }, 'velas sin guardar al cerrar market-data');
    }
  }

  private async drain(): Promise<void> {
    let attempt = 0;
    while (this.pending.size > 0 && !this.closing) {
      const batch = [...this.pending.values()].slice(0, this.batchSize);
      try {
        await this.write(batch);
        this.settle(batch);
        attempt = 0;
        if (this.failing) {
          this.failing = false;
          this.logger.info({ pending: this.pending.size }, 'Postgres vuelve a guardar velas');
        }
      } catch (error) {
        if (isDataError(error)) {
          await this.writeOneByOne(batch);
          continue;
        }
        attempt += 1;
        const delayMs = Math.min(this.backoffMaxMs, this.backoffBaseMs * 2 ** (attempt - 1));
        if (!this.failing) {
          this.failing = true;
          this.logger.error(
            { err: error, pending: this.pending.size },
            'no se pudieron guardar velas en Postgres: se reintenta y siguen los precios',
          );
        }
        await this.sleep(delayMs);
      }
    }
  }

  /** Un lote con una vela inválida falla entero: se separa la mala y se guardan las demás. */
  private async writeOneByOne(batch: readonly Candle[]): Promise<void> {
    for (const candle of batch) {
      try {
        await this.write([candle]);
      } catch (error) {
        if (!isDataError(error)) return; // Se cayó la base: `drain` reintenta lo que queda.
        this.logger.error({ err: error, candle }, 'vela rechazada por Postgres: se descarta');
      }
      this.settle([candle]);
    }
  }

  private async write(batch: readonly Candle[]): Promise<void> {
    await this.db.query(UPSERT_CANDLES, [
      batch.map((candle) => candle.symbol),
      batch.map((candle) => candle.interval),
      batch.map((candle) => new Date(candle.openTime)),
      batch.map((candle) => candle.open),
      batch.map((candle) => candle.high),
      batch.map((candle) => candle.low),
      batch.map((candle) => candle.close),
      batch.map((candle) => candle.volume),
    ]);
  }

  /** Saca de la espera lo ya guardado, salvo que mientras tanto llegara una versión más nueva. */
  private settle(batch: readonly Candle[]): void {
    for (const candle of batch) {
      const key = keyOf(candle);
      if (this.pending.get(key) === candle) this.pending.delete(key);
    }
  }

  private trimPending(): void {
    const excess = this.pending.size - this.maxPending;
    if (excess <= 0) return;
    let dropped = 0;
    for (const key of this.pending.keys()) {
      if (dropped >= excess) break;
      this.pending.delete(key);
      dropped += 1;
    }
    this.logger.error(
      { dropped, maxPending: this.maxPending },
      'demasiadas velas sin guardar: se descartan las más viejas',
    );
  }
}

function fromRow(symbol: InstrumentSymbol, interval: CandleInterval, row: CandleRow): Candle {
  return {
    symbol,
    interval,
    openTime: row.open_time.getTime(),
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
    volume: Number(row.volume),
  };
}
