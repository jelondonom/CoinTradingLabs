import type { Candle } from '@coin/shared';
import { BinanceHttpError } from '../history/binance-klines.js';
import type { CandleStore } from './candle-store.js';
import type { VolumePeriod } from './volume-ledger.js';

/** La vela terminada de un período según Binance, si la tiene. */
export type FetchCandle = (period: VolumePeriod) => Promise<Candle | undefined>;

export type VolumeConfirmerOptions = {
  fetchCandle: FetchCandle;
  store: CandleStore;
  /** Recibe el volumen aunque la vela todavía no esté guardada. */
  onVolume: (period: VolumePeriod, volume: number) => void;
  warn: (details: object, message: string) => void;
  /** Espera antes de pedir: la vela tiene que estar cerrada en Binance. */
  delayMs?: number;
};

const DEFAULT_DELAY_MS = 10_000;
/** Pausa tras un límite de Binance que no dice cuánto esperar: la ventana de peso es de 1 minuto. */
const RATE_LIMIT_PAUSE_MS = 60_000;

/**
 * Completa el volumen de una vela mayor que terminó sin que aquí estuvieran todos sus minutos (un
 * arranque a media vela). Pide esa vela a Binance y guarda solo su volumen: el OHLC no cambia. Los
 * pedidos van de uno en uno y, tras un 429 o un 418, ninguno sale antes de que pase la pausa.
 */
export class VolumeConfirmer {
  private readonly timers = new Set<NodeJS.Timeout>();
  private queue = Promise.resolve();
  private pausedUntil = 0;

  constructor(private readonly options: VolumeConfirmerOptions) {}

  add(periods: readonly VolumePeriod[], delayMs = this.options.delayMs ?? DEFAULT_DELAY_MS): void {
    for (const period of periods) {
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        this.queue = this.queue.then(() => this.confirm(period));
      }, delayMs);
      this.timers.add(timer);
    }
  }

  stop(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  private async confirm(period: VolumePeriod): Promise<void> {
    const pause = this.pausedUntil - Date.now();
    if (pause > 0) return this.add([period], pause);

    const { symbol, interval, openTime } = period;
    try {
      const binance = await this.options.fetchCandle(period);
      if (!binance) return;
      // Antes de mirar el almacén: sin ticks del período nuevo la vela puede no estar guardada aún.
      this.options.onVolume(period, binance.volume);
      const [stored] = await this.options.store.query({
        symbol,
        interval,
        from: openTime,
        to: openTime,
        limit: 1,
      });
      if (stored) await this.options.store.addClosed([{ ...stored, volume: binance.volume }]);
    } catch (error) {
      if (error instanceof BinanceHttpError && (error.status === 429 || error.status === 418)) {
        const pauseMs = error.retryAfterMs ?? RATE_LIMIT_PAUSE_MS;
        this.pausedUntil = Date.now() + pauseMs;
        this.add([period], pauseMs);
      }
      this.options.warn({ ...period, err: error }, 'no se pudo confirmar el volumen de una vela');
    }
  }
}
