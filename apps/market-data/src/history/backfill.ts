import {
  CANDLES_MAX_LIMIT,
  CANDLE_INTERVALS,
  CANDLE_INTERVAL_MS,
  SYMBOLS,
  type Candle,
  type CandleInterval,
  type InstrumentSymbol,
} from '@coin/shared';
import type { FeedLogger } from '../adapters/binance.js';
import { BinanceHttpError, type KlinesRequest, type KlinesResult } from './binance-klines.js';

/** Dónde queda el historial: el almacén de velas y la vela en curso del agregador. */
export type HistoryTarget = {
  applyHistory(closed: readonly Candle[], current: Candle | undefined): Promise<void>;
  /** `openTime` de la última vela terminada guardada, si hay. */
  lastClosedOpenTime(
    symbol: InstrumentSymbol,
    interval: CandleInterval,
  ): Promise<number | undefined>;
};

export type BackfillReport = {
  series: number;
  failed: number;
  candles: number;
  rejected: number;
  durationMs: number;
  /** Mayor `x-mbx-used-weight-1m` visto durante el relleno. */
  usedWeight?: number;
};

export type HistoryBackfillOptions = {
  client: { fetch(request: KlinesRequest): Promise<KlinesResult> };
  target: HistoryTarget;
  logger?: FeedLogger;
  symbols?: readonly InstrumentSymbol[];
  intervals?: readonly CandleInterval[];
  /** Pedidos simultáneos a Binance. */
  concurrency?: number;
  /** Intentos por serie antes de rendirse. */
  maxAttempts?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  /** Inyectables para tests. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

type Series = { symbol: InstrumentSymbol; interval: CandleInterval };

const silentLogger: FeedLogger = { info: () => undefined, warn: () => undefined };

/**
 * Trae de Binance las velas que faltan en el almacén (paso 2). Sin velas guardadas, las últimas
 * `CANDLES_MAX_LIMIT`; con velas, desde la última guardada (incluida, por si quedó parcial) hasta
 * la vela en curso. Corre al arrancar y cada vez que el feed vuelve a conectarse, para los 6
 * intervalos (P2 del Gerente, hasta el paso 3). Nunca inventa velas: lo que Binance no entrega,
 * no está.
 */
export class HistoryBackfill {
  private readonly client: HistoryBackfillOptions['client'];
  private readonly target: HistoryTarget;
  private readonly logger: FeedLogger;
  private readonly series: Series[];
  private readonly concurrency: number;
  private readonly maxAttempts: number;
  private readonly backoffBaseMs: number;
  private readonly backoffMaxMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private running: Promise<void> | undefined;
  private pending = false;
  /** Tras un 429 o 418, ningún pedido sale antes de esta hora. */
  private pausedUntil = 0;

  constructor(options: HistoryBackfillOptions) {
    this.client = options.client;
    this.target = options.target;
    this.logger = options.logger ?? silentLogger;
    const intervals = options.intervals ?? CANDLE_INTERVALS;
    this.series = (options.symbols ?? SYMBOLS).flatMap((symbol) =>
      intervals.map((interval) => ({ symbol, interval })),
    );
    this.concurrency = options.concurrency ?? 4;
    this.maxAttempts = options.maxAttempts ?? 4;
    this.backoffBaseMs = options.backoffBaseMs ?? 1_000;
    this.backoffMaxMs = options.backoffMaxMs ?? 30_000;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** Pide un relleno. Si ya hay uno en curso, deja uno solo pendiente para cuando termine. */
  schedule(): void {
    if (this.running) {
      this.pending = true;
      return;
    }
    this.running = this.loop();
  }

  /** Se resuelve cuando no queda relleno en curso ni pendiente. */
  idle(): Promise<void> {
    return this.running ?? Promise.resolve();
  }

  /** Un relleno completo de todas las series. */
  async run(): Promise<BackfillReport> {
    const startedAt = this.now();
    const queue = [...this.series];
    const report: BackfillReport = {
      series: queue.length,
      failed: 0,
      candles: 0,
      rejected: 0,
      durationMs: 0,
    };
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift())
        await this.syncSeries(next, report);
    };
    await Promise.all(Array.from({ length: Math.min(this.concurrency, queue.length) }, worker));
    report.durationMs = this.now() - startedAt;
    return report;
  }

  private async loop(): Promise<void> {
    try {
      do {
        this.pending = false;
        const report = await this.run();
        this.logger.info(report, 'binance: historial de velas al día');
      } while (this.pending);
    } catch (error) {
      // Nadie espera esta promesa: un error suelto tumbaría el proceso y los precios.
      this.logger.warn({ err: error }, 'binance: el relleno del historial falló');
    } finally {
      this.running = undefined;
    }
  }

  private async syncSeries(series: Series, report: BackfillReport): Promise<void> {
    let request: KlinesRequest;
    try {
      request = await this.requestFor(series);
    } catch (error) {
      report.failed += 1;
      this.logger.warn({ ...series, err: error }, 'no se pudo leer la última vela guardada');
      return;
    }
    const result = await this.fetchWithRetry(request);
    if (!result) {
      report.failed += 1;
      return;
    }
    try {
      await this.target.applyHistory(result.closed, result.current);
    } catch (error) {
      report.failed += 1;
      this.logger.warn({ ...series, err: error }, 'no se pudo guardar el historial de velas');
      return;
    }
    report.candles += result.closed.length;
    report.rejected += result.rejected;
    if (result.usedWeight !== undefined) {
      report.usedWeight = Math.max(report.usedWeight ?? 0, result.usedWeight);
    }
    if (result.rejected > 0) {
      this.logger.warn(
        { ...series, rejected: result.rejected },
        'binance: klines descartadas por no cumplir el contrato',
      );
    }
  }

  private async requestFor({ symbol, interval }: Series): Promise<KlinesRequest> {
    const last = await this.target.lastClosedOpenTime(symbol, interval);
    if (last === undefined) return { symbol, interval, limit: CANDLES_MAX_LIMIT };
    // Velas desde la última guardada hasta la vela en curso, más una por si los relojes difieren.
    const needed = Math.floor((this.now() - last) / CANDLE_INTERVAL_MS[interval]) + 2;
    if (needed > CANDLES_MAX_LIMIT) return { symbol, interval, limit: CANDLES_MAX_LIMIT };
    return { symbol, interval, startTime: last, limit: Math.max(needed, 1) };
  }

  private async fetchWithRetry(request: KlinesRequest): Promise<KlinesResult | undefined> {
    for (let attempt = 1; ; attempt++) {
      const pause = this.pausedUntil - this.now();
      if (pause > 0) await this.sleep(pause);
      try {
        return await this.client.fetch(request);
      } catch (error) {
        const http = error instanceof BinanceHttpError ? error : undefined;
        const limited = http?.status === 429 || http?.status === 418;
        const retryable = !http || limited || http.status >= 500;
        const details = {
          symbol: request.symbol,
          interval: request.interval,
          attempt,
          ...(http ? { status: http.status } : {}),
          err: error,
        };
        if (!retryable || attempt >= this.maxAttempts) {
          this.logger.warn(
            details,
            'binance: sin historial para esta serie; sigue con velas en vivo',
          );
          return undefined;
        }
        const delayMs =
          http?.retryAfterMs ??
          Math.min(this.backoffMaxMs, this.backoffBaseMs * 2 ** (attempt - 1));
        // Un límite de peso es de la IP: frena a todas las series, no solo a esta.
        if (limited) this.pausedUntil = Math.max(this.pausedUntil, this.now() + delayMs);
        this.logger.warn({ ...details, delayMs }, 'binance: klines fallaron, se reintenta');
        await this.sleep(delayMs);
      }
    }
  }
}
