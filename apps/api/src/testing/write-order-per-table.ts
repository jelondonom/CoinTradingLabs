import type * as Writer from '../modules/orders/write-order.js';

/**
 * El camino viejo de la orden: una consulta de Prisma por tabla, tal como se escribía antes de
 * DEF-005. Solo para tests: es la referencia contra la que `write-order.integration.test.ts`
 * compara, fila por fila, la sentencia única. No lo cambies para que el test pase.
 */
export const writeRejectedOrderPerTable: typeof Writer.writeRejectedOrder = async (
  tx,
  orderBase,
  reason,
  audit,
) => {
  const order = await tx.order.create({
    data: { ...orderBase, status: 'rejected', rejectReason: reason },
  });
  await tx.auditLog.create({
    data: {
      accountId: orderBase.accountId,
      actor: audit.actor,
      action: 'order.rejected',
      entityType: 'order',
      entityId: order.id,
      payload: audit.payload,
      createdAt: orderBase.createdAt,
    },
  });
  return order;
};

export const writeFilledOrderPerTable: typeof Writer.writeFilledOrder = async (
  tx,
  orderBase,
  execution,
  audit,
) => {
  const { accountId, symbol, side, quantity, createdAt: at } = orderBase;
  const order = await tx.order.create({
    data: { ...orderBase, status: 'filled', filledPrice: execution.price, filledAt: at },
  });

  const { id, ...positionData } = execution.position;
  const savedPosition = id
    ? await tx.position.update({ where: { id }, data: positionData })
    : await tx.position.create({
        data: { ...positionData, accountId, symbol, side: 'long', openedAt: at },
      });

  const fill = await tx.fill.create({
    data: {
      orderId: order.id,
      accountId,
      positionId: savedPosition.id,
      symbol,
      side,
      quantity,
      price: execution.price,
      notional: execution.notional,
      realizedPnl: execution.realizedPnl,
      tickBid: execution.tick.bid,
      tickAsk: execution.tick.ask,
      tickTs: new Date(execution.tick.ts),
      createdAt: at,
    },
  });

  await tx.ledgerEntry.create({
    data: {
      accountId,
      type: side === 'buy' ? 'trade_buy' : 'trade_sell',
      amount: execution.ledgerAmount,
      balanceAfter: execution.balanceAfter,
      fillId: fill.id,
      createdAt: at,
    },
  });
  await tx.account.update({
    where: { id: accountId },
    data: { balance: execution.balanceAfter },
  });

  await tx.auditLog.create({
    data: {
      accountId,
      actor: audit.actor,
      action: 'order.filled',
      entityType: 'order',
      entityId: order.id,
      payload: { ...audit.payload, fillId: fill.id, positionId: savedPosition.id },
      createdAt: at,
    },
  });

  return { order, positionId: savedPosition.id };
};
