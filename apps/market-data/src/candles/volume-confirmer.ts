import type { Candle } from '@coin/shared';
import type { CandleStore } from './candle-store.js';
import type { VolumePeriod } from './volume-ledger.js';

/** La vela terminada de un período según Binance, si la tiene. */
export type FetchCandle = (period: VolumePeriod) => Promise<Candle | undefined>;

export type VolumeConfirmerOptions = {
  fetchCandle: FetchCandle;
  store: CandleStore;
  warn: (details: object, message: string) => void;
  /** Espera antes de pedir: la vela tiene que estar cerrada en Binance y guardada aquí. */
  delayMs?: number;
};

const DEFAULT_DELAY_MS = 10_000;

/**
 * Completa el volumen de una vela mayor que terminó sin que aquí estuvieran todos sus minutos (un
 * arranque a media vela). Pide esa vela a Binance y guarda solo su volumen: el OHLC no cambia. Los
 * pedidos van de uno en uno.
 */
export class VolumeConfirmer {
  private readonly timers = new Set<NodeJS.Timeout>();
  private queue = Promise.resolve();

  constructor(private readonly options: VolumeConfirmerOptions) {}

  add(periods: readonly VolumePeriod[]): void {
    for (const period of periods) {
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        this.queue = this.queue.then(() => this.confirm(period));
      }, this.options.delayMs ?? DEFAULT_DELAY_MS);
      this.timers.add(timer);
    }
  }

  stop(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  private async confirm(period: VolumePeriod): Promise<void> {
    const { symbol, interval, openTime } = period;
    try {
      const binance = await this.options.fetchCandle(period);
      if (!binance) return;
      const [stored] = await this.options.store.query({
        symbol,
        interval,
        from: openTime,
        to: openTime,
        limit: 1,
      });
      if (stored) await this.options.store.addClosed([{ ...stored, volume: binance.volume }]);
    } catch (error) {
      this.options.warn({ ...period, err: error }, 'no se pudo confirmar el volumen de una vela');
    }
  }
}
