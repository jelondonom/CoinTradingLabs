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
import { periodStart } from '../candles/derive.js';
import {
  BinanceHttpError,
  CLOCK_SKEW_MS,
  type KlinesRequest,
  type KlinesResult,
} from './binance-klines.js';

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
  /** Series mayores que no se pidieron porque salen de las de 1m (paso 3). */
  skipped: number;
  failed: number;
  /** Series que fallaron porque no se pudo leer el almacén (Postgres caído). */
  storeErrors: number;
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
  /** Espera antes de repetir un relleno que no pudo leer el almacén. */
  storeRetryMs?: number;
  /** Inyectables para tests. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

type Series = { symbol: InstrumentSymbol; interval: CandleInterval };
/** Serie a pedir y su última vela guardada; el pedido se arma justo antes de salir. */
type Planned = { series: Series; last: number | undefined };

const silentLogger: FeedLogger = { info: () => undefined, warn: () => undefined };

/**
 * Trae de Binance las velas que faltan en el almacén (paso 2). Sin velas guardadas, las últimas
 * `CANDLES_MAX_LIMIT`; con velas, desde la última guardada (incluida, por si quedó parcial) hasta
 * la vela en curso. Corre al arrancar y cada vez que el feed vuelve a conectarse. Al arrancar pide
 * los 6 intervalos (1000 velas de 1d no salen de 1m, y tras un reinicio las mayores en curso
 * necesitan su semilla), cada uno desde su última vela guardada; después, solo 1m, y las mayores se derivan
 * (paso 3), salvo tras una caída de más de 1000 minutos. Con `since` (volvió el stream de velas
 * tras un corte) se piden los 6 intervalos desde entonces: lo guardado mientras tanto puede tener
 * el volumen a medias. Las de 1m van primero, para que las mayores tengan sus minutos. Nunca
 * inventa velas: lo que Binance no entrega, no está.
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
  private readonly storeRetryMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private running: Promise<void> | undefined;
  private pending = false;
  /** Desde cuándo hay que reponer por un corte del stream de velas. */
  private since: number | undefined;
  /** Cortes a la espera de que cierre el minuto: hora de salida → desde cuándo reponer. */
  private readonly gaps = new Map<number, number>();
  /** Tras un 429 o 418, ningún pedido sale antes de esta hora. */
  private pausedUntil = 0;
  /**
   * La primera corrida de este proceso pide los 6 intervalos aunque haya velas guardadas: tras un
   * reinicio con Postgres (paso 4b) el agregador arranca vacío y las velas mayores en curso
   * necesitan su semilla de Binance.
   */
  private firstRun = true;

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
    this.storeRetryMs = options.storeRetryMs ?? 30_000;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** Pide un relleno. Si ya hay uno en curso, deja uno solo pendiente para cuando termine. */
  schedule({ since }: { since?: number } = {}): void {
    if (since !== undefined) this.since = Math.min(since, this.since ?? since);
    if (this.running) {
      this.pending = true;
      return;
    }
    this.running = this.loop();
  }

  /**
   * Relleno tras un corte del stream de velas. Sale cuando ya cerró el minuto en curso: el stream
   * que acaba de volver puede no entregar ese cierre, y REST solo lo da por terminado pasado
   * `CLOCK_SKEW_MS`. Los cortes avisados en el mismo minuto van en un solo relleno.
   */
  scheduleGap(since: number): Promise<void> {
    const now = this.now();
    const minuteMs = CANDLE_INTERVAL_MS['1m'];
    const at = now - (now % minuteMs) + minuteMs + CLOCK_SKEW_MS + 1_000;
    const waiting = this.gaps.get(at);
    this.gaps.set(at, Math.min(since, waiting ?? since));
    if (waiting !== undefined) return Promise.resolve();
    return this.sleep(at - now).then(() => {
      const from = this.gaps.get(at) ?? since;
      this.gaps.delete(at);
      this.schedule({ since: from });
      return this.idle();
    });
  }

  /** Se resuelve cuando no queda relleno en curso ni pendiente. */
  idle(): Promise<void> {
    return this.running ?? Promise.resolve();
  }

  /** Un relleno completo de todas las series. */
  async run(since?: number): Promise<BackfillReport> {
    const startedAt = this.now();
    const report: BackfillReport = {
      series: this.series.length,
      skipped: 0,
      failed: 0,
      storeErrors: 0,
      candles: 0,
      rejected: 0,
      durationMs: 0,
    };
    const planned = await this.plan(report, since);
    const oneMinute = planned.filter((item) => item.series.interval === '1m');
    const larger = planned.filter((item) => item.series.interval !== '1m');
    for (const queue of [oneMinute, larger]) {
      const worker = async () => {
        for (let next = queue.shift(); next; next = queue.shift())
          await this.syncSeries(next, report);
      };
      await Promise.all(Array.from({ length: Math.min(this.concurrency, queue.length) }, worker));
    }
    report.durationMs = this.now() - startedAt;
    return report;
  }

  private async loop(): Promise<void> {
    try {
      do {
        this.pending = false;
        const since = this.since;
        this.since = undefined;
        const report = await this.run(since);
        // Si algo falló (la base o un pedido a Binance), el tramo del corte sigue pendiente para el
        // próximo relleno: si no, lo guardado a medias entonces no se volvería a pedir.
        if (since !== undefined && report.failed > 0) {
          this.since = Math.min(since, this.since ?? since);
        }
        if (report.storeErrors > 0) {
          // Con la base caída no se sabe desde dónde pedir: se repite hasta poder leerla, si no
          // el hueco de esta reconexión quedaría hasta la próxima.
          this.logger.warn(
            { ...report, retryInMs: this.storeRetryMs },
            'binance: relleno incompleto, no se pudo leer el almacén de velas; se repite',
          );
          await this.sleep(this.storeRetryMs);
          this.pending = true;
        } else {
          this.logger.info(report, 'binance: historial de velas al día');
        }
      } while (this.pending);
    } catch (error) {
      // Nadie espera esta promesa: un error suelto tumbaría el proceso y los precios.
      this.logger.warn({ err: error }, 'binance: el relleno del historial falló');
    } finally {
      this.running = undefined;
    }
  }

  /**
   * Decide qué pedir antes de pedir nada, para que el historial que llega en esta misma corrida no
   * cambie la decisión. La serie de 1m se pide siempre. Una mayor, solo si no tiene velas o si la
   * caída pasó de `CANDLES_MAX_LIMIT` minutos (Gerente, P2 del paso 3); si no, sale de las de 1m.
   */
  private async plan(report: BackfillReport, since: number | undefined): Promise<Planned[]> {
    const planned: Planned[] = [];
    const firstRun = this.firstRun;
    this.firstRun = false;
    /** Por símbolo: ¿la serie de 1m no tiene velas o le faltan más de las que caben en un pedido? */
    const longGap = new Map<InstrumentSymbol, boolean>();
    const isLongGap = async (symbol: InstrumentSymbol) => {
      const cached = longGap.get(symbol);
      if (cached !== undefined) return cached;
      const last = await this.target.lastClosedOpenTime(symbol, '1m');
      const long = this.requestFrom({ symbol, interval: '1m' }, last).startTime === undefined;
      longGap.set(symbol, long);
      return long;
    };

    for (const series of this.series) {
      try {
        const stored = await this.target.lastClosedOpenTime(series.symbol, series.interval);
        const last =
          stored === undefined || since === undefined
            ? stored
            : Math.min(stored, periodStart(series.interval, since));
        const request = this.requestFrom(series, last);
        if (series.interval === '1m') {
          longGap.set(series.symbol, request.startTime === undefined);
        } else if (
          !firstRun &&
          since === undefined &&
          last !== undefined &&
          !(await isLongGap(series.symbol))
        ) {
          report.skipped += 1;
          continue;
        }
        planned.push({ series, last });
      } catch (error) {
        report.failed += 1;
        report.storeErrors += 1;
        this.logger.warn({ ...series, err: error }, 'no se pudo leer la última vela guardada');
      }
    }
    return planned;
  }

  private async syncSeries({ series, last }: Planned, report: BackfillReport): Promise<void> {
    const result = await this.fetchWithRetry(series, last);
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

  /** Sin velas guardadas o con una brecha mayor a un pedido, las últimas `CANDLES_MAX_LIMIT`. */
  private requestFrom({ symbol, interval }: Series, last: number | undefined): KlinesRequest {
    if (last === undefined) return { symbol, interval, limit: CANDLES_MAX_LIMIT };
    // Velas desde la última guardada hasta la vela en curso, más una por si los relojes difieren.
    const needed = Math.floor((this.now() - last) / CANDLE_INTERVAL_MS[interval]) + 2;
    if (needed > CANDLES_MAX_LIMIT) return { symbol, interval, limit: CANDLES_MAX_LIMIT };
    return { symbol, interval, startTime: last, limit: Math.max(needed, 1) };
  }

  private async fetchWithRetry(
    series: Series,
    last: number | undefined,
  ): Promise<KlinesResult | undefined> {
    for (let attempt = 1; ; attempt++) {
      const pause = this.pausedUntil - this.now();
      if (pause > 0) await this.sleep(pause);
      // Se arma ahora, no al planear: tras una espera, `limit` debe alcanzar hasta la vela en curso.
      const request = this.requestFrom(series, last);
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
