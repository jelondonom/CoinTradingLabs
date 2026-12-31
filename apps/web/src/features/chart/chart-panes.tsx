import type { InstrumentSymbol } from '@coin/shared';
import { Fragment, useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { IconButton } from '../../components/ui/button.js';
import { Icon } from '../../components/ui/icon.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { DESKTOP_QUERY, useMediaQuery } from '../../lib/use-media-query.js';
import { PRICE_PANE, useChartStore } from '../../stores/chart-store.js';
import { IndicatorRow } from './indicator-row.js';
import { PaneDivider } from './pane-divider.js';
import { DIVIDER_REACH, LOGO, VALUES_HEIGHT, moveDivider } from './pane-heights.js';
import { indicatorName, type PlacedIndicator } from './placed-indicator.js';
import type { Readings } from './readings.js';

/** Con menos alto que este, en `rem`, la lista en columna taparía las velas: va en renglones. */
const COLUMN_HEIGHT = 14;
/** Lo que necesita la lista en celular, en `rem`: su botón y los de su primera fila. */
const LIST_HEIGHT = 4.75;
/** Con menos ancho que este, en `rem`, los renglones van sin valores. */
const VALUES_WIDTH = 46;

/** Hasta dónde baja, en `rem`, la leyenda de un indicador en su panel. En celular, lo que se toca. */
const ROW_BOTTOM = { desktop: 2, mobile: 3.25 };
/** Dónde queda, en `rem`, la mitad de esa leyenda en celular. */
const ROW_MIDDLE = 1.875;
/** Lo que necesitan en celular, en `rem`, el nombre del volumen con su origen y el botón de ampliar. */
const NOTE_WIDTH = 16.25;

type ChartPanesProps = {
  /** Todos los de esta pantalla, también los de un panel que no se ve. */
  indicators: readonly PlacedIndicator[];
  /** El panel ampliado, o `null` si se ven todos. */
  solo: number | null;
  symbol: InstrumentSymbol;
  readings: Readings;
  /** El ancho de los paneles, sin el eje de precios, y el alto del eje de las horas. */
  axes: { paneWidth: number; timeAxis: number };
  /** La leyenda del panel del precio, para dejarle su lugar. */
  priceLegendRef: Ref<HTMLDivElement>;
  /** Le da a la gráfica los altos nuevos. */
  onResize: (weights: readonly number[]) => void;
  /** Va en el panel del precio, debajo de sus indicadores. */
  children?: ReactNode;
};

/**
 * Lo que va encima de la gráfica: la leyenda de cada panel, su botón de ampliar y los divisores.
 * Reparte el alto igual que la librería: en proporción a los pesos, con un píxel entre paneles.
 */
export function ChartPanes({
  indicators,
  solo,
  symbol,
  readings,
  axes,
  priceLegendRef,
  onResize,
  children,
}: ChartPanesProps) {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const columnRef = useRef<HTMLDivElement>(null);
  const saved = useChartStore((state) => state.paneWeights);
  const save = useChartStore((state) => state.setPaneWeights);
  const setSoloPane = useChartStore((state) => state.setSoloPane);
  /** El alto de toda la columna y lo que mide un `rem`, en píxeles. */
  const [{ height, rem }, setSize] = useState({ height: 0, rem: 16 });
  /** Los altos mientras se arrastra: se guardan al soltar. */
  const [dragged, setDragged] = useState<readonly number[] | null>(null);
  /** Si alguien desplegó o plegó la lista. Hasta entonces, en celular está plegada. */
  const [chosen, setChosen] = useState<boolean>();
  const listOpen = chosen ?? isDesktop;

  useEffect(() => {
    const column = columnRef.current!;
    const observer = new ResizeObserver(() => {
      const { fontSize } = getComputedStyle(document.documentElement);
      setSize({ height: column.clientHeight, rem: parseFloat(fontSize) });
    });
    observer.observe(column);
    return () => observer.disconnect();
  }, []);

  const count = 1 + Math.max(0, ...indicators.map(({ pane }) => pane));
  const weights = (dragged ?? saved).slice(0, count);
  const sum = weights.reduce((total, weight) => total + weight, 0);
  /** Lo que miden todos los paneles juntos. */
  const total = height - (count - 1);

  const resize = (pane: number, delta: number, done: boolean) => {
    const next = moveDivider(saved, pane, delta, { total, rem });
    onResize(next);
    setDragged(done ? null : next);
    if (done) save(next);
  };

  return (
    <div
      ref={columnRef}
      // `overflow-clip`: con `hidden`, darle el foco a un botón cortado correría la leyenda de su lugar.
      className="pointer-events-none absolute inset-x-0 top-0 flex flex-col overflow-clip"
      style={{ bottom: axes.timeAxis }}
    >
      {weights.map((weight, pane) => {
        if (solo !== null && solo !== pane) return null;
        const share = (100 * weight) / sum;
        const own = indicators.filter((indicator) => indicator.pane === pane);
        const isPrice = pane === PRICE_PANE;
        const name = isPrice ? t('chart.price') : own.map(indicatorName).join(', ');
        const paneHeight = solo === null ? (total * share) / 100 : height;
        /** Dónde empieza el panel, en píxeles. */
        const above = weights.slice(0, pane).reduce((all, one) => all + one, 0);
        const top = solo === null ? (total * above) / sum + pane : 0;
        // Con paneles bajos, el logo llega hasta la leyenda y el divisor. Lo que baja hasta `bottom`,
        // contado desde el borde de arriba del panel, va entonces a su lado.
        const besideLogo = (bottom: number) =>
          top + bottom > height - LOGO.height ? LOGO.width : undefined;
        const rowBottom = ROW_BOTTOM[isDesktop ? 'desktop' : 'mobile'] * rem;
        // En celular, si el panel es más bajo que su leyenda, esta sube para quedar centrada.
        const marginTop =
          isDesktop || isPrice ? undefined : Math.min(0, paneHeight / 2 - ROW_MIDDLE * rem);
        const inLines = isDesktop && isPrice && paneHeight < COLUMN_HEIGHT * rem;
        const compact = isDesktop
          ? inLines && axes.paneWidth < VALUES_WIDTH * rem
          : !isPrice && paneHeight < VALUES_HEIGHT * rem;
        // En celular, bajo las posiciones, la gráfica no tiene alto para abrir la lista.
        const listFits = isDesktop || paneHeight >= LIST_HEIGHT * rem + LOGO.height;
        const marginLeft = isPrice ? undefined : besideLogo(Math.min(rowBottom, paneHeight));
        const rows = own.map((indicator) => (
          <IndicatorRow
            key={indicator.color}
            indicator={indicator}
            symbol={symbol}
            readings={readings}
            compact={compact}
            narrow={axes.paneWidth - (marginLeft ?? 0) < NOTE_WIDTH * rem}
          />
        ));
        return (
          <Fragment key={pane}>
            {!isPrice && solo === null && (
              <PaneDivider
                pane={pane}
                name={name}
                share={share}
                left={besideLogo(DIVIDER_REACH * rem)}
                onMove={(delta, done) => resize(pane, delta, done)}
              />
            )}
            {/* Sin márgenes propios: cambiarían el reparto del alto. */}
            <div className="min-h-0 basis-0 overflow-clip text-xs" style={{ flexGrow: share }}>
              <div className="relative h-full" style={{ width: axes.paneWidth, marginTop }}>
                {isPrice && own.length > 0 && listFits && (
                  <div
                    ref={priceLegendRef}
                    // Abajo queda libre el lugar del logo: si la lista no cabe, se desplaza.
                    style={{ maxHeight: `calc(100% - ${LOGO.height}px)` }}
                    className={cx(
                      'flex w-max max-w-full overflow-y-auto scrollbar-thin max-lg:pointer-events-auto lg:pt-1 lg:pr-8 lg:pl-1.5',
                      inLines ? 'flex-wrap gap-x-2' : 'flex-col items-start',
                    )}
                  >
                    <button
                      type="button"
                      aria-expanded={listOpen}
                      data-testid="indicators-legend"
                      onClick={() => setChosen(!listOpen)}
                      className="pointer-events-auto flex min-h-11 flex-none items-center gap-1 rounded-control bg-surface px-3 text-muted hover:text-text focus-visible:-outline-offset-2! lg:min-h-6 lg:px-1.5"
                    >
                      {t('indicators.count', { count: own.length })}
                      <Icon
                        name="chevron-down"
                        size={14}
                        className={cx(listOpen && 'rotate-180')}
                      />
                    </button>
                    <ul
                      hidden={!listOpen}
                      aria-label={t('indicators.title')}
                      className={inLines ? 'contents' : 'flex max-w-full flex-col items-start'}
                    >
                      {rows}
                    </ul>
                  </div>
                )}
                {!isPrice && (
                  // El divisor tapa los primeros 4 px de su panel.
                  <ul
                    aria-label={t('indicators.title')}
                    className="flex flex-col items-start pt-2 pr-8 pl-1.5 max-lg:pr-11 max-lg:pl-0"
                    style={{ marginLeft }}
                  >
                    {rows}
                  </ul>
                )}
                {count > 1 && (
                  <IconButton
                    size="row"
                    icon={solo === null ? 'expand' : 'shrink'}
                    label={t('chart.solo', { name })}
                    aria-pressed={solo !== null}
                    data-testid={`pane-maximize-${pane}`}
                    onClick={() => {
                      if (solo !== null) return setSoloPane(null);
                      setSoloPane(isPrice ? PRICE_PANE : own[0]!.color);
                    }}
                    className={cx(
                      'pointer-events-auto absolute right-1 z-20 bg-surface',
                      // En celular mide 44 px para el dedo, pero solo tapa los 24 del ícono.
                      'max-lg:right-0 max-lg:bg-clip-content max-lg:p-2.5',
                      isPrice ? 'top-1 max-lg:top-0' : 'top-2',
                    )}
                  />
                )}
                {isPrice && children}
              </div>
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
