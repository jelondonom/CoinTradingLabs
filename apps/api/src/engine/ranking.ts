import { Decimal } from 'decimal.js';
import { dec, type DecimalInput } from './decimal.js';
import { marketValue } from './valuation.js';

/** Posición de una cuenta en el instante del ranking. */
export type StandingPosition = {
  symbol: string;
  quantity: DecimalInput;
  /** Dinero pagado por la cantidad abierta: el valor de la posición si el símbolo no tiene tick. */
  costBasis: DecimalInput;
};

/** Lo que el ranking necesita de una cuenta en un instante (en vivo o a la hora de un corte). */
export type Standing = {
  accountId: string;
  displayName: string;
  /** Creación de la cuenta, en ms. */
  createdAt: number;
  initialBalance: DecimalInput;
  balance: DecimalInput;
  positions: readonly StandingPosition[];
  /** Órdenes ejecutadas (fills) hasta ese instante. */
  fillCount: number;
  /** Hora del último fill hasta ese instante, en ms; `null` sin fills. */
  lastFillAt: number | null;
};

export type RankedStanding = {
  accountId: string;
  displayName: string;
  /** Desde 1, seguidos y sin repetir. */
  rank: number;
  /** Saldo más el valor de mercado de las posiciones, en centavos. */
  equity: Decimal;
  /** Retorno como fracción con 6 decimales, truncado hacia −∞ (0.051234 = 5,1234 %). */
  returnFraction: Decimal;
};

/**
 * Retorno del ranking (D-25): `(equity − saldo inicial) / saldo inicial`, como fracción con 6
 * decimales truncada hacia −∞, en contra del participante (D-01). En porcentaje son 4 decimales:
 * 5,12349 % → 5,1234 % y −5,12341 % → −5,1235 %.
 */
export function rankingReturn(equityValue: DecimalInput, initialBalance: DecimalInput): Decimal {
  const initial = dec(initialBalance);
  if (initial.lte(0)) throw new RangeError('El saldo inicial debe ser mayor que cero.');
  return dec(equityValue).minus(initial).div(initial).toDecimalPlaces(6, Decimal.ROUND_FLOOR);
}

/**
 * Equity de una cuenta (§7): saldo más cada posición al `bid`. Un símbolo sin tick se valora a su
 * costo (P&L no realizado cero).
 */
export function standingEquity(
  standing: Pick<Standing, 'balance' | 'positions'>,
  bids: ReadonlyMap<string, DecimalInput>,
): Decimal {
  let total = dec(standing.balance);
  for (const position of standing.positions) {
    if (dec(position.quantity).lte(0)) continue;
    const bid = bids.get(position.symbol);
    total = total.plus(
      bid !== undefined && dec(bid).gt(0)
        ? marketValue(position.quantity, bid)
        : dec(position.costBasis),
    );
  }
  return total;
}

/**
 * Ordena las cuentas con el desempate de D-25 y les da puesto:
 * 1. mayor retorno (ya truncado: dos cuentas con el mismo retorno a 4 decimales en % empatan);
 * 2. menos fills;
 * 3. el último fill más temprano (sin fills, la creación de la cuenta);
 * 4. R3 (Gerente, 2026-12-12): la cuenta creada primero y, si también empatan, el `id`.
 */
export function rankStandings(
  standings: readonly Standing[],
  bids: ReadonlyMap<string, DecimalInput>,
): RankedStanding[] {
  const valued = standings.map((standing) => {
    const equity = standingEquity(standing, bids);
    return {
      standing,
      equity,
      returnFraction: rankingReturn(equity, standing.initialBalance),
      reachedAt: standing.lastFillAt ?? standing.createdAt,
    };
  });
  valued.sort(
    (a, b) =>
      b.returnFraction.comparedTo(a.returnFraction) ||
      a.standing.fillCount - b.standing.fillCount ||
      a.reachedAt - b.reachedAt ||
      a.standing.createdAt - b.standing.createdAt ||
      (a.standing.accountId < b.standing.accountId ? -1 : 1),
  );
  return valued.map((item, index) => ({
    accountId: item.standing.accountId,
    displayName: item.standing.displayName,
    rank: index + 1,
    equity: item.equity,
    returnFraction: item.returnFraction,
  }));
}
