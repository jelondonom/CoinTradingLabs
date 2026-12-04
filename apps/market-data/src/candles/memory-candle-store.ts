import { CANDLES_MAX_LIMIT, type Candle } from '@coin/shared';
import type { CandleQuery, CandleStore } from './candle-store.js';

const seriesKey = (candle: Pick<Candle, 'symbol' | 'interval'>) =>
  `${candle.symbol}|${candle.interval}`;

/**
 * Almacén en memoria, ordenado por `openTime`. Guarda como máximo `maxPerSeries` velas por
 * símbolo e intervalo y borra las más viejas.
 */
export class MemoryCandleStore implements CandleStore {
  private readonly series = new Map<string, Candle[]>();

  constructor(private readonly maxPerSeries = CANDLES_MAX_LIMIT) {}

  async addClosed(candles: readonly Candle[]): Promise<void> {
    for (const candle of candles) {
      const key = seriesKey(candle);
      const list = this.series.get(key) ?? [];
      // Casi siempre la vela va al final: se busca desde atrás.
      let index = list.length;
      while (index > 0 && list[index - 1]!.openTime > candle.openTime) index--;
      if (index > 0 && list[index - 1]!.openTime === candle.openTime) list[index - 1] = candle;
      else list.splice(index, 0, candle);
      if (list.length > this.maxPerSeries) list.splice(0, list.length - this.maxPerSeries);
      this.series.set(key, list);
    }
  }

  async query({ symbol, interval, from, to, limit }: CandleQuery): Promise<Candle[]> {
    const list = this.series.get(seriesKey({ symbol, interval })) ?? [];
    const inRange = list.filter(
      (candle) =>
        (from === undefined || candle.openTime >= from) &&
        (to === undefined || candle.openTime <= to),
    );
    return inRange.slice(-limit);
  }
}
