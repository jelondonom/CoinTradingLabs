import type { IChartApi, ISeriesApi, ISeriesPrimitive, Logical, Time } from 'lightweight-charts';
import { gridColor, type ChartColors } from './chart-colors.js';
import { drawAxisLabel, drawAxisText, fontOf, hairline, viewsOf } from './draw.js';
import { DIVIDER_COVER } from './pane-heights.js';

/** Serie de una línea o de unas barras de un indicador. */
export type IndicatorSeries = ISeriesApi<'Line'> | ISeriesApi<'Histogram'>;

/** El valor de una línea en la última vela. */
export type ValueLabel = { value: number; text: string; color: string };

/** Radio del punto de compresión, y separación entre velas desde la que cabe uno por vela. */
const DOT_RADIUS = 2.5;
const DOT_SPACING = 5;

/**
 * Centros de unas etiquetas de alto `height` para que ninguna tape a otra y quepan entre `top` y
 * `bottom`. Conserva el orden de arriba abajo.
 */
export function spreadLabels(
  centers: readonly number[],
  height: number,
  { top, bottom }: { top: number; bottom: number },
): number[] {
  const placed = [...centers];
  const downward = centers.map((_, i) => i).sort((a, b) => centers[a]! - centers[b]!);
  let edge = top;
  for (const i of downward) {
    placed[i] = Math.max(placed[i]!, edge + height / 2);
    edge = placed[i] + height / 2;
  }
  edge = bottom;
  for (const i of downward.toReversed()) {
    placed[i] = Math.min(placed[i]!, edge - height / 2);
    edge = placed[i] - height / 2;
  }
  return placed;
}

/** En el eje de un panel, el último valor de cada línea. Con `levels`, además, sus rayas fijas. */
export function createPaneMarks(
  chart: IChartApi,
  series: IndicatorSeries,
  levels: readonly number[],
  getLabels: () => readonly ValueLabel[],
  getColors: () => ChartColors,
): ISeriesPrimitive<Time> {
  /** Los de `items` que caben en la escala, con su altura en el panel. */
  const place = <Item>(items: readonly Item[], valueOf: (item: Item) => number, height: number) =>
    items.flatMap((item) => {
      const y = series.priceToCoordinate(valueOf(item));
      return y === null || y < 0 || y > height ? [] : [{ item, y: y as number }];
    });

  const lines = viewsOf(({ context, mediaSize, bitmapSize, verticalPixelRatio }) => {
    context.fillStyle = gridColor(getColors());
    for (const { y } of place(levels, (level) => level, mediaSize.height)) {
      const top = Math.round(y * verticalPixelRatio);
      context.fillRect(0, top, bitmapSize.width, hairline(verticalPixelRatio));
    }
  }, 'bottom');

  const axis = viewsOf((scope) => {
    const { raised, text, muted } = getColors();
    const axisHeight = scope.mediaSize.height;
    // Más bajas que la del precio: en el panel más pequeño caben las tres del ADX.
    const height = chart.options().layout.fontSize + 5;
    const labels = place(getLabels(), ({ value }) => value, axisHeight);
    const centers = spreadLabels(
      labels.map(({ y }) => y),
      height,
      { top: DIVIDER_COVER, bottom: axisHeight - DIVIDER_COVER },
    );
    scope.context.font = fontOf(chart, scope.verticalPixelRatio, 400);
    scope.context.fillStyle = muted;
    for (const { item: level, y } of place(levels, (level) => level, axisHeight)) {
      // Debajo de una etiqueta se vería cortado.
      if (centers.some((center) => Math.abs(center - y) < height)) continue;
      drawAxisText(scope, chart, y, String(level));
    }
    labels.forEach(({ item }, i) => {
      const place = { y: centers[i]!, height, text: item.text };
      drawAxisLabel(scope, chart, { ...place, background: raised, color: text, edge: item.color });
    });
  });

  return { paneViews: () => lines, priceAxisPaneViews: () => axis };
}

/**
 * Un punto por vela en la raya del cero del Squeeze: lleno si hay compresión y hueco si no. Con las
 * velas tan juntas que los puntos se montarían, una franja: gruesa si hay compresión y fina si no.
 */
export function createSqueezeDots(
  chart: IChartApi,
  series: IndicatorSeries,
  /** Da una función que dice, para una posición de la gráfica, el `squeeze` de esa vela. */
  getSqueeze: () => (logical: number) => number | null | undefined,
  getColors: () => { dot: string; surface: string },
): ISeriesPrimitive<Time> {
  const views = viewsOf(({ context, horizontalPixelRatio, verticalPixelRatio }) => {
    const timeScale = chart.timeScale();
    const range = timeScale.getVisibleLogicalRange();
    const zero = series.priceToCoordinate(0);
    if (!range || zero === null) return;

    const squeezeAt = getSqueeze();
    const dots: { x: number; full: boolean }[] = [];
    for (let logical = Math.floor(range.from); logical <= Math.ceil(range.to); logical++) {
      const squeeze = squeezeAt(logical) ?? null;
      const x = timeScale.logicalToCoordinate(logical as Logical);
      if (squeeze !== null && x !== null) dots.push({ x, full: squeeze > 0 });
    }

    const { barSpacing } = timeScale.options();
    const { dot, surface } = getColors();
    if (barSpacing < DOT_SPACING) {
      context.fillStyle = dot;
      let start = 0;
      dots.forEach(({ x, full }, i) => {
        if (dots[i + 1]?.full === full) return;
        const left = Math.round((dots[start]!.x - barSpacing / 2) * horizontalPixelRatio);
        const right = Math.round((x + barSpacing / 2) * horizontalPixelRatio);
        const size = Math.round((full ? 3 : 1) * verticalPixelRatio);
        const top = Math.round(zero * verticalPixelRatio - size / 2);
        context.fillRect(left, top, Math.max(1, right - left), size);
        start = i + 1;
      });
      return;
    }

    // Centrado en un píxel entero, igual que la barra de su vela: así el hueco se ve limpio.
    const y = Math.round(zero * verticalPixelRatio) + 0.5;
    const radius = Math.min(DOT_RADIUS, barSpacing * 0.42);
    const fill = (size: number, color: string, which: typeof dots) => {
      context.fillStyle = color;
      context.beginPath();
      for (const dot of which) {
        const x = Math.round(dot.x * horizontalPixelRatio) + 0.5;
        context.moveTo(x + size * verticalPixelRatio, y);
        context.arc(x, y, size * verticalPixelRatio, 0, 2 * Math.PI);
      }
      context.fill();
    };
    // Un borde del color del fondo lo separa de las barras.
    fill(radius + 1, surface, dots);
    fill(radius, dot, dots);
    fill(
      radius - 1,
      surface,
      dots.filter(({ full }) => !full),
    );
  });
  return { paneViews: () => views };
}
