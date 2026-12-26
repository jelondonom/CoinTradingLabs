import type { Candle } from '@coin/shared';
import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  Logical,
  Time,
} from 'lightweight-charts';
import type { ChartColors } from './chart-colors.js';

/** La serie del precio, en cualquiera de sus tres tipos. */
export type PriceSeries = ISeriesApi<'Candlestick' | 'Line' | 'Area'>;

type Draw = Parameters<
  Parameters<IPrimitivePaneRenderer['draw']>[0]['useBitmapCoordinateSpace']
>[0];

/** Largo de la línea que une un número con su vela, y espacio entre los dos. */
const LEADER = 20;
const GAP = 4;

/** Alto que ocupa el logo de TradingView, abajo a la izquierda, contando su margen. */
const LOGO_HEIGHT = 29;

/** Las cifras miden 0,7 veces la letra: con la base a la mitad de eso quedan centradas. */
const HALF_DIGIT = 0.35;

/** Se dibuja en píxeles reales del lienzo: así los bordes salen nítidos con cualquier zoom. */
function viewsOf(draw: Draw): readonly IPrimitivePaneView[] {
  return [{ renderer: () => ({ draw: (target) => target.useBitmapCoordinateSpace(draw) }) }];
}

/** Grosor de una línea de 1 px, en píxeles enteros del lienzo. */
const hairline = (ratio: number) => Math.max(1, Math.floor(ratio));

function boldFont(chart: IChartApi, ratio: number): string {
  const { fontSize, fontFamily } = chart.options().layout;
  return `600 ${fontSize * ratio}px ${fontFamily}`;
}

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
    const last = getLast();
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

  const label = viewsOf(({ context, mediaSize, bitmapSize, ...ratio }) => {
    const last = place(mediaSize.height);
    if (!last) return;
    const { horizontalPixelRatio, verticalPixelRatio } = ratio;
    const { fontSize } = chart.options().layout;
    const height = fontSize + 7;
    const y = Math.min(Math.max(last.y, height / 2), mediaSize.height - height / 2);
    const top = Math.round((y - height / 2) * verticalPixelRatio);
    context.fillStyle = last.color;
    context.fillRect(0, top, bitmapSize.width, Math.round(height * verticalPixelRatio));

    context.font = boldFont(chart, verticalPixelRatio);
    context.fillStyle = getColors().surface;
    context.textAlign = 'left';
    // Empieza donde los números del eje: 5 px de raya y 5/12 de la letra.
    const x = Math.round(5 + (fontSize * 5) / 12) * horizontalPixelRatio;
    const base = Math.round((y + fontSize * HALF_DIGIT) * verticalPixelRatio);
    context.fillText(series.priceFormatter().format(last.price), x, base);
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
): ISeriesPrimitive<Time> {
  const views = viewsOf((scope) => {
    const extremes = findExtremes(chart, series);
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
    context.font = boldFont(chart, verticalPixelRatio);
    context.fillStyle = text;
    // Borde del color del fondo: el número se lee aunque quede encima de una vela.
    context.strokeStyle = surface;
    context.lineJoin = 'round';
    context.lineWidth = 3 * verticalPixelRatio;

    // Con la escala muy apretada no caben los dos: queda el máximo.
    const marks = low.y - high.y < fontSize + 2 ? [high] : [high, low];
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
  });
  return {
    paneViews: () => views,
    // En una gráfica baja, el mínimo caería debajo del logo de TradingView: se le deja su franja.
    autoscaleInfo: () => {
      const { scaleMargins } = series.priceScale().options();
      const { height } = chart.paneSize();
      const needed = LOGO_HEIGHT + chart.options().layout.fontSize / 2 + 2;
      const below = Math.max(0, needed - scaleMargins.bottom * height);
      return { priceRange: null, margins: { above: 0, below } };
    },
  };
}
