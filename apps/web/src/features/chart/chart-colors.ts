/** Los colores de la gráfica en el tema actual. */
export type ChartColors = {
  text: string;
  grid: string;
  up: string;
  down: string;
  accent: string;
};

/** Lee los colores de las variables de `index.css`, que cambian con `data-theme` en `<html>`. */
export function readColors(element: HTMLElement): ChartColors {
  const style = getComputedStyle(element);
  const read = (name: string) => style.getPropertyValue(name).trim();
  return {
    text: read('--muted'),
    grid: read('--line'),
    up: read('--up'),
    down: read('--down'),
    accent: read('--accent'),
  };
}

/**
 * Colores de textos, rejilla y ejes. Aquí van solo colores: se aplican otra vez con cada tema, y
 * repetir `rightOffset` mandaría la vista a la última vela.
 */
export function layoutColors({ text, grid }: ChartColors) {
  return {
    layout: { textColor: text },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    rightPriceScale: { borderColor: grid },
    timeScale: { borderColor: grid },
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
