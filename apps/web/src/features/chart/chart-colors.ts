/** Variables de `index.css` que lee la gráfica. Están anotadas en `docs/web/propiedad.md`. */
const TOKENS = [
  'up',
  'down',
  'accent',
  'text',
  'muted',
  'line',
  'raised',
  'surface',
  'chart-1',
  'chart-2',
  'chart-3',
  'chart-4',
  'chart-5',
  'chart-6',
] as const;

export type ChartToken = (typeof TOKENS)[number];

/** Los colores de la gráfica en el tema actual, con el nombre de su variable. */
export type ChartColors = Record<ChartToken, string>;

/** Lee los colores de las variables, que cambian con `data-theme` en `<html>`. */
export function readColors(element: HTMLElement): ChartColors {
  const style = getComputedStyle(element);
  const read = (name: string) => style.getPropertyValue(`--${name}`).trim();
  return Object.fromEntries(TOKENS.map((name) => [name, read(name)])) as ChartColors;
}

/** La rejilla va al 60 %, como en el boceto: guía sin competir con las velas. */
export function gridColor({ line }: ChartColors): string {
  return `${line}99`;
}

/**
 * Colores de textos, rejilla, ejes y cursor. Aquí van solo colores: se aplican otra vez con cada
 * tema, y repetir `rightOffset` mandaría la vista a la última vela.
 */
export function layoutColors(colors: ChartColors) {
  const { muted, line, raised } = colors;
  const cursor = { color: muted, labelBackgroundColor: raised };
  return {
    layout: { textColor: muted, panes: { separatorColor: line } },
    grid: { horzLines: { color: gridColor(colors) } },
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
