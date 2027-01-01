import type { OrderTrigger } from '@coin/shared';
import { Dec, dec, type Decimal, type DecimalInput } from './decimal.js';
import { checkPrice, type EngineTick } from './market-order.js';

/** Stop loss y take profit de una posición larga: el precio de cada línea, o `null` si no tiene. */
export type ProtectionLines = {
  stopLoss: DecimalInput | null;
  takeProfit: DecimalInput | null;
};

export type ProtectionInput = {
  /** Hora del servidor, en milisegundos desde epoch. */
  now: number;
  tick: EngineTick | null;
  staleAfterMs: number;
  pricePrecision: number;
  current: ProtectionLines;
  /** El estado completo que se pide: `null` quita la línea. */
  next: ProtectionLines;
};

/** Por qué no sirve una línea; el código del contrato es `invalid_protection` en los tres casos. */
export type InvalidProtection = 'bad_price' | 'wrong_order' | 'already_crossed';

export type ProtectionResult =
  | { status: 'accepted'; stopLoss: Decimal | null; takeProfit: Decimal | null; changed: boolean }
  | { status: 'rejected'; reason: 'no_price' | 'stale_price' }
  | { status: 'rejected'; reason: 'invalid_protection'; detail: InvalidProtection };

/** `positions.stop_loss` y `take_profit` son `NUMERIC(20,8)`: 12 dígitos enteros como máximo. */
const PRICE_LIMIT = new Dec('1e12');

/**
 * El stop loss se dispara con `bid ≤ línea` y el take profit con `bid ≥ línea`. Solo cuenta el
 * `bid`: es el precio al que se vende una posición larga (D-02, D-10).
 */
export function isStopLossCrossed(stopLoss: DecimalInput, bid: DecimalInput): boolean {
  return dec(bid).lte(dec(stopLoss));
}

export function isTakeProfitCrossed(takeProfit: DecimalInput, bid: DecimalInput): boolean {
  return dec(bid).gte(dec(takeProfit));
}

/** La línea que cruzó un precio. */
export type CrossedLine = { trigger: OrderTrigger; price: Decimal };

/** Qué línea cruza este `bid`, o `null`. Nunca son las dos: el stop loss va por debajo. */
export function findCrossedLine(lines: ProtectionLines, bid: DecimalInput): CrossedLine | null {
  if (lines.stopLoss !== null && isStopLossCrossed(lines.stopLoss, bid)) {
    return { trigger: 'stop_loss', price: dec(lines.stopLoss) };
  }
  if (lines.takeProfit !== null && isTakeProfitCrossed(lines.takeProfit, bid)) {
    return { trigger: 'take_profit', price: dec(lines.takeProfit) };
  }
  return null;
}

/**
 * Decide si se pueden fijar estas líneas (`docs/engine-rules.md` §13). Función pura.
 *
 * Solo una línea nueva o movida necesita precio vigente y se compara con él: así quitar una línea
 * siempre se puede, aunque no haya precio y aunque la otra se quede donde está.
 */
export function checkProtection(input: ProtectionInput): ProtectionResult {
  const { current, next } = input;
  const stopLoss = next.stopLoss === null ? null : dec(next.stopLoss);
  const takeProfit = next.takeProfit === null ? null : dec(next.takeProfit);

  for (const line of [stopLoss, takeProfit]) {
    if (line && !isValidPrice(line, input.pricePrecision)) return invalid('bad_price');
  }
  if (stopLoss && takeProfit && stopLoss.gte(takeProfit)) return invalid('wrong_order');

  const stopLossChanged = !sameLine(stopLoss, current.stopLoss);
  const takeProfitChanged = !sameLine(takeProfit, current.takeProfit);
  const newStopLoss = stopLossChanged ? stopLoss : null;
  const newTakeProfit = takeProfitChanged ? takeProfit : null;
  if (newStopLoss || newTakeProfit) {
    const price = checkPrice(input);
    if ('status' in price) return price;
    if (
      (newStopLoss && isStopLossCrossed(newStopLoss, price.bid)) ||
      (newTakeProfit && isTakeProfitCrossed(newTakeProfit, price.bid))
    ) {
      return invalid('already_crossed');
    }
  }
  return {
    status: 'accepted',
    stopLoss,
    takeProfit,
    changed: stopLossChanged || takeProfitChanged,
  };
}

function invalid(detail: InvalidProtection): ProtectionResult {
  return { status: 'rejected', reason: 'invalid_protection', detail };
}

function isValidPrice(price: Decimal, pricePrecision: number): boolean {
  return (
    price.isFinite() &&
    price.gt(0) &&
    price.lt(PRICE_LIMIT) &&
    price.decimalPlaces() <= pricePrecision
  );
}

function sameLine(next: Decimal | null, current: DecimalInput | null): boolean {
  if (next === null || current === null) return next === current;
  return next.eq(dec(current));
}
