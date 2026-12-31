import { orderSchema, symbolSchema, type Order, type Position } from '@coin/shared';
import type { Decimal } from '../engine/index.js';
import type { Order as OrderRow, Position as PositionRow } from '../generated/prisma/client.js';

/**
 * Único punto donde un decimal se convierte en `number`: el borde de la API (ADR-0002).
 * Hacia adentro todo es decimal exacto.
 */
export function toNumber(value: { toString(): string }): number {
  return Number(value.toString());
}

/** La orden tal como la ve el cliente. El motivo de rechazo sale tal cual (contrato v2). */
export function toOrderDto(row: OrderRow): Order {
  return orderSchema.parse({
    id: row.id,
    accountId: row.accountId,
    clientOrderId: row.clientOrderId,
    symbol: row.symbol,
    side: row.side,
    type: row.type,
    quantity: toNumber(row.quantity),
    amountUsd: row.amountUsd ? toNumber(row.amountUsd) : null,
    status: row.status,
    filledPrice: row.filledPrice ? toNumber(row.filledPrice) : null,
    rejectReason: row.rejectReason,
    trigger: row.trigger,
    triggerPrice: row.triggerPrice ? toNumber(row.triggerPrice) : null,
    createdAt: row.createdAt.getTime(),
    filledAt: row.filledAt ? row.filledAt.getTime() : null,
  });
}

export function toPositionDto(
  row: PositionRow,
  valuation: { marketPrice: Decimal; unrealizedPnl: Decimal },
): Position {
  return {
    id: row.id,
    accountId: row.accountId,
    symbol: symbolSchema.parse(row.symbol),
    side: row.side,
    quantity: toNumber(row.quantity),
    avgEntryPrice: toNumber(row.avgEntryPrice),
    marketPrice: toNumber(valuation.marketPrice),
    unrealizedPnl: toNumber(valuation.unrealizedPnl),
    realizedPnl: toNumber(row.realizedPnl),
    stopLoss: row.stopLoss ? toNumber(row.stopLoss) : null,
    takeProfit: row.takeProfit ? toNumber(row.takeProfit) : null,
    openedAt: row.openedAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  };
}
