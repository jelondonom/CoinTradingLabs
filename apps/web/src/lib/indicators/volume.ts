import { createCalculator } from './calculator.js';
import { defineIndicator } from './indicator.js';

/** Volumen: cuánto se negoció en la vela. No se calcula: lo trae la vela. */
export const volume = defineIndicator({
  place: 'pane',
  params: {},
  lines: ['value'],
  create: () => createCalculator((_mode, candle) => ({ value: candle.volume })),
});
