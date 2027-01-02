import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  PrimitivePaneViewZOrder,
} from 'lightweight-charts';

type Draw = Parameters<
  Parameters<IPrimitivePaneRenderer['draw']>[0]['useBitmapCoordinateSpace']
>[0];

/** El lienzo de un panel o de su eje, en píxeles reales. */
export type Scope = Parameters<Draw>[0];

/** Las cifras miden 0,7 veces la letra: con la base a la mitad de eso quedan centradas. */
export const HALF_DIGIT = 0.35;

/** Se dibuja en píxeles reales del lienzo: así los bordes salen nítidos con cualquier zoom. */
export function viewsOf(
  draw: Draw,
  zOrder: PrimitivePaneViewZOrder = 'normal',
): readonly IPrimitivePaneView[] {
  return [
    {
      zOrder: () => zOrder,
      renderer: () => ({ draw: (target) => target.useBitmapCoordinateSpace(draw) }),
    },
  ];
}

/** Grosor de una línea de 1 px, en píxeles enteros del lienzo. */
export const hairline = (ratio: number) => Math.max(1, Math.floor(ratio));

export function fontOf(chart: IChartApi, ratio: number, weight = 600): string {
  const { fontSize, fontFamily } = chart.options().layout;
  return `${weight} ${fontSize * ratio}px ${fontFamily}`;
}

/** Escribe `text` donde van los números del eje: 5 px de raya y 5/12 de la letra. */
export function drawAxisText(scope: Scope, chart: IChartApi, y: number, text: string): void {
  const { fontSize } = chart.options().layout;
  scope.context.textAlign = 'left';
  scope.context.fillText(
    text,
    Math.round(5 + (fontSize * 5) / 12) * scope.horizontalPixelRatio,
    Math.round((y + fontSize * HALF_DIGIT) * scope.verticalPixelRatio),
  );
}

type AxisLabel = {
  /** Su centro. */
  y: number;
  height: number;
  text: string;
  background: string;
  color: string;
  /** Borde izquierdo de 3 px, con el color de la línea. */
  edge?: string;
};

/** La de un precio, con el alto de las de la librería. Si no cabe entera, se corre hacia adentro. */
export function drawPriceLabel(
  scope: Scope,
  chart: IChartApi,
  label: Omit<AxisLabel, 'height'>,
): void {
  const height = chart.options().layout.fontSize + 7;
  const y = Math.min(Math.max(label.y, height / 2), scope.mediaSize.height - height / 2);
  drawAxisLabel(scope, chart, { ...label, height, y });
}

/** Etiqueta con un valor, de lado a lado del eje. */
export function drawAxisLabel(scope: Scope, chart: IChartApi, label: AxisLabel): void {
  const { context, bitmapSize, horizontalPixelRatio, verticalPixelRatio } = scope;
  const top = Math.round((label.y - label.height / 2) * verticalPixelRatio);
  const size = Math.round(label.height * verticalPixelRatio);
  context.fillStyle = label.background;
  context.fillRect(0, top, bitmapSize.width, size);
  if (label.edge) {
    context.fillStyle = label.edge;
    context.fillRect(0, top, Math.round(3 * horizontalPixelRatio), size);
  }
  context.font = fontOf(chart, verticalPixelRatio);
  context.fillStyle = label.color;
  drawAxisText(scope, chart, label.y, label.text);
}
