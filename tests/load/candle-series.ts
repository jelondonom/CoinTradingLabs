import { CANDLE_INTERVAL_MS, getInstrument } from '@coin/shared';
import type { Candle, CandleInterval, InstrumentSymbol } from '@coin/shared';

/**
 * `count` velas inventadas y seguidas, hasta la última terminada antes de `now`. Precios de cinco
 * cifras y volumen con decimales: la respuesta pesa parecido a una real.
 */
export function candleSeries(
  symbol: InstrumentSymbol,
  interval: CandleInterval,
  count: number,
  now: number,
): Candle[] {
  const step = CANDLE_INTERVAL_MS[interval];
  const { pricePrecision } = getInstrument(symbol);
  const rounded = (price: number) => Number(price.toFixed(pricePrecision));
  const closeAt = (i: number) => rounded(60_000 + 2_000 * Math.sin(i / 40) + 90 * Math.sin(i * 7));
  const first = Math.floor(now / step) * step - count * step;
  return Array.from({ length: count }, (_, i) => {
    const open = closeAt(i);
    const close = closeAt(i + 1);
    return {
      symbol,
      interval,
      openTime: first + i * step,
      open,
      high: rounded(Math.max(open, close) + 12.34),
      low: rounded(Math.min(open, close) - 12.34),
      close,
      volume: Number((50 + 40 * Math.sin(i / 9)).toFixed(5)),
    };
  });
}
