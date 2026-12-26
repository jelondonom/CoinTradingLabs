import type { InstrumentSymbol } from '@coin/shared';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { dataValue } from '../../lib/data-value.js';
import { formatChange } from '../../lib/format.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useMarketSummaryStore } from '../../stores/market-summary-store.js';

/** Cambio de 24 h en %. Sin precio en vivo o sin la apertura de hace 24 h no hay cambio: nunca un 0. */
export function dayChange(
  last: number | undefined,
  open24h: number | undefined,
): number | undefined {
  if (last === undefined || open24h === undefined) return undefined;
  return ((last - open24h) / open24h) * 100;
}

type DayChangeProps = { symbol: InstrumentSymbol; testId: string; className?: string };

/** El cambio de 24 h de un símbolo. Se calcula aquí para que se mueva con el precio (ADR-0007). */
export function DayChange({ symbol, testId, className }: DayChangeProps) {
  const last = useMarketStore((state) => state.ticks[symbol]?.last);
  const open24h = useMarketSummaryStore((state) => state.summaries[symbol]?.open24h);
  const change = dayChange(last, open24h);
  const { text, arrow, tone } = formatChange(change);
  return (
    <span
      data-testid={testId}
      data-value={dataValue(change)}
      title={t('symbols.dayChange')}
      className={cx('whitespace-nowrap tabular-nums', tone, className)}
    >
      <span className="sr-only">{t('symbols.dayChange')}: </span>
      {arrow && <span aria-hidden="true">{arrow} </span>}
      {text}
    </span>
  );
}
