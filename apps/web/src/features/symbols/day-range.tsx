import type { Instrument } from '@coin/shared';
import { t } from '../../i18n/index.js';
import { formatMillions, formatPrice } from '../../lib/format.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useMarketSummaryStore } from '../../stores/market-summary-store.js';

/**
 * Mínimo, máximo y volumen de 24 h del símbolo elegido, y dónde está el precio entre los dos. Mientras
 * no hay datos ocupa el mismo alto: la lista no se mueve cuando llegan.
 */
export function DayRange({ instrument: { symbol, pricePrecision } }: { instrument: Instrument }) {
  const last = useMarketStore((state) => state.ticks[symbol]?.last);
  const summary = useMarketSummaryStore((state) => state.summaries[symbol]);
  // El resumen llega una vez por minuto: si el precio en vivo ya se salió, el límite nuevo es él.
  const low = summary && Math.min(summary.low24h, last ?? Infinity);
  const high = summary && Math.max(summary.high24h, last ?? -Infinity);
  const hasPlace = last !== undefined && low !== undefined && high !== undefined;

  return (
    <span className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 px-3 pb-2 text-11 text-muted tabular-nums lg:pb-1">
      <span>{formatPrice(low, pricePrecision)}</span>
      {/* Con bordes, y no con fondos: el alto contraste de Windows borra los fondos. */}
      <span className="relative flex items-center">
        <span className="flex-1 border-t-3 border-control" />
        {hasPlace && (
          <span
            className="absolute h-3 -translate-x-1/2 border-l-3 border-text"
            style={{ left: `${high > low ? ((last - low) / (high - low)) * 100 : 50}%` }}
          />
        )}
      </span>
      <span>{formatPrice(high, pricePrecision)}</span>
      <span className="col-span-full flex flex-wrap justify-between gap-x-2">
        <span>{t('symbols.range')}</span>
        {/* El feed simulado no tiene volumen: un 0 no es un dato. */}
        {summary && summary.volumeUsd24h > 0 && (
          <span>{t('symbols.volume', { amount: formatMillions(summary.volumeUsd24h) })}</span>
        )}
      </span>
    </span>
  );
}
