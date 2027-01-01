import type { Drawing, Sketch } from './drawing.js';
import { FIBONACCI_RATIOS, retracement } from './fibonacci.js';

/** Un lugar en el panel del precio, en píxeles desde su esquina de arriba a la izquierda. */
export type Position = Readonly<{ x: number; y: number }>;

export type Line = Readonly<{ from: Position; to: Position }>;

/** En qué píxel cae cada hora y cada precio. */
export type Scale = Readonly<{
  /** Ancho del panel. */
  width: number;
  toX: (time: number) => number;
  toY: (price: number) => number;
}>;

const flat = (y: number, from: number, to: number): Line => ({
  from: { x: from, y },
  to: { x: to, y },
});

/**
 * Las líneas de un dibujo en la pantalla. Son las que se pintan y las que se pueden tocar. En
 * Fibonacci van primero los niveles, en el orden de `FIBONACCI_RATIOS`, y al final la que une sus dos
 * puntos.
 */
export function linesOf(sketch: Sketch, { width, toX, toY }: Scale): Line[] {
  const {
    tool,
    points: [start, end],
  } = sketch;
  if (!start) return [];
  if (tool === 'horizontal') return [flat(toY(start.price), 0, width)];
  // Con un solo punto todavía no hay nada que pintar.
  if (!end) return [];
  const from = { x: toX(start.time), y: toY(start.price) };
  const to = { x: toX(end.time), y: toY(end.price) };
  switch (tool) {
    case 'trend':
      return [{ from, to }];
    case 'rectangle':
      return [
        flat(from.y, from.x, to.x),
        flat(to.y, from.x, to.x),
        { from, to: { x: from.x, y: to.y } },
        { from: { x: to.x, y: from.y }, to },
      ];
    case 'fibonacci': {
      // Siguen hasta el borde derecho: ahí es donde el precio de hoy se cruza con ellos.
      const left = Math.min(from.x, to.x);
      const right = Math.max(from.x, to.x, width);
      const levels = FIBONACCI_RATIOS.map((ratio) =>
        flat(toY(retracement(start.price, end.price, ratio)), left, right),
      );
      return [...levels, { from, to }];
    }
  }
}

/** Dónde van los puntos que muestra un dibujo elegido. La horizontal lleva uno, en la mitad del panel. */
export function gripsOf({ tool, points }: Sketch, { width, toX, toY }: Scale): Position[] {
  return points.map(({ time, price }) => ({
    x: tool === 'horizontal' ? width / 2 : toX(time),
    y: toY(price),
  }));
}

/**
 * Lo que hay de `at` a una línea: hasta el punto que le queda enfrente, que es su proyección, o hasta la
 * punta más cercana si no hay ninguno.
 * https://en.wikipedia.org/wiki/Distance_from_a_point_to_a_line#Line_defined_by_two_points
 */
function distanceTo({ from, to }: Line, at: Position): number {
  const run = to.x - from.x;
  const rise = to.y - from.y;
  const squared = run ** 2 + rise ** 2;
  // Qué parte de la línea se ha recorrido al llegar a ese punto. Si las dos puntas coinciden, ninguna.
  const part = squared && ((at.x - from.x) * run + (at.y - from.y) * rise) / squared;
  const inside = Math.min(Math.max(part, 0), 1);
  return Math.hypot(from.x + inside * run - at.x, from.y + inside * rise - at.y);
}

const isBetween = (value: number, a: number, b: number) =>
  value >= Math.min(a, b) && value <= Math.max(a, b);

/** Si `at` cae dentro de un rectángulo. */
function covers({ tool, points: [a, b] }: Sketch, { toX, toY }: Scale, at: Position): boolean {
  if (tool !== 'rectangle' || !a || !b) return false;
  return isBetween(at.x, toX(a.time), toX(b.time)) && isBetween(at.y, toY(a.price), toY(b.price));
}

/**
 * El dibujo que se tocó: el que tiene una línea más cerca, a `reach` píxeles o menos. Si no hay ninguna,
 * el rectángulo que haya debajo. Con dos iguales gana el último, que es el que se ve encima.
 */
export function findTouched(
  drawings: readonly Drawing[],
  scale: Scale,
  at: Position,
  reach: number,
): Drawing | undefined {
  const visible = drawings.filter(({ hidden }) => !hidden);
  let nearest: Drawing | undefined;
  let limit = reach;
  for (const drawing of visible) {
    const distance = Math.min(...linesOf(drawing, scale).map((line) => distanceTo(line, at)));
    if (distance > limit) continue;
    nearest = drawing;
    limit = distance;
  }
  return nearest ?? visible.findLast((drawing) => covers(drawing, scale, at));
}
