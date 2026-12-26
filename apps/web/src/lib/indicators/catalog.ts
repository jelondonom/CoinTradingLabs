import { adx } from './adx.js';
import { bollinger } from './bollinger.js';
import { ema } from './ema.js';
import type { Indicator, IndicatorCandle, IndicatorParams, IndicatorPoint } from './indicator.js';
import { macd } from './macd.js';
import { rsi } from './rsi.js';
import { sma } from './sma.js';
import { squeeze } from './squeeze.js';
import { volume } from './volume.js';

/**
 * Indicadores disponibles. Su definición es la de TA-Lib 0.8.4 (D-40) y está en
 * `docs/qa/indicadores-referencia.md`.
 */
export const INDICATORS = {
  sma,
  ema,
  bollinger,
  rsi,
  macd,
  adx,
  squeeze,
  volume,
} satisfies Record<string, Indicator>;

export type IndicatorId = keyof typeof INDICATORS;

/**
 * Valores de un indicador: una posición por vela, `null` al inicio mientras falten datos. Para seguir
 * en vivo, o si el historial viene recortado, usa `INDICATORS[id].create()`.
 */
export function calculate(
  id: IndicatorId,
  params: IndicatorParams,
  candles: readonly IndicatorCandle[],
): (IndicatorPoint | null)[] {
  const calculator = INDICATORS[id].create(params);
  return candles.map((candle) => calculator.next(candle));
}
