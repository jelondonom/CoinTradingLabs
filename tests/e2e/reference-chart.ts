/**
 * La gráfica con indicadores ya puestos y velas fijas, sin las que llegan en vivo. El feed simulado no
 * tiene historial, y con dos velas la leyenda casi no tiene números.
 */
import { CANDLE_INTERVAL_MS, type Candle } from '@coin/shared';
import type { Page } from '@playwright/test';
import { readTaLib } from '../indicators/ta-lib.js';
import { SYMBOL, enterAsGuest } from './helpers.js';

const MINUTE = CANDLE_INTERVAL_MS['1m'];

/** Lleva el precio de IBM en 1999 al de `SYMBOL`: así la leyenda mide lo mismo que la de verdad. */
const SCALE = 700;

/** Alcanzan para todos los indicadores, menos para una media de 200. */
export const referenceCandles = readTaLib('sma')
  .candles.slice(0, 120)
  .map(({ open, high, low, close, ...rest }) => ({
    ...rest,
    open: open * SCALE,
    high: high * SCALE,
    low: low * SCALE,
    close: close * SCALE,
  }));

/** Como la gráfica de quien vuelve a entrar. Al recargar, manda lo que haya guardado la web. */
export async function openReferenceChart(
  page: Page,
  indicators: readonly { id: string; params?: Record<string, number> }[],
): Promise<void> {
  await page.addInitScript((chart) => {
    if (localStorage.getItem('coin.chart') === null) localStorage.setItem('coin.chart', chart);
  }, JSON.stringify({ indicators }));

  const last = Math.floor(Date.now() / MINUTE) * MINUTE;
  const candles = referenceCandles.map((candle, i): Candle => {
    const openTime = last - (referenceCandles.length - 1 - i) * MINUTE;
    return { ...candle, symbol: SYMBOL, interval: '1m', openTime };
  });
  await page.route('**/market/candles*', (route) =>
    route.fulfill({ json: { symbol: SYMBOL, interval: '1m', candles } }),
  );
  await page.routeWebSocket('**/ws/market', () => {});

  await enterAsGuest(page);
  // El ratón quedó donde estaba el botón de entrar: sobre la gráfica, la leyenda daría esa vela.
  await page.mouse.move(0, 0);
}
