import {
  CANDLE_INTERVAL_MS,
  getInstrument,
  type Candle,
  type CandleInterval,
  type InstrumentSymbol,
} from '@coin/shared';
import type { IChartApi, Logical } from 'lightweight-charts';
import { barOffset, timeOfBar } from '../../lib/drawings/bar-offset.js';
import type { DrawingPoint } from '../../lib/drawings/drawing.js';
import type { Position, Scale } from '../../lib/drawings/shape.js';
import { toChartTime } from './candle-data.js';
import type { PriceSeries } from './price-marks.js';

export type DrawingScaleOptions = {
  chart: IChartApi;
  series: PriceSeries;
  symbol: InstrumentSymbol;
  interval: CandleInterval;
  getCandles: () => readonly Candle[];
};

/** Pasa de hora y precio a píxeles del panel del precio, y al revés. Sin velas o con el precio oculto, nada. */
export function createDrawingScale(options: DrawingScaleOptions) {
  const { chart, series, symbol, interval, getCandles } = options;
  const { pricePrecision } = getInstrument(symbol);
  const barMs = CANDLE_INTERVAL_MS[interval];
  const offset = new Date().getTimezoneOffset();
  const timeScale = chart.timeScale();

  /** El número de la última vela en la gráfica. Las demás se cuentan desde ella. */
  const findLast = () => {
    const last = series.options().visible ? getCandles().at(-1) : undefined;
    return last ? timeScale.timeToIndex(toChartTime(last.openTime, offset)) : null;
  };

  return {
    getScale(): Scale | undefined {
      const last = findLast();
      if (last === null) return undefined;
      const logicalOf = (time: number) => (last + barOffset(getCandles(), barMs, time)) as Logical;
      return {
        width: timeScale.width(),
        toX: (time) => timeScale.logicalToCoordinate(logicalOf(time)) ?? 0,
        toY: (price) => series.priceToCoordinate(price) ?? 0,
      };
    },
    /** La hora es la de la vela que hay ahí, y el precio, uno que el símbolo puede tener. */
    pointAt({ x, y }: Position): DrawingPoint | undefined {
      const last = findLast();
      const logical = timeScale.coordinateToLogical(x);
      const price = series.coordinateToPrice(y);
      if (last === null || logical === null || price === null) return undefined;
      return {
        time: timeOfBar(getCandles(), barMs, logical - last),
        price: Math.max(Number(price.toFixed(pricePrecision)), 1 / 10 ** pricePrecision),
      };
    },
  };
}
