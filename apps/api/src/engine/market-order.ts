import { MAX_TICK_FUTURE_MS, MIN_ORDER_USD } from '@coin/shared';
import {
  Dec,
  ZERO,
  dec,
  roundMoney,
  roundMoneyDown,
  roundMoneyUp,
  roundPrice,
  type Decimal,
  type DecimalInput,
} from './decimal.js';

/** Motivos de rechazo, en el orden en que se evalúan (ver `docs/engine-rules.md`, sección 5). */
export type RejectReason =
  | 'market_closed'
  | 'no_price'
  | 'stale_price'
  | 'invalid_quantity'
  | 'below_minimum'
  | 'insufficient_funds'
  | 'insufficient_position';

export type EngineTick = {
  bid: DecimalInput;
  ask: DecimalInput;
  /** Marca de tiempo del tick, en milisegundos desde epoch. */
  ts: number;
};

/** Posición larga abierta de la cuenta en el símbolo de la orden. */
export type OpenPosition = {
  quantity: DecimalInput;
  costBasis: DecimalInput;
  realizedPnl: DecimalInput;
};

export type MarketOrderInput = {
  /** Hora del servidor, en milisegundos desde epoch. El motor no lee el reloj. */
  now: number;
  /** Ventana de la competencia: se opera en `[startsAt, endsAt)`. */
  window: { startsAt: number; endsAt: number };
  instrument: { tradable: boolean; quantityPrecision: number; minQuantity: DecimalInput };
  /** Último tick del servidor, o `null` si el símbolo aún no tiene precio. */
  tick: EngineTick | null;
  /**
   * Antigüedad máxima del tick, en milisegundos. La API pasa `staleAfterMs(symbol)` de
   * `@coin/shared` (D-11): el mismo umbral con el que market-data marca el precio obsoleto.
   */
  staleAfterMs: number;
  balance: DecimalInput;
  position: OpenPosition | null;
  side: 'buy' | 'sell';
  quantity: DecimalInput;
};

export type PositionAfter = {
  quantity: Decimal;
  costBasis: Decimal;
  avgEntryPrice: Decimal;
  /** P&L realizado acumulado de la posición. */
  realizedPnl: Decimal;
  closed: boolean;
};

export type MarketOrderRejected = { status: 'rejected'; reason: RejectReason };

export type MarketOrderFilled = {
  status: 'filled';
  /** `ask` en compras, `bid` en ventas. */
  price: Decimal;
  /** `cantidad × precio`, en centavos. */
  notional: Decimal;
  /** Asiento contable: negativo en compras, positivo en ventas. */
  ledgerAmount: Decimal;
  balanceAfter: Decimal;
  /** P&L realizado por esta ejecución. Cero en compras. */
  realizedPnl: Decimal;
  position: PositionAfter;
};

export type MarketOrderResult = MarketOrderRejected | MarketOrderFilled;

function reject(reason: RejectReason): MarketOrderRejected {
  return { status: 'rejected', reason };
}

type MarketCheckInput = Pick<MarketOrderInput, 'now' | 'window' | 'tick' | 'staleAfterMs'> & {
  instrument: Pick<MarketOrderInput['instrument'], 'tradable'>;
};

/**
 * Filas 3 y 4 de `docs/engine-rules.md` §5: precio vigente. La usan las órdenes y las líneas de stop
 * loss y take profit (§13).
 */
export function checkPrice(
  input: Pick<MarketOrderInput, 'now' | 'tick' | 'staleAfterMs'>,
): { status: 'rejected'; reason: 'no_price' | 'stale_price' } | { bid: Decimal; ask: Decimal } {
  const { now, tick } = input;
  if (!tick) return { status: 'rejected', reason: 'no_price' };
  const bid = dec(tick.bid);
  const ask = dec(tick.ask);
  if (!bid.isFinite() || !ask.isFinite() || bid.lte(0) || ask.lt(bid)) {
    return { status: 'rejected', reason: 'no_price' };
  }
  if (now - tick.ts > input.staleAfterMs) return { status: 'rejected', reason: 'stale_price' };
  // Un tick del futuro tampoco es confiable: sin esto seguiría vigente aunque el feed se caiga.
  if (tick.ts - now > MAX_TICK_FUTURE_MS) return { status: 'rejected', reason: 'stale_price' };
  return { bid, ask };
}

/**
 * Filas 1 a 4 de `docs/engine-rules.md` §5: mercado abierto y precio vigente. Devuelve el `bid` y
 * el `ask` del tick, o el rechazo.
 */
export function checkMarket(
  input: MarketCheckInput,
): MarketOrderRejected | { bid: Decimal; ask: Decimal } {
  const { now, window, instrument } = input;

  if (!instrument.tradable) return reject('market_closed');
  if (now < window.startsAt || now >= window.endsAt) return reject('market_closed');
  return checkPrice(input);
}

/**
 * Cantidad de una orden por monto (D-09): `amountUsd / precio`, con `quantityPrecision` decimales,
 * redondeada hacia abajo. Así `cantidad × precio ≤ amountUsd`.
 */
export function quantityForAmount(
  amountUsd: DecimalInput,
  price: DecimalInput,
  quantityPrecision: number,
): Decimal {
  const amount = dec(amountUsd);
  const divisor = dec(price);
  if (!amount.isFinite() || amount.lte(0) || !divisor.isFinite() || divisor.lte(0)) return ZERO;
  return amount.div(divisor).toDecimalPlaces(quantityPrecision, Dec.ROUND_DOWN);
}

export type AmountOrderInput = Omit<MarketOrderInput, 'quantity'> & {
  /** Monto en USD que el participante quiere comprar o vender (D-09). */
  amountUsd: DecimalInput;
};

export type AmountOrderResult = {
  /**
   * Cantidad calculada con la que se evaluó la orden. 0 si no había precio con qué calcularla
   * (`market_closed`, `no_price`, `stale_price`) o si el monto no alcanza una unidad de
   * `quantityPrecision`.
   */
  quantity: Decimal;
  result: MarketOrderResult;
};

/**
 * Orden market por monto (D-09). Sin precio vigente no hay cantidad: se rechaza como cualquier
 * orden. Con precio, la cantidad sale de `quantityForAmount` con el precio de ejecución (`ask` en
 * compras, `bid` en ventas) y la orden sigue exactamente como una por cantidad: `invalid_quantity`,
 * D-01 (redondeo en contra y mínimo de 10 USD), saldo y posición.
 *
 * Una venta por más que la posición da `insufficient_position`: no se recorta (T2, Gerente,
 * 2026-12-06). Vender todo va por `POST /positions/:id/close` (D-31).
 */
export function executeAmountOrder(input: AmountOrderInput): AmountOrderResult {
  const market = checkMarket(input);
  if ('status' in market) return { quantity: ZERO, result: market };

  const { amountUsd, ...rest } = input;
  const price = input.side === 'buy' ? market.ask : market.bid;
  const quantity = quantityForAmount(amountUsd, price, input.instrument.quantityPrecision);
  return { quantity, result: executeMarketOrder({ ...rest, quantity }) };
}

/**
 * Ejecuta una orden market contra el último tick. Función pura: no lee reloj, red ni base.
 * V0: solo largos, 1:1, sin comisiones. Una venta solo reduce o cierra una posición larga.
 */
export function executeMarketOrder(input: MarketOrderInput): MarketOrderResult {
  const { instrument, side } = input;

  const market = checkMarket(input);
  if ('status' in market) return market;
  const { bid, ask } = market;

  const quantity = dec(input.quantity);
  if (
    !quantity.isFinite() ||
    quantity.lte(0) ||
    quantity.decimalPlaces() > instrument.quantityPrecision ||
    quantity.lt(dec(instrument.minQuantity))
  ) {
    return reject('invalid_quantity');
  }

  const balance = dec(input.balance);
  const held = input.position ? dec(input.position.quantity) : ZERO;
  const costBasis = input.position ? dec(input.position.costBasis) : ZERO;
  const accumulatedPnl = input.position ? dec(input.position.realizedPnl) : ZERO;

  // D-01: el redondeo va siempre en contra del participante, así ninguna secuencia de órdenes
  // a precio fijo crea dinero (DEF-001). Compra al techo del centavo, venta al piso.
  const notional =
    side === 'buy' ? roundMoneyUp(quantity.times(ask)) : roundMoneyDown(quantity.times(bid));
  // Cerrar toda la posición siempre se permite: si no, una posición que vale menos del mínimo
  // quedaría atrapada (decisión del Gerente, 2026-11-18).
  const closesPosition = side === 'sell' && quantity.eq(held);
  // El mínimo viene del contrato (`MIN_ORDER_USD`, D-01): la web y el motor usan el mismo valor.
  if (notional.lt(MIN_ORDER_USD) && !closesPosition) return reject('below_minimum');

  if (side === 'buy') {
    if (notional.gt(balance)) return reject('insufficient_funds');

    const newQuantity = held.plus(quantity);
    const newCostBasis = costBasis.plus(notional);
    return {
      status: 'filled',
      price: ask,
      notional,
      ledgerAmount: notional.negated(),
      balanceAfter: balance.minus(notional),
      realizedPnl: ZERO,
      position: {
        quantity: newQuantity,
        costBasis: newCostBasis,
        avgEntryPrice: roundPrice(newCostBasis.div(newQuantity)),
        realizedPnl: accumulatedPnl,
        closed: false,
      },
    };
  }

  if (held.lte(0) || quantity.gt(held)) return reject('insufficient_position');

  // Al cerrar se libera todo el costo: así no queda un residuo de centavos en la posición.
  const releasedCost = closesPosition ? costBasis : roundMoney(costBasis.times(quantity).div(held));
  const realizedPnl = notional.minus(releasedCost);

  return {
    status: 'filled',
    price: bid,
    notional,
    ledgerAmount: notional,
    balanceAfter: balance.plus(notional),
    realizedPnl,
    position: {
      quantity: held.minus(quantity),
      costBasis: costBasis.minus(releasedCost),
      // El precio promedio no cambia al vender.
      avgEntryPrice: roundPrice(costBasis.div(held)),
      realizedPnl: accumulatedPnl.plus(realizedPnl),
      closed: closesPosition,
    },
  };
}
