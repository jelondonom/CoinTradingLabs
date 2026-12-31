import { symbolSchema, type AccountResponse, type Position } from '@coin/shared';
import type { Db } from '../../db/prisma.js';
import { dec, marketValue, type Decimal } from '../../engine/index.js';
import { notFound } from '../../errors/app-error.js';
import type { Position as PositionRow, Prisma } from '../../generated/prisma/client.js';
import type { TradingDeps } from '../deps.js';
import { toNumber, toPositionDto } from '../dto.js';

/** Los datos de la cuenta, repetidos en cada fila de `readAccount`. */
type AccountColumns = {
  accountId: string;
  initialBalance: Prisma.Decimal;
  balance: Prisma.Decimal;
  accountCreatedAt: Date;
  accountUpdatedAt: Date;
  accountRealizedPnl: Prisma.Decimal;
};

/**
 * La cuenta, su P&L realizado y sus posiciones abiertas, en una sola consulta (DEF-005, P2): una
 * fila por posición abierta, o una sola con la posición en `null` si no tiene ninguna.
 *
 * Una consulta única ve una sola foto de la base, la misma garantía que daba la transacción
 * `RepeatableRead` de antes (Gerente, 2026-12-02), con una ida y vuelta en vez de siete. No la
 * partas en dos sin volver a esa transacción.
 */
function readAccount(
  db: Db,
  accountId: string,
): Promise<(AccountColumns & (PositionRow | { id: null }))[]> {
  return db.$queryRaw`
    SELECT a."id" AS "accountId", a."initial_balance" AS "initialBalance", a."balance",
      a."created_at" AS "accountCreatedAt", a."updated_at" AS "accountUpdatedAt",
      (SELECT COALESCE(SUM(r."realized_pnl"), 0) FROM "positions" r
        WHERE r."account_id" = a."id") AS "accountRealizedPnl",
      p."id", p."symbol", p."side", p."quantity", p."cost_basis" AS "costBasis",
      p."avg_entry_price" AS "avgEntryPrice", p."realized_pnl" AS "realizedPnl",
      p."stop_loss" AS "stopLoss", p."take_profit" AS "takeProfit",
      p."opened_at" AS "openedAt", p."updated_at" AS "updatedAt", p."closed_at" AS "closedAt"
    FROM "accounts" a
    LEFT JOIN "positions" p ON p."account_id" = a."id" AND p."closed_at" IS NULL
    WHERE a."id" = ${accountId}::uuid
    ORDER BY p."opened_at"`;
}

/**
 * Estado de la cuenta (`accountResponseSchema`) con sus posiciones abiertas valoradas al `bid` del
 * último tick (D-10). Una posición sin ningún tick se valora a su precio promedio de entrada
 * (P&L no realizado cero).
 *
 * Saldo, posiciones y P&L realizado salen de la misma foto de la base (`readAccount`) aunque una
 * orden se ejecute en medio, así que `equity − initialBalance = realizedPnl + unrealizedPnl` al
 * centavo.
 */
export async function getAccountView(
  deps: Pick<TradingDeps, 'db' | 'ticks'>,
  accountId: string,
): Promise<AccountResponse> {
  const rows = await readAccount(deps.db, accountId);
  const [account] = rows;
  if (!account) throw notFound('La cuenta no existe.');

  let equity: Decimal = dec(account.balance.toString());
  let unrealizedPnl: Decimal = dec(0);
  const positions: Position[] = [];
  for (const row of rows) {
    if (row.id === null) continue;
    const tick = await deps.ticks.getLastTick(symbolSchema.parse(row.symbol));
    const bid = tick ? dec(tick.bid) : null;
    const marketPrice = bid?.gt(0) ? bid : dec(row.avgEntryPrice.toString());
    const value = marketValue(row.quantity.toString(), marketPrice);
    const pnl = value.minus(dec(row.costBasis.toString()));
    equity = equity.plus(value);
    unrealizedPnl = unrealizedPnl.plus(pnl);
    positions.push(toPositionDto(row, { marketPrice, unrealizedPnl: pnl }));
  }

  return {
    account: {
      id: account.accountId,
      currency: 'USD',
      initialBalance: toNumber(account.initialBalance),
      balance: toNumber(account.balance),
      equity: toNumber(equity),
      leverage: 1,
      createdAt: account.accountCreatedAt.getTime(),
      updatedAt: account.accountUpdatedAt.getTime(),
      realizedPnl: toNumber(account.accountRealizedPnl),
      unrealizedPnl: toNumber(unrealizedPnl),
    },
    positions,
  };
}
