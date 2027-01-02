import type { IChartApi } from 'lightweight-charts';
import type { DrawingPoint, Sketch } from '../../lib/drawings/drawing.js';
import { FIBONACCI_RATIOS, retracement } from '../../lib/drawings/fibonacci.js';
import {
  gripsOf,
  linesOf,
  type Line,
  type Position,
  type Scale,
} from '../../lib/drawings/shape.js';
import type { ChartColors } from './chart-colors.js';
import { drawPriceLabel, fontOf, hairline, type Scope } from './draw.js';

/** Radio de los puntos de un dibujo elegido. */
const GRIP_RADIUS = 4.5;

/** Lo que separa el nombre de un nivel de su línea, y del borde donde ella empieza. */
const LABEL_GAP = 4;

const numbers = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1 });

/** "61,8 %": los niveles de Fibonacci, en el orden de `FIBONACCI_RATIOS`. */
const LEVEL_NAMES = FIBONACCI_RATIOS.map((ratio) => `${numbers.format(ratio * 100)}\u00a0%`);

type Pen = {
  chart: IChartApi;
  scale: Scale;
  colors: ChartColors;
  /** Escribe un precio como en el eje. */
  format: (price: number) => string;
};

function drawLines(scope: Scope, color: string, lines: readonly Line[], isDashed: boolean): void {
  const { context, horizontalPixelRatio, verticalPixelRatio } = scope;
  const thickness = hairline(verticalPixelRatio);
  /** Una línea recta va en píxeles enteros: así sale nítida. Una inclinada temblaría al desplazar. */
  const place = (value: number, ratio: number, isStraight: boolean) =>
    isStraight ? Math.round(value * ratio) + (thickness % 2) / 2 : value * ratio;

  context.strokeStyle = color;
  context.lineWidth = thickness;
  context.setLineDash(isDashed ? [6 * horizontalPixelRatio, 4 * horizontalPixelRatio] : []);
  // `square` cierra las esquinas del rectángulo.
  context.lineCap = isDashed ? 'butt' : 'square';
  context.beginPath();
  for (const { from, to } of lines) {
    const toPixels = ({ x, y }: Position) =>
      [
        place(x, horizontalPixelRatio, from.x === to.x),
        place(y, verticalPixelRatio, from.y === to.y),
      ] as const;
    context.moveTo(...toPixels(from));
    context.lineTo(...toPixels(to));
  }
  context.stroke();
  context.setLineDash([]);
}

/** Escribe `texts[i]` encima de donde empieza `lines[i]`. Si empieza fuera del panel, junto al borde. */
function drawNames(
  scope: Scope,
  { chart, colors }: Pen,
  texts: readonly string[],
  lines: readonly Line[],
): void {
  const { context, bitmapSize, horizontalPixelRatio, verticalPixelRatio } = scope;
  const { fontSize } = chart.options().layout;
  const gap = LABEL_GAP * horizontalPixelRatio;
  context.font = fontOf(chart, verticalPixelRatio);
  context.textAlign = 'left';
  context.fillStyle = colors.text;
  // Borde del color del fondo: se lee aunque quede encima de una vela.
  context.strokeStyle = colors.surface;
  context.lineJoin = 'round';
  context.lineWidth = 3 * verticalPixelRatio;
  let above = -Infinity;
  const names = texts
    .map((text, i) => ({ text, ...lines[i]!.from }))
    .filter(({ x }) => x * horizontalPixelRatio < bitmapSize.width);
  for (const { text, x, y } of names.toSorted((a, b) => a.y - b.y)) {
    // Si el dibujo es muy bajo no caben todos: el que se encimaría con otro no se escribe.
    if (y - above < fontSize + 2) continue;
    above = y;
    const start = Math.max(x * horizontalPixelRatio, 0) + gap;
    // Junto al eje, un precio cortado parecería otro.
    const room = bitmapSize.width - context.measureText(text).width - gap;
    const at = [Math.min(start, room), Math.round((y - LABEL_GAP) * verticalPixelRatio)] as const;
    context.strokeText(text, ...at);
    context.fillText(text, ...at);
  }
}

function drawGrips(scope: Scope, { colors }: Pen, grips: readonly Position[]): void {
  const { context, horizontalPixelRatio, verticalPixelRatio } = scope;
  context.fillStyle = colors.surface;
  context.strokeStyle = colors.accent;
  context.lineWidth = 2 * verticalPixelRatio;
  for (const { x, y } of grips) {
    const at = [x * horizontalPixelRatio, y * verticalPixelRatio] as const;
    context.beginPath();
    context.arc(...at, GRIP_RADIUS * verticalPixelRatio, 0, 2 * Math.PI);
    context.fill();
    context.stroke();
  }
}

/** Una cruz en el punto que se está marcando: el dedo lo tapa, y ella sale por los lados. */
export function drawCross(scope: Scope, { scale, colors }: Pen, point: DrawingPoint): void {
  const { width, height } = scope.mediaSize;
  const x = scale.toX(point.time);
  const y = scale.toY(point.price);
  const lines = [
    { from: { x: 0, y }, to: { x: width, y } },
    { from: { x, y: 0 }, to: { x, y: height } },
  ];
  drawLines(scope, colors.muted, lines, true);
}

/** El precio de esa cruz, en el eje. */
export function drawCrossPrice(scope: Scope, pen: Pen, { price }: DrawingPoint): void {
  const { chart, scale, colors, format } = pen;
  drawPriceLabel(scope, chart, {
    y: scale.toY(price),
    text: format(price),
    background: colors.raised,
    color: colors.text,
  });
}

/** Pinta un dibujo. Con `isSelected`, también sus puntos. */
export function drawSketch(scope: Scope, pen: Pen, sketch: Sketch, isSelected: boolean): void {
  const { context, horizontalPixelRatio, verticalPixelRatio } = scope;
  const { scale, colors, format } = pen;
  const { tool, points } = sketch;
  const lines = linesOf(sketch, scale);
  const grips = gripsOf(sketch, scale);

  if (tool === 'rectangle') {
    const [start, end] = grips as [Position, Position];
    context.fillStyle = `${colors.text}14`;
    context.fillRect(
      start.x * horizontalPixelRatio,
      start.y * verticalPixelRatio,
      (end.x - start.x) * horizontalPixelRatio,
      (end.y - start.y) * verticalPixelRatio,
    );
  }
  // Punteada solo la horizontal, que va de borde a borde: una inclinada puede ser larguísima, y sus rayas
  // costarían.
  drawLines(scope, colors.text, lines, tool === 'horizontal');
  if (tool === 'fibonacci') {
    const [start, end] = points.map(({ price }) => price) as [number, number];
    const prices = FIBONACCI_RATIOS.map((ratio) => format(retracement(start, end, ratio)));
    drawNames(
      scope,
      pen,
      prices.map((price, i) => `${LEVEL_NAMES[i]}  ${price}`),
      lines,
    );
  }
  if (isSelected) drawGrips(scope, pen, grips);
}
