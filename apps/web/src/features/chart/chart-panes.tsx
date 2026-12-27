import type { InstrumentSymbol } from '@coin/shared';
import { Fragment, useRef, useState, type ReactNode, type Ref } from 'react';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { useChartStore } from '../../stores/chart-store.js';
import { IndicatorRow } from './indicator-row.js';
import { PaneDivider } from './pane-divider.js';
import { moveDivider } from './pane-heights.js';
import { indicatorName, type PlacedIndicator } from './placed-indicator.js';
import type { Readings } from './readings.js';

type ChartPanesProps = {
  indicators: readonly PlacedIndicator[];
  symbol: InstrumentSymbol;
  readings: Readings;
  /** El ancho de los paneles, sin el eje de precios, y el alto del eje de las horas. */
  axes: { paneWidth: number; timeAxis: number };
  /** La leyenda del panel del precio, para dejarle su lugar. */
  priceLegendRef: Ref<HTMLUListElement>;
  /** Le da a la gráfica los altos nuevos. */
  onResize: (weights: readonly number[]) => void;
  /** Va en el panel del precio, debajo de sus indicadores. */
  children?: ReactNode;
};

/**
 * Lo que va encima de la gráfica: la leyenda de cada panel y los divisores. Reparte el alto igual que
 * la librería (en proporción a los pesos, con un píxel entre paneles), así que no mide nada.
 */
export function ChartPanes({
  indicators,
  symbol,
  readings,
  axes,
  priceLegendRef,
  onResize,
  children,
}: ChartPanesProps) {
  const columnRef = useRef<HTMLDivElement>(null);
  const saved = useChartStore((state) => state.paneWeights);
  const save = useChartStore((state) => state.setPaneWeights);
  /** Los altos mientras se arrastra: se guardan al soltar. */
  const [dragged, setDragged] = useState<readonly number[] | null>(null);

  const count = 1 + Math.max(0, ...indicators.map(({ pane }) => pane));
  const weights = (dragged ?? saved).slice(0, count);
  const sum = weights.reduce((total, weight) => total + weight, 0);

  const resize = (pane: number, delta: number, done: boolean) => {
    const column = columnRef.current;
    if (!column) return;
    const total = column.clientHeight - (count - 1);
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const next = moveDivider(saved, pane, delta, { total, rem });
    onResize(next);
    setDragged(done ? null : next);
    if (done) save(next);
  };

  return (
    <div
      ref={columnRef}
      className="pointer-events-none absolute inset-x-0 top-0 flex flex-col overflow-hidden"
      style={{ bottom: axes.timeAxis }}
    >
      {weights.map((weight, pane) => {
        const share = (100 * weight) / sum;
        const own = indicators.filter((indicator) => indicator.pane === pane);
        return (
          <Fragment key={pane}>
            {pane > 0 && (
              <PaneDivider
                pane={pane}
                name={own.map(indicatorName).join(', ')}
                share={share}
                onMove={(delta, done) => resize(pane, delta, done)}
              />
            )}
            {/* Sin márgenes propios: cambiarían el reparto del alto. */}
            <div className="min-h-0 basis-0 overflow-hidden text-xs" style={{ flexGrow: share }}>
              {own.length > 0 && (
                <ul
                  ref={pane === 0 ? priceLegendRef : undefined}
                  aria-label={t('indicators.title')}
                  className={cx(
                    'flex flex-col items-start pl-1.5',
                    // El divisor tapa los primeros 4 px de su panel.
                    pane > 0 ? 'pt-2' : 'pt-1',
                  )}
                  style={{ maxWidth: axes.paneWidth }}
                >
                  {own.map((indicator) => (
                    <IndicatorRow
                      key={indicator.key}
                      indicator={indicator}
                      symbol={symbol}
                      readings={readings}
                    />
                  ))}
                </ul>
              )}
              {pane === 0 && children}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
