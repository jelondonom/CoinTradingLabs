import type { Db, Tx } from '../../db/prisma.js';
import type { Standing, StandingPosition } from '../../engine/index.js';
import { Prisma } from '../../generated/prisma/client.js';

/**
 * Cuentas de la competencia tal como están ahora, para el ranking en vivo. Se leen en una sola
 * transacción de solo lectura con `RepeatableRead`, como `GET /account`: saldo, posiciones y fills
 * salen de la misma foto de la base aunque una orden se ejecute en medio.
 */
export async function loadLiveStandings(db: Db, competitionId: string): Promise<Standing[]> {
  const [, accounts, fills] = await db.$transaction(
    [
      db.$executeRaw`SET TRANSACTION READ ONLY`,
      db.account.findMany({
        where: { competitionId },
        select: {
          id: true,
          createdAt: true,
          initialBalance: true,
          balance: true,
          user: { select: { displayName: true } },
          positions: {
            where: { closedAt: null },
            select: { symbol: true, quantity: true, costBasis: true },
          },
        },
      }),
      db.fill.groupBy({
        by: ['accountId'],
        where: { account: { competitionId } },
        _count: { _all: true },
        _max: { createdAt: true },
      }),
    ],
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
  const fillStats = new Map(fills.map((row) => [row.accountId, row]));
  return accounts.map((account) => {
    const stats = fillStats.get(account.id);
    return {
      accountId: account.id,
      displayName: account.user.displayName,
      createdAt: account.createdAt.getTime(),
      initialBalance: account.initialBalance.toString(),
      balance: account.balance.toString(),
      positions: account.positions.map((position) => ({
        symbol: position.symbol,
        quantity: position.quantity.toString(),
        costBasis: position.costBasis.toString(),
      })),
      fillCount: stats?._count._all ?? 0,
      lastFillAt: stats?._max.createdAt?.getTime() ?? null,
    };
  });
}

/**
 * Cuentas de la competencia tal como estaban en el instante `at`, reconstruidas desde el libro
 * contable y los fills (D-19: QA puede rehacer la misma cuenta):
 * - solo las cuentas creadas hasta `at`;
 * - saldo: `balance_after` del último asiento hasta `at`;
 * - posiciones: por símbolo, compras menos ventas hasta `at`; su costo, lo pagado en las compras
 *   menos el costo que liberó cada venta (`notional − realized_pnl`, §6);
 * - fills hasta `at`: cuántos y la hora del último.
 *
 * Las horas de asientos y fills son la hora de ejecución del motor, así que lo ejecutado después
 * de `at` queda fuera aunque se lea más tarde.
 */
export async function loadStandingsAt(
  tx: Tx,
  competitionId: string,
  at: Date,
): Promise<Standing[]> {
  const accounts = await tx.$queryRaw<
    { id: string; createdAt: Date; initialBalance: Prisma.Decimal; displayName: string }[]
  >`
    SELECT a."id", a."created_at" AS "createdAt", a."initial_balance" AS "initialBalance",
           u."display_name" AS "displayName"
    FROM "accounts" a JOIN "users" u ON u."id" = a."user_id"
    WHERE a."competition_id" = ${competitionId}::uuid AND a."created_at" <= ${at}`;

  const balances = await tx.$queryRaw<{ accountId: string; balance: Prisma.Decimal }[]>`
    SELECT DISTINCT ON (l."account_id") l."account_id" AS "accountId",
           l."balance_after" AS "balance"
    FROM "ledger_entries" l JOIN "accounts" a ON a."id" = l."account_id"
    WHERE a."competition_id" = ${competitionId}::uuid AND l."created_at" <= ${at}
    ORDER BY l."account_id", l."id" DESC`;

  const positions = await tx.$queryRaw<
    { accountId: string; symbol: string; quantity: Prisma.Decimal; costBasis: Prisma.Decimal }[]
  >`
    SELECT f."account_id" AS "accountId", f."symbol",
           SUM(CASE WHEN f."side" = 'buy' THEN f."quantity" ELSE -f."quantity" END) AS "quantity",
           SUM(CASE WHEN f."side" = 'buy' THEN f."notional"
                    ELSE f."realized_pnl" - f."notional" END) AS "costBasis"
    FROM "fills" f JOIN "accounts" a ON a."id" = f."account_id"
    WHERE a."competition_id" = ${competitionId}::uuid AND f."created_at" <= ${at}
    GROUP BY f."account_id", f."symbol"`;

  const fills = await tx.$queryRaw<{ accountId: string; fillCount: number; lastFillAt: Date }[]>`
    SELECT f."account_id" AS "accountId", COUNT(*)::int AS "fillCount",
           MAX(f."created_at") AS "lastFillAt"
    FROM "fills" f JOIN "accounts" a ON a."id" = f."account_id"
    WHERE a."competition_id" = ${competitionId}::uuid AND f."created_at" <= ${at}
    GROUP BY f."account_id"`;

  const balanceOf = new Map(balances.map((row) => [row.accountId, row.balance.toString()]));
  const fillsOf = new Map(fills.map((row) => [row.accountId, row]));
  const positionsOf = new Map<string, StandingPosition[]>();
  for (const row of positions) {
    const list = positionsOf.get(row.accountId) ?? [];
    list.push({
      symbol: row.symbol,
      quantity: row.quantity.toString(),
      costBasis: row.costBasis.toString(),
    });
    positionsOf.set(row.accountId, list);
  }

  return accounts.map((account) => {
    const stats = fillsOf.get(account.id);
    return {
      accountId: account.id,
      displayName: account.displayName,
      createdAt: account.createdAt.getTime(),
      initialBalance: account.initialBalance.toString(),
      // El depósito inicial lleva la hora de creación de la cuenta: siempre hay asiento.
      balance: balanceOf.get(account.id) ?? account.initialBalance.toString(),
      positions: positionsOf.get(account.id) ?? [],
      fillCount: stats?.fillCount ?? 0,
      lastFillAt: stats?.lastFillAt.getTime() ?? null,
    };
  });
}
