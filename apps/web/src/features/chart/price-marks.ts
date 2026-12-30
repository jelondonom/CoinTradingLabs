import type { Candle } from '@coin/shared';
import type { IChartApi, ISeriesApi, ISeriesPrimitive, Logical, Time } from 'lightweight-charts';
import type { ChartColors } from './chart-colors.js';
import { HALF_DIGIT, drawAxisLabel, fontOf, hairline, viewsOf } from './draw.js';
import { DIVIDER_COVER, LOGO } from './pane-heights.js';

/** La serie del precio, en cualquiera de sus tres tipos. */
export type PriceSeries = ISeriesApi<'Candlestick' | 'Line' | 'Area'>;

/** Con el panel de un indicador ampliado, el precio se oculta. La librería seguiría pintando sus marcas. */
const isShown = (series: PriceSeries) => series.options().visible;

/** Largo de la línea que une un número con su vela, y espacio entre los dos. */
const LEADER = 20;
const GAP = 4;

/** La parte del alto que conservan las velas. Con menos, la franja del logo no se aparta. */
const MIN_CANDLES = 1 / 3;

/**
 * El último precio: una línea punteada y su etiqueta en el eje. Las de la librería no sirven. La
 * etiqueta elige sola blanco o negro, que no siempre se lee, y con la vista en el pasado muestra el
 * cierre de la última vela visible.
 */
export function createLastPrice(
  chart: IChartApi,
  series: PriceSeries,
  getLast: () => Candle | undefined,
  getColors: () => ChartColors,
): ISeriesPrimitive<Time> {
  /** Dónde va y de qué color, o nada si no cabe en la escala: en el borde parecería el precio de ahí. */
  const place = (height: number) => {
    const last = isShown(series) ? getLast() : undefined;
    const y = last ? series.priceToCoordinate(last.close) : null;
    if (!last || y === null || y < 0 || y > height) return undefined;
    const { up, down } = getColors();
    return { y, color: last.close >= last.open ? up : down, price: last.close };
  };

  const line = viewsOf(({ context, mediaSize, bitmapSize, ...ratio }) => {
    const last = place(mediaSize.height);
    if (!last) return;
    const { horizontalPixelRatio, verticalPixelRatio } = ratio;
    const thickness = hairline(verticalPixelRatio);
    const y = Math.round(last.y * verticalPixelRatio) + (thickness % 2) / 2;
    context.strokeStyle = last.color;
    context.lineWidth = thickness;
    context.setLineDash([2 * horizontalPixelRatio, 3 * horizontalPixelRatio]);
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(bitmapSize.width, y);
    context.stroke();
  });

  const label = viewsOf((scope) => {
    const axisHeight = scope.mediaSize.height;
    const last = place(axisHeight);
    if (!last) return;
    const height = chart.options().layout.fontSize + 7;
    drawAxisLabel(scope, chart, {
      y: Math.min(Math.max(last.y, height / 2), axisHeight - height / 2),
      height,
      text: series.priceFormatter().format(last.price),
      background: last.color,
      color: getColors().surface,
    });
  });

  return { paneViews: () => line, priceAxisPaneViews: () => label };
}

type Extreme = { index: Logical; price: number };

/**
 * La vela más alta y la más baja de las que se ven. En línea y área cuenta el cierre. Si empatan queda
 * la primera: así el número no salta a la vela que se está formando.
 */
function findExtremes(chart: IChartApi, series: PriceSeries): [Extreme, Extreme] | undefined {
  const range = chart.timeScale().getVisibleLogicalRange();
  if (!range) return undefined;
  let high: Extreme | undefined;
  let low: Extreme | undefined;
  // Al redondear entran solo las velas con el centro a la vista, que es de donde sale la mecha.
  const to = Math.round(range.to);
  for (let position = Math.round(range.from); position <= to; position++) {
    const index = position as Logical;
    const bar = series.dataByIndex(index);
    if (!bar || !('high' in bar || 'value' in bar)) continue;
    const top = 'high' in bar ? bar.high : bar.value;
    const bottom = 'low' in bar ? bar.low : bar.value;
    if (!high || top > high.price) high = { index, price: top };
    if (!low || bottom < low.price) low = { index, price: bottom };
  }
  return high && low ? [high, low] : undefined;
}

/** Escribe el máximo y el mínimo de lo que se ve, unidos a su vela por una línea. */
export function createExtremes(
  chart: IChartApi,
  series: PriceSeries,
  getColors: () => ChartColors,
  /** Alto de la leyenda que hay sobre el precio. */
  getLegendHeight: () => number,
): ISeriesPrimitive<Time> {
  /**
   * Lo que queda libre, además de los márgenes de la escala: arriba, la franja de la leyenda, y
   * abajo, la del logo de TradingView. Ahí los números quedarían tapados. Con más paneles, la
   * librería pone el logo en el último, y aquí solo estorba el divisor. `fits` dice si la franja de
   * abajo cupo.
   */
  const getRoom = () => {
    const { scaleMargins } = series.priceScale().options();
    const { height } = chart.paneSize();
    const halfNumber = chart.options().layout.fontSize / 2 + 2;
    const top = scaleMargins.top * height;
    const bottom = scaleMargins.bottom * height;
    // Con una leyenda larga en una gráfica baja, las velas conservan la mitad.
    const legend = Math.max(Math.min(getLegendHeight() + halfNumber, height / 2), top);
    const logo = (chart.panes().length > 1 ? DIVIDER_COVER : LOGO.height) + halfNumber;
    const fits = height - legend - logo >= height * MIN_CANDLES;
    return { above: legend - top, below: fits ? Math.max(0, logo - bottom) : 0, fits };
  };

  const views = viewsOf((scope) => {
    const extremes = isShown(series) && findExtremes(chart, series);
    if (!extremes) return;
    const place = ({ index, price }: Extreme) => ({
      x: chart.timeScale().logicalToCoordinate(index) ?? 0,
      y: series.priceToCoordinate(price) ?? 0,
      text: series.priceFormatter().format(price),
    });
    const high = place(extremes[0]);
    const low = place(extremes[1]);

    const { context, mediaSize, horizontalPixelRatio, verticalPixelRatio } = scope;
    const { fontSize } = chart.options().layout;
    const { text, surface } = getColors();
    context.font = fontOf(chart, verticalPixelRatio);
    context.fillStyle = text;
    // Borde del color del fondo: el número se lee aunque quede encima de una vela.
    context.strokeStyle = surface;
    context.lineJoin = 'round';
    context.lineWidth = 3 * verticalPixelRatio;

    // Con la escala muy apretada no caben los dos, y sin su franja, el logo taparía el mínimo.
    const both = low.y - high.y >= fontSize + 2 && getRoom().fits;
    const marks = both ? [high, low] : [high];
    for (const mark of marks) {
      // Hacia el centro, que es donde siempre hay espacio.
      const side = mark.x > mediaSize.width / 2 ? -1 : 1;
      const top = Math.round(mark.y * verticalPixelRatio);
      const start = Math.round(mark.x * horizontalPixelRatio);
      const length = Math.round(side * LEADER * horizontalPixelRatio);
      context.fillRect(start, top, length, hairline(verticalPixelRatio));

      context.textAlign = side < 0 ? 'right' : 'left';
      const x = (mark.x + side * (LEADER + GAP)) * horizontalPixelRatio;
      const base = Math.round(top + fontSize * HALF_DIGIT * verticalPixelRatio);
      context.strokeText(mark.text, x, base);
      context.fillText(mark.text, x, base);
    }
    // Encima de las líneas de los indicadores, que van sobre las velas.
  }, 'top');
  return {
    paneViews: () => views,
    autoscaleInfo: () => {
      const { above, below } = getRoom();
      return { priceRange: null, margins: { above, below } };
    },
  };
}
