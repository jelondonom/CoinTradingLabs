import type { InstrumentSymbol, Position } from '@coin/shared';
import { centsNearest } from '../order-ticket/order-math.js';

/** Precio de venta (`bid`) vivo de un símbolo, si llegó algún tick. */
export type BidOf = (symbol: InstrumentSymbol) => number | undefined;

export type PositionValuation = {
  /** Precio con que se valora: el `bid` vivo, o el `marketPrice` del servidor si no hay tick. */
  price: number;
  /** Valor de mercado: `redondear(cantidad × precio)`. */
  value: number;
  /** P&L no realizado: valor de mercado menos lo pagado. */
  pnl: number;
  /** El P&L sobre lo pagado, en %. `null` si lo pagado no es positivo. */
  pnlPct: number | null;
  /** `true` si salió del `bid` vivo y no del último dato del servidor. */
  live: boolean;
};

/**
 * Lo pagado por la cantidad abierta (`costBasis` del motor). La posición no lo trae, pero el
 * servidor la valoró con `redondear(cantidad × marketPrice) − costBasis` (`engine/valuation.ts`),
 * así que se despeja de esos dos datos sin perder el centavo.
 */
export function costBasis(position: Position): number {
  return centsNearest(
    centsNearest(position.quantity * position.marketPrice) - position.unrealizedPnl,
  );
}

/**
 * Valoración de una posición con el mismo cálculo del motor (engine-rules §7), solo para mostrar
 * (ADR-0004): con el `bid` vivo entre eventos; sin ningún tick, con el `marketPrice` y el P&L del
 * servidor tal cual. Como el servidor, un tick viejo sigue sirviendo: es el último precio conocido.
 */
export function valuePosition(position: Position, bid: number | undefined): PositionValuation {
  const paid = costBasis(position);
  const live = bid !== undefined && bid > 0;
  const price = live ? bid : position.marketPrice;
  const value = centsNearest(position.quantity * price);
  const pnl = live ? centsNearest(value - paid) : position.unrealizedPnl;
  return { price, value, pnl, pnlPct: paid > 0 ? (pnl / paid) * 100 : null, live };
}

export type LiveAccount = {
  /** `saldo + Σ valor de mercado`, como el motor. */
  equity: number;
  /** `Σ P&L no realizado` de las posiciones abiertas: la suma exacta de las filas. */
  unrealizedPnl: number;
};

/**
 * Patrimonio y P&L no realizado recalculados con el precio vivo (P1 del Gerente, 2026-12-12). El
 * saldo es el del servidor; cada `account.update` o `position.update` trae los datos nuevos y el
 * cálculo vuelve a partir de ellos.
 */
export function liveAccount(
  balance: number,
  positions: readonly Position[],
  bidOf: BidOf,
): LiveAccount {
  let equity = balance;
  let unrealizedPnl = 0;
  for (const position of positions) {
    const valuation = valuePosition(position, bidOf(position.symbol));
    equity += valuation.value;
    unrealizedPnl += valuation.pnl;
  }
  return { equity: centsNearest(equity), unrealizedPnl: centsNearest(unrealizedPnl) };
}
