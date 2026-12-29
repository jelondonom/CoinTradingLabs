import type { SymbolSummary } from '@coin/shared';
import { memo } from 'react';
import { cx } from '../../lib/cx.js';

/** En px: es un dibujo, no crece con la letra. */
const WIDTH = 72;
const HEIGHT = 24;
/** Lo que se deja libre arriba y abajo para que el trazo no se corte. */
const MARGIN = 1;

/** Una línea por los precios, de lado a lado. Si no cambiaron, va por el medio. */
export function sparklinePath(prices: readonly number[]): string {
  const min = Math.min(...prices);
  const range = Math.max(...prices) - min;
  const step = WIDTH / (prices.length - 1);
  const points = prices.map((price, index) => {
    const height = range === 0 ? 0.5 : (price - min) / range;
    const y = HEIGHT - MARGIN - height * (HEIGHT - 2 * MARGIN);
    return `${(index * step).toFixed(1)} ${y.toFixed(1)}`;
  });
  return `M${points.join('L')}`;
}

type SparklineProps = {
  /** `undefined` mientras no haya datos: su lugar queda apartado. */
  summary: Pick<SymbolSummary, 'open24h' | 'closes'> | undefined;
  /** El color y el lugar. */
  className?: string;
};

/**
 * Mini-gráfica de 24 h. Empieza en la apertura, que es contra la que se calcula el cambio: así la línea sube
 * cuando el cambio es positivo. Es solo dibujo: el lector de pantalla ya oye el cambio en %.
 */
export const Sparkline = memo(function Sparkline({ summary, className }: SparklineProps) {
  return (
    <svg
      width={WIDTH}
      height={HEIGHT}
      aria-hidden="true"
      className={cx('fill-none stroke-current stroke-[1.5]', className)}
    >
      {summary && (
        <path d={sparklinePath([summary.open24h, ...summary.closes])} strokeLinejoin="round" />
      )}
    </svg>
  );
});
