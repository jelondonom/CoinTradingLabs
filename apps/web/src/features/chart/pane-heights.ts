/** Lo que un divisor tapa de cada uno de los dos paneles que separa, en píxeles. */
export const DIVIDER_COVER = 4;

/** Con el dedo, lo que la zona que agarra un divisor entra en cada panel, en `rem`. */
export const DIVIDER_REACH = 1.375;

/**
 * La esquina de abajo a la izquierda del último panel, donde va el logo de TradingView. Nada la puede
 * tapar. Mide 35 × 19 y su margen, 10; de alto lleva uno más, porque la librería redondea los paneles.
 */
export const LOGO = { width: 45, height: 30 };

/** Con menos alto que este, en `rem`, la leyenda de un panel va sin valores en celular: taparían sus líneas. */
export const VALUES_HEIGHT = 5;

/**
 * Lo que las líneas de un panel dejan libre arriba para su leyenda, en píxeles. En celular baja más,
 * porque su nombre se toca. En un panel bajo es solo una parte del alto.
 */
export function legendRoom(height: number, rem: number, isDesktop: boolean): number {
  if (!isDesktop && height >= VALUES_HEIGHT * rem) return 2.5 * rem;
  return Math.min(1.65 * rem, height * 0.3);
}

/** Lo mínimo que mide un panel, en `rem`: el del precio y el de un indicador. */
const MIN_PRICE = 5;
const MIN_INDICATOR = 3.5;

/** Si no caben los dos mínimos, la parte que cada uno conserva del alto que comparten. */
const MIN_PART = 0.4;

type Size = {
  /** Lo que miden todos los paneles juntos, en píxeles. */
  total: number;
  /** Píxeles de un `rem`. */
  rem: number;
};

/**
 * Los altos después de mover `delta` píxeles hacia abajo el divisor de arriba del panel `pane`.
 * Solo cambian ese panel y el de encima, y ninguno baja de su mínimo: por más que se arrastre, la
 * gráfica del precio no desaparece.
 */
export function moveDivider(
  weights: readonly number[],
  pane: number,
  delta: number,
  { total, rem }: Size,
): readonly number[] {
  const perPixel = weights.reduce((sum, weight) => sum + weight, 0) / total;
  const both = weights[pane - 1]! + weights[pane]!;
  const least = (size: number) => Math.min(size * rem * perPixel, both * MIN_PART);
  const minAbove = least(pane === 1 ? MIN_PRICE : MIN_INDICATOR);
  const minBelow = least(MIN_INDICATOR);
  const below = Math.min(Math.max(weights[pane]! - delta * perPixel, minBelow), both - minAbove);
  return weights.map((weight, i) => {
    if (i === pane) return below;
    return i === pane - 1 ? both - below : weight;
  });
}
