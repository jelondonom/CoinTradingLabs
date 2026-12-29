/**
 * Reconstrucción propia del ranking (R3, criterio 6 del Go/No-Go), sin usar el código del Backend:
 * solo el libro contable (`ledger_entries`), los `fills` y las cuentas, con SQL propio y aritmética
 * entera (`BigInt`). Sigue `docs/engine-rules.md` §7 y la ruta `GET /leaderboard` (D-25, R3):
 *
 * - saldo: suma de los asientos hasta `at`;
 * - posición: compras menos ventas hasta `at`, valorada a `redondear(cantidad × bid)` (mitad hacia
 *   arriba, a centavos);
 * - retorno: `(equity − saldo inicial) / saldo inicial`, truncado hacia −∞ a 6 decimales de
 *   fracción (4 en %);
 * - orden: mayor retorno, menos fills, último fill más temprano (sin fills, la creación), la
 *   cuenta creada primero y el `id`.
 *
 * `at = null` es el ranking en vivo: todo lo guardado.
 */
import type { Db, Tx } from '../../apps/api/src/db/prisma.js';

export type ReconstructedRow = {
  rank: number;
  accountId: string;
  displayName: string;
  /** Equity en centavos. */
  equityCents: bigint;
  /** Retorno como fracción × 10⁶, truncado hacia −∞ (5,1234 % → 51234). */
  returnMicro: bigint;
  fillCount: number;
};

/** `"12.5"` con escala 2 → `1250n`. Falla si el número trae más decimales que la escala. */
export function scaled(value: string, scale: number): bigint {
  const negative = value.startsWith('-');
  const [whole = '0', fraction = ''] = value.replace(/^[-+]/, '').split('.');
  if (fraction.replace(/0+$/, '').length > scale) {
    throw new Error(`${value} tiene más de ${scale} decimales.`);
  }
  const digits = BigInt(whole + fraction.padEnd(scale, '0').slice(0, scale));
  return negative ? -digits : digits;
}

/** División entera hacia −∞ (`BigInt` trunca hacia cero). */
export function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}

/** Valor de mercado en centavos: `cantidad × bid`, redondeado a centavos con la mitad hacia arriba. */
export function marketValueCents(quantity: string, bid: string): bigint {
  const product = scaled(quantity, 8) * scaled(bid, 2); // escala 10¹⁰
  if (product < 0n) throw new Error('Solo hay posiciones largas (1:1, sin cortos).');
  return (product + 50_000_000n) / 100_000_000n;
}

export function returnMicro(equityCents: bigint, initialCents: bigint): bigint {
  return floorDiv((equityCents - initialCents) * 1_000_000n, initialCents);
}

type AccountRow = { id: string; createdAt: Date; initialBalance: unknown; displayName: string };

/**
 * Ranking de la competencia a la hora `at` (o en vivo con `null`), con los `bids` dados por
 * símbolo. Una posición abierta sin `bid` hace fallar la reconstrucción: la auditoría no adivina
 * precios.
 */
export async function reconstructRanking(
  db: Db | Tx,
  competitionId: string,
  at: Date | null,
  bids: ReadonlyMap<string, string>,
): Promise<ReconstructedRow[]> {
  const until = at ?? new Date('9999-12-31T00:00:00Z');
  const accounts = await db.$queryRaw<AccountRow[]>`
    SELECT a.id::text AS "id", a.created_at AS "createdAt", a.initial_balance::text AS "initialBalance",
           u.display_name AS "displayName"
    FROM accounts a JOIN users u ON u.id = a.user_id
    WHERE a.competition_id = ${competitionId}::uuid AND a.created_at <= ${until}`;
  const ledger = await db.$queryRaw<{ accountId: string; total: string }[]>`
    SELECT l.account_id::text AS "accountId", SUM(l.amount)::text AS "total"
    FROM ledger_entries l JOIN accounts a ON a.id = l.account_id
    WHERE a.competition_id = ${competitionId}::uuid AND l.created_at <= ${until}
    GROUP BY l.account_id`;
  const fills = await db.$queryRaw<
    { accountId: string; symbol: string; side: string; quantity: string; createdAt: Date }[]
  >`
    SELECT f.account_id::text AS "accountId", f.symbol, f.side::text AS "side",
           f.quantity::text AS "quantity", f.created_at AS "createdAt"
    FROM fills f JOIN accounts a ON a.id = f.account_id
    WHERE a.competition_id = ${competitionId}::uuid AND f.created_at <= ${until}`;

  const cashOf = new Map(ledger.map((row) => [row.accountId, scaled(row.total, 2)]));
  const held = new Map<string, Map<string, bigint>>();
  const fillStats = new Map<string, { count: number; last: number }>();
  for (const fill of fills) {
    const bySymbol = held.get(fill.accountId) ?? new Map<string, bigint>();
    const delta = scaled(fill.quantity, 8) * (fill.side === 'buy' ? 1n : -1n);
    bySymbol.set(fill.symbol, (bySymbol.get(fill.symbol) ?? 0n) + delta);
    held.set(fill.accountId, bySymbol);
    const stats = fillStats.get(fill.accountId) ?? { count: 0, last: 0 };
    fillStats.set(fill.accountId, {
      count: stats.count + 1,
      last: Math.max(stats.last, fill.createdAt.getTime()),
    });
  }

  const valued = accounts.map((account) => {
    let equityCents = cashOf.get(account.id) ?? 0n;
    for (const [symbol, units] of held.get(account.id) ?? []) {
      if (units < 0n) throw new Error(`${account.id} vendió más ${symbol} del que tenía.`);
      if (units === 0n) continue;
      const bid = bids.get(symbol);
      if (bid === undefined) throw new Error(`Sin bid de ${symbol} para valorar ${account.id}.`);
      const quantity = `${units / 100_000_000n}.${(units % 100_000_000n).toString().padStart(8, '0')}`;
      equityCents += marketValueCents(quantity, bid);
    }
    const initialCents = scaled(String(account.initialBalance), 2);
    const stats = fillStats.get(account.id);
    return {
      account,
      equityCents,
      returnMicro: returnMicro(equityCents, initialCents),
      fillCount: stats?.count ?? 0,
      reachedAt: stats ? stats.last : account.createdAt.getTime(),
    };
  });

  valued.sort(
    (a, b) =>
      (a.returnMicro === b.returnMicro ? 0 : a.returnMicro > b.returnMicro ? -1 : 1) ||
      a.fillCount - b.fillCount ||
      a.reachedAt - b.reachedAt ||
      a.account.createdAt.getTime() - b.account.createdAt.getTime() ||
      (a.account.id < b.account.id ? -1 : 1),
  );
  return valued.map((item, index) => ({
    rank: index + 1,
    accountId: item.account.id,
    displayName: item.account.displayName,
    equityCents: item.equityCents,
    returnMicro: item.returnMicro,
    fillCount: item.fillCount,
  }));
}

/** Cuentas cuyo saldo guardado no es la suma de su libro, ni su último `balance_after` (R2). */
export async function ledgerMismatches(db: Db | Tx, competitionId: string): Promise<string[]> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT a.id::text AS "id"
    FROM accounts a
    JOIN LATERAL (SELECT SUM(amount) AS total FROM ledger_entries WHERE account_id = a.id) s ON true
    JOIN LATERAL (SELECT balance_after FROM ledger_entries WHERE account_id = a.id
                  ORDER BY id DESC LIMIT 1) last ON true
    WHERE a.competition_id = ${competitionId}::uuid
      AND (s.total <> a.balance OR last.balance_after <> a.balance)`;
  return rows.map((row) => row.id);
}
