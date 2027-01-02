import type { Candle } from '@coin/shared';
import type { IChartApi, UTCTimestamp } from 'lightweight-charts';
import { toChartTime } from './candle-data.js';
import type { DrawingScaleOptions } from './drawing-scale.js';
import type { PriceSeries } from './price-marks.js';

/** El panel del precio, en píxeles. */
export const PANE = { width: 400, height: 300 };

/** Dónde queda en la página. */
export const CORNER = { left: 100, top: 50 };

/**
 * Para las pruebas de los dibujos: una gráfica de BTCUSD en 1m con velas en esos minutos. Cada una ocupa
 * 10 px, y el precio sube desde el borde de abajo: un punto es un píxel. La primera es la número 5, en
 * `x` = 50, porque la serie guarda más velas que el búfer.
 */
export function fakeChart(minutes: readonly number[], { visible = true } = {}) {
  const offset = new Date().getTimezoneOffset();
  const candles = minutes.map((minute) => ({ openTime: minute * 60_000 }) as Candle);
  const times = candles.map(({ openTime }) => toChartTime(openTime, offset));
  const element = Object.assign(new EventTarget(), { getBoundingClientRect: () => CORNER });
  const chart = {
    chartElement: () => element,
    options: () => ({ layout: { fontSize: 11, fontFamily: 'sistema' } }),
    paneSize: () => PANE,
    clearCrosshairPosition: () => undefined,
    timeScale: () => ({
      width: () => PANE.width,
      timeToIndex: (time: UTCTimestamp) => 5 + times.indexOf(time),
      logicalToCoordinate: (index: number) => index * 10,
      coordinateToLogical: (x: number) => Math.round(x / 10),
    }),
  } as unknown as IChartApi;
  const series = {
    options: () => ({ visible }),
    priceToCoordinate: (price: number) => PANE.height - price,
    coordinateToPrice: (y: number) => PANE.height - y,
    priceFormatter: () => ({ format: String }),
  } as unknown as PriceSeries;
  const getCandles = () => candles;
  const options: DrawingScaleOptions = {
    chart,
    series,
    symbol: 'BTCUSD',
    interval: '1m',
    getCandles,
  };
  return { element, options };
}
