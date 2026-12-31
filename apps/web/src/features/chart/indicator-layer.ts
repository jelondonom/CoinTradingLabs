import { getInstrument, type Candle, type InstrumentSymbol } from '@coin/shared';
import {
  HistogramSeries,
  LineSeries,
  type AutoscaleInfo,
  type IChartApi,
  type Logical,
  type MouseEventParams,
} from 'lightweight-charts';
import { INDICATORS, type IndicatorId } from '../../lib/indicators/catalog.js';
import type { IndicatorPoint } from '../../lib/indicators/indicator.js';
import { toChartTime } from './candle-data.js';
import type { ChartColors } from './chart-colors.js';
import {
  createPaneMarks,
  createSqueezeDots,
  type IndicatorSeries,
  type ValueLabel,
} from './indicator-marks.js';
import { barOpacity, lineToken, valueFormat } from './indicator-style.js';
import { DIVIDER_COVER, legendRoom } from './pane-heights.js';
import type { PlacedIndicator } from './placed-indicator.js';
import type { Reading, Readings } from './readings.js';

/** Sin números en el eje, como en el boceto: bastan la etiqueta de cada línea y la raya del cero. */
const QUIET: ReadonlySet<IndicatorId> = new Set(['rsi', 'macd', 'squeeze']);

/** Las rayas fijas del RSI, que sí llevan su número. */
const RSI_LEVELS = [70, 30];

/** La letra de los ejes, en `rem`. */
const AXIS_FONT = 0.6875;

/** Separación entre los números del eje tan grande que solo cabe el cero. */
const ONLY_ZERO = 1e6;

type LayerOptions = {
  chart: IChartApi;
  indicators: readonly PlacedIndicator[];
  symbol: InstrumentSymbol;
  readings: Readings;
  getColors: () => ChartColors;
  isDesktop: boolean;
};

/** Los indicadores pintados en la gráfica. */
export type IndicatorLayer = {
  /** Calcula todo. `truncated` dice que existen velas más viejas que no están en `history`. */
  setHistory: (history: readonly Candle[], truncated: boolean) => void;
  /** Llegó un precio: recalcula solo la última vela. */
  update: (candle: Candle) => void;
  /** Cambia los colores de lo que ya está pintado. */
  repaint: () => void;
  remove: () => void;
};

/** Un indicador: su cálculo, sus líneas y las marcas de su panel. */
function createPiece(
  { chart, symbol, isDesktop }: LayerOptions,
  indicator: PlacedIndicator,
  candles: () => readonly Candle[],
  colors: () => ChartColors,
  /** Posición de la primera vela de `candles` en la gráfica. */
  firstLogical: () => number,
) {
  const { id, params, hidden = false } = indicator;
  const { lines, create } = INDICATORS[id];
  // Con su panel ampliado los demás no están: el suyo es el que sigue al del precio.
  const pane = Math.min(indicator.pane, chart.panes().length);
  const format = valueFormat(id, getInstrument(symbol).pricePrecision);
  // Con todo oculto, la librería inventaría una escala de −0,5 a 0,5.
  const quiet = QUIET.has(id) || hidden;
  const levels = id === 'rsi' ? RSI_LEVELS : [];
  const offset = new Date().getTimezoneOffset();
  let calculator = create(params);
  let points: (IndicatorPoint | null)[] = [];

  /** Verde o rojo: el volumen sigue a su vela, y las demás barras, a su signo. */
  const barColor = (value: number, candle: Candle) => {
    const rises = id === 'volume' ? candle.close >= candle.open : value >= 0;
    return rises ? colors().up : colors().down;
  };

  const options = {
    visible: !hidden,
    lastValueVisible: false,
    priceLineVisible: false,
    priceFormat: {
      type: 'custom' as const,
      ...format,
      ...(quiet && { tickmarksFormatter: (values: number[]) => values.map(() => '') }),
    },
    autoscaleInfoProvider: (original: () => AutoscaleInfo | null): AutoscaleInfo | null => {
      const info = original();
      if (pane === 0 || !info?.priceRange) return info;
      const { minValue, maxValue } = info.priceRange;
      const isLast = chart.panes().length === pane + 1;
      return {
        // Los niveles se ven siempre, aunque la línea esté lejos.
        priceRange: {
          minValue: Math.min(minValue, ...levels),
          maxValue: Math.max(maxValue, ...levels),
        },
        margins: {
          above: legendRoom(
            chart.paneSize(pane).height,
            chart.options().layout.fontSize / AXIS_FONT,
            isDesktop,
          ),
          // Las barras del volumen se apoyan en el borde del panel o en el divisor.
          below: id === 'volume' ? (isLast ? 0 : DIVIDER_COVER) : 8,
        },
      };
    },
  };

  const drawn = [...lines]
    // Las barras van primero, y así quedan detrás de las líneas.
    .sort((a, b) => Number(!barOpacity(id, a)) - Number(!barOpacity(id, b)))
    .map((line) => {
      const opacity = barOpacity(id, line);
      const series: IndicatorSeries = opacity
        ? chart.addSeries(HistogramSeries, options, pane)
        : chart.addSeries(
            LineSeries,
            { ...options, lineWidth: 2, crosshairMarkerVisible: false },
            pane,
          );
      /** El dato de la vela `index`, o nada si aún no tiene valor. */
      const dataAt = (index: number) => {
        const candle = candles()[index]!;
        const value = points[index]?.[line] ?? null;
        if (value === null) return [];
        const time = toChartTime(candle.openTime, offset);
        return [{ time, value, ...(opacity && { color: barColor(value, candle) + opacity }) }];
      };
      const setData = () => series.setData(candles().flatMap((_, index) => dataAt(index)));
      return {
        series,
        setData,
        update: (index: number) => dataAt(index).forEach((data) => series.update(data)),
        // El color de cada barra va en su dato: hay que ponerlos otra vez.
        repaint: () =>
          opacity
            ? setData()
            : series.applyOptions({ color: colors()[lineToken(indicator, line)] }),
      };
    });

  const front = drawn.at(-1)!.series;
  if (pane > 0) {
    front.priceScale().applyOptions({
      // Los márgenes van en píxeles, con `autoscaleInfoProvider`.
      scaleMargins: { top: 0, bottom: 0 },
      // Un número que quedaría cortado por el divisor no se escribe.
      entireTextOnly: true,
      ...(quiet && { tickMarkDensity: ONLY_ZERO }),
    });
    const getLabels = (): ValueLabel[] =>
      lines.flatMap((line) => {
        const candle = candles().at(-1);
        const value = points.at(-1)?.[line] ?? null;
        // El histograma del MACD es la distancia entre sus dos líneas, que ya tienen la suya.
        if (!candle || value === null || line === 'histogram') return [];
        const color = barOpacity(id, line)
          ? barColor(value, candle)
          : colors()[lineToken(indicator, line)];
        return [{ value, text: format.formatter(value), color }];
      });
    // La librería seguiría pintando las marcas de una serie oculta.
    if (!hidden) front.attachPrimitive(createPaneMarks(chart, front, levels, getLabels, colors));
  }
  if (id === 'squeeze' && !hidden) {
    const getSqueeze = () => {
      const first = firstLogical();
      return (logical: number) => points[logical - first]?.squeeze;
    };
    const getDotColors = () => ({
      dot: colors()[lineToken(indicator, 'momentum')],
      surface: colors().surface,
    });
    front.attachPrimitive(createSqueezeDots(chart, front, getSqueeze, getDotColors));
  }

  return {
    setHistory(truncated: boolean): void {
      calculator = create(params, { truncated });
      const last = candles().length - 1;
      points = candles().map((candle, i) => calculator[i < last ? 'next' : 'peek'](candle));
      for (const { setData } of drawn) setData();
    },
    /** La vela `candle` ya no cambia más. */
    close: (candle: Candle) => void calculator.next(candle),
    update(index: number): void {
      points[index] = calculator.peek(candles()[index]!);
      for (const line of drawn) line.update(index);
    },
    repaint: () => drawn.forEach((line) => line.repaint()),
    read(index: number): Reading {
      const last = points.at(-1);
      const ready = lines.every((line) => (last?.[line] ?? null) !== null);
      return { ready, point: (ready && points[index]) || null };
    },
    remove: () => drawn.forEach(({ series }) => chart.removeSeries(series)),
  };
}

/**
 * Pinta los indicadores sobre una gráfica que ya tiene el precio. Quien la crea le pasa cada vela
 * del símbolo; ella guarda su propia lista, que crece igual que la de la gráfica.
 */
export function createIndicatorLayer(options: LayerOptions): IndicatorLayer {
  const { chart, indicators, readings, getColors } = options;
  const offset = new Date().getTimezoneOffset();
  let colors = getColors();
  let candles: Candle[] = [];
  /** Posición de la vela que señala el cursor. */
  let pointed: Logical | undefined;

  const firstLogical = () => {
    const first = candles[0];
    return (first && chart.timeScale().timeToIndex(toChartTime(first.openTime, offset))) ?? 0;
  };
  const pieces = indicators.map((indicator) => ({
    key: indicator.key,
    ...createPiece(
      options,
      indicator,
      () => candles,
      () => colors,
      firstLogical,
    ),
  }));

  const publish = () => {
    // Fuera de las velas, como en el margen derecho, cuenta la última.
    const index = pointed === undefined ? -1 : pointed - firstLogical();
    const shown = candles[index] ? index : candles.length - 1;
    readings.setState(Object.fromEntries(pieces.map(({ key, read }) => [key, read(shown)])), true);
  };
  const onCrosshairMove = ({ logical }: MouseEventParams) => {
    if (logical === pointed) return;
    pointed = logical;
    publish();
  };
  chart.subscribeCrosshairMove(onCrosshairMove);

  const repaint = () => {
    colors = getColors();
    for (const piece of pieces) piece.repaint();
  };
  repaint();

  return {
    setHistory(history, truncated) {
      candles = [...history];
      for (const piece of pieces) piece.setHistory(truncated);
      publish();
    },
    update(candle) {
      const last = candles.at(-1);
      if (last?.openTime === candle.openTime) {
        candles[candles.length - 1] = candle;
      } else {
        if (last) for (const piece of pieces) piece.close(last);
        candles.push(candle);
      }
      for (const piece of pieces) piece.update(candles.length - 1);
      publish();
    },
    repaint,
    remove() {
      chart.unsubscribeCrosshairMove(onCrosshairMove);
      for (const piece of pieces) piece.remove();
      readings.setState({}, true);
    },
  };
}
