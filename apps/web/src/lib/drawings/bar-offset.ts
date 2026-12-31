import type { Candle } from '@coin/shared';

/** Las velas de la gráfica, de la más vieja a la más nueva. Al menos una. */
type Bars = readonly Pick<Candle, 'openTime'>[];

/** El puesto de la última vela que abrió en `time` o antes, o −1 si todas abrieron después. */
function findBar(bars: Bars, time: number): number {
  let low = 0;
  let high = bars.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (bars[middle]!.openTime <= time) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/**
 * En qué vela cae `time`, contando desde la última: 0 es la última, −2 la antepenúltima y 3 iría tres
 * velas después. Donde no hay velas, cuenta de a `barMs`, que es lo que dura una.
 *
 * Siempre es una vela entera, porque la librería no ubica nada entre dos. Así, lo que se marcó en la
 * punta de una vela de 1m queda, en 1h, en la vela que la contiene.
 *
 * Cuenta desde la última porque la primera cambia: `CandleBuffer` solo guarda las más nuevas y la
 * gráfica no quita las viejas.
 */
export function barOffset(bars: Bars, barMs: number, time: number): number {
  const last = bars.length - 1;
  const found = findBar(bars, time);
  if (found >= 0 && found < last) return found - last;
  const edge = Math.max(found, 0);
  return edge - last + Math.floor((time - bars[edge]!.openTime) / barMs);
}

/** La hora a la que abre la vela que está a `offset` de la última. Es lo contrario de `barOffset`. */
export function timeOfBar(bars: Bars, barMs: number, offset: number): number {
  const last = bars.length - 1;
  const position = last + offset;
  const edge = Math.min(Math.max(position, 0), last);
  return bars[edge]!.openTime + (position - edge) * barMs;
}
