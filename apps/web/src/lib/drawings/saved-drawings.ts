import { SYMBOLS, priceSchema, timestampSchema, type InstrumentSymbol } from '@coin/shared';
import { DRAWING_TOOLS, type Drawing, type DrawingPoint, type DrawingTool } from './drawing.js';

/** Cuántos dibujos caben en un símbolo. */
export const MAX_DRAWINGS = 30;

/** Cuántas letras caben en el nombre de un dibujo. */
export const MAX_DRAWING_NAME = 30;

const TOOLS = Object.keys(DRAWING_TOOLS) as DrawingTool[];

/** Los dibujos de cada símbolo, en el orden en que se hicieron. */
export type SavedDrawings = Readonly<Record<InstrumentSymbol, readonly Drawing[]>>;

/** El `id` de un dibujo nuevo: uno más que el más alto. */
export const nextDrawingId = (drawings: readonly Drawing[]) =>
  Math.max(0, ...drawings.map(({ id }) => id)) + 1;

/** Los puntos que pide la herramienta, o nada si falta uno o no sirve. */
function readPoints(tool: DrawingTool, saved: unknown): DrawingPoint[] | undefined {
  const needed = DRAWING_TOOLS[tool];
  const points = (Array.isArray(saved) ? saved : [])
    .slice(0, needed)
    .map(Object)
    .filter(
      ({ time, price }) =>
        timestampSchema.safeParse(time).success && priceSchema.safeParse(price).success,
    )
    .map(({ time, price }) => ({ time, price }));
  return points.length === needed ? points : undefined;
}

/** Los dibujos de un símbolo. El que tiene un punto dañado se salta: no hay cómo adivinarlo. */
function readList(saved: unknown): Drawing[] {
  const drawings: Drawing[] = [];
  const isFree = (id: number) =>
    Number.isSafeInteger(id) && id > 0 && !drawings.some((other) => other.id === id);
  for (const entry of Array.isArray(saved) ? saved.map(Object) : []) {
    if (drawings.length === MAX_DRAWINGS) break;
    const tool = TOOLS.find((known) => known === entry.tool);
    const points = tool && readPoints(tool, entry.points);
    if (!tool || !points) continue;
    const id = isFree(entry.id) ? entry.id : nextDrawingId(drawings);
    const name = typeof entry.name === 'string' && entry.name.trim().slice(0, MAX_DRAWING_NAME);
    const hidden = entry.hidden === true;
    drawings.push({ id, tool, points, ...(name && { name }), ...(hidden && { hidden }) });
  }
  return drawings;
}

/** Los dibujos guardados. Lo guardado puede ser de otra versión o estar dañado. */
export function readDrawings(saved: unknown): SavedDrawings {
  const bySymbol = Object(saved);
  const lists = SYMBOLS.map((symbol) => [symbol, readList(bySymbol[symbol])]);
  return Object.fromEntries(lists);
}
