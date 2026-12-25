/**
 * Las fórmulas de control de QA coinciden con TA-Lib 0.8.4 y cumplen las propiedades de cada
 * indicador. Así sirven para juzgar a las de `apps/web`.
 */
import {
  checkAdx,
  checkBollinger,
  checkEma,
  checkMacd,
  checkRsi,
  checkSma,
  checkSqueeze,
} from './checks.js';
import { adx, bollinger, ema, macd, rsi, sma, squeeze } from './control.js';

checkSma('control', sma);
checkEma('control', ema);
checkBollinger('control', bollinger);
checkRsi('control', rsi);
checkMacd('control', macd);
checkAdx('control', adx);
checkSqueeze('control', squeeze);
