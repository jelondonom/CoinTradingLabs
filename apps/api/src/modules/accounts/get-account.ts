import { symbolSchema, type AccountResponse, type Position } from '@coin/shared';
import { dec, marketValue, type Decimal } from '../../engine/index.js';
import { notFound } from '../../errors/app-error.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { TradingDeps } from '../deps.js';
import { toNumber, toPositionDto } from '../dto.js';

/**
 * Estado de la cuenta (`accountResponseSchema`) con sus posiciones abiertas valoradas al `bid` del
 * último tick (D-10). Una posición sin ningún tick se valora a su precio promedio de entrada
 * (P&L no realizado cero).
 *
 * Saldo, posiciones y P&L realizado se leen en una sola transacción de solo lectura con
 * `RepeatableRead` (Gerente, 2026-12-02): salen de la misma foto de la base aunque una orden se
 * ejecute en medio, así que `equity − initialBalance = realizedPnl + unrealizedPnl` al centavo.
 */
export async function getAccountView(
  deps: Pick<TradingDeps, 'db' | 'ticks'>,
  accountId: string,
): Promise<AccountResponse> {
  // Transacción por lotes y no interactiva: no ocupa una conexión entre consultas ni tiene el
  // tiempo límite de las interactivas (P2028) cuando el pool está lleno.
  const [, account, realized] = await deps.db.$transaction(
    [
      deps.db.$executeRaw`SET TRANSACTION READ ONLY`,
      deps.db.account.findUnique({
        where: { id: accountId },
        include: { positions: { where: { closedAt: null }, orderBy: { openedAt: 'asc' } } },
      }),
      // P&L realizado de todas las posiciones de la cuenta, abiertas y cerradas.
      deps.db.position.aggregate({ where: { accountId }, _sum: { realizedPnl: true } }),
    ],
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
  if (!account) throw notFound('La cuenta no existe.');

  let equity: Decimal = dec(account.balance.toString());
  let unrealizedPnl: Decimal = dec(0);
  const positions: Position[] = [];
  for (const row of account.positions) {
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
      id: account.id,
      currency: 'USD',
      initialBalance: toNumber(account.initialBalance),
      balance: toNumber(account.balance),
      equity: toNumber(equity),
      leverage: 1,
      createdAt: account.createdAt.getTime(),
      updatedAt: account.updatedAt.getTime(),
      realizedPnl: toNumber(realized._sum.realizedPnl ?? 0),
      unrealizedPnl: toNumber(unrealizedPnl),
    },
    positions,
  };
}
