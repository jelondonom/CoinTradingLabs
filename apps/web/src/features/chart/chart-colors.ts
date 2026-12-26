/** Variables de `index.css` que lee la gráfica. Están anotadas en `docs/web/propiedad.md`. */
const TOKENS = ['up', 'down', 'accent', 'text', 'muted', 'line', 'raised', 'surface'] as const;

/** Los colores de la gráfica en el tema actual, con el nombre de su variable. */
export type ChartColors = Record<(typeof TOKENS)[number], string>;

/** Lee los colores de las variables, que cambian con `data-theme` en `<html>`. */
export function readColors(element: HTMLElement): ChartColors {
  const style = getComputedStyle(element);
  const read = (name: string) => style.getPropertyValue(`--${name}`).trim();
  return Object.fromEntries(TOKENS.map((name) => [name, read(name)])) as ChartColors;
}

/**
 * Colores de textos, rejilla, ejes y cursor. Aquí van solo colores: se aplican otra vez con cada
 * tema, y repetir `rightOffset` mandaría la vista a la última vela.
 */
export function layoutColors({ muted, line, raised }: ChartColors) {
  const cursor = { color: muted, labelBackgroundColor: raised };
  return {
    layout: { textColor: muted },
    grid: { vertLines: { color: line }, horzLines: { color: line } },
    crosshair: { vertLine: cursor, horzLine: cursor },
    rightPriceScale: { borderColor: line },
    timeScale: { borderColor: line },
  };
}

export function candleColors({ up, down }: ChartColors) {
  return {
    upColor: up,
    borderUpColor: up,
    wickUpColor: up,
    downColor: down,
    borderDownColor: down,
    wickDownColor: down,
  };
}

export function lineColors({ accent }: ChartColors) {
  return { color: accent };
}

export function areaColors({ accent }: ChartColors) {
  return { lineColor: accent, topColor: `${accent}55`, bottomColor: `${accent}00` };
}
