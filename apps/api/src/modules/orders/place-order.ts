import { staleAfterMs, type PlaceOrderRequest } from '@coin/shared';
import { isUniqueViolation, type Tx } from '../../db/prisma.js';
import {
  ZERO,
  dec,
  executeAmountOrder,
  executeMarketOrder,
  type Decimal,
  type EngineTick,
  type MarketOrderInput,
  type MarketOrderResult,
} from '../../engine/index.js';
import { notFound } from '../../errors/app-error.js';
import type { Order as OrderRow } from '../../generated/prisma/client.js';
import { getAccountView } from '../accounts/get-account.js';
import type { TradingDeps } from '../deps.js';
import { toOrderDto } from '../dto.js';
import { fitsQuantityColumn } from './quantity-column.js';

export type PlaceOrderResult = {
  order: OrderRow;
  /** `true` si el `clientOrderId` ya existía: se devuelve la orden original sin ejecutar. */
  replayed: boolean;
};

type OrderDeps = Pick<TradingDeps, 'db' | 'ticks' | 'queue' | 'now' | 'events'>;

/** Lo único que se usa del logger de Fastify (`request.log`). */
export type OrderEventsLogger = { error(details: object, message: string): void };

/** Texto exacto de un decimal para guardarlo en una columna NUMERIC. */
function text(value: { toFixed(): string }): string {
  return value.toFixed();
}

/**
 * Ejecuta una orden market para la cuenta. El cliente solo aporta símbolo, lado, cantidad o monto
 * en USD (D-09) y `clientOrderId`: el precio sale del último tick del servidor.
 *
 * Orden, fill, posición, asiento contable, saldo y auditoría se escriben en una sola
 * transacción: o queda todo, o no queda nada.
 */
export function placeOrder(
  deps: OrderDeps,
  accountId: string,
  request: PlaceOrderRequest,
  log?: OrderEventsLogger,
): Promise<PlaceOrderResult> {
  return deps.queue.run(accountId, async () => {
    const clientOrderId = request.clientOrderId ?? null;

    const findReplay = async (): Promise<OrderRow | null> =>
      clientOrderId
        ? deps.db.order.findUnique({
            where: { accountId_clientOrderId: { accountId, clientOrderId } },
          })
        : null;

    const existing = await findReplay();
    if (existing) return { order: existing, replayed: true };

    const tick = await deps.ticks.getLastTick(request.symbol);
    const now = deps.now();

    let order: OrderRow;
    try {
      order = await deps.db.$transaction((tx) =>
        executeInTransaction(tx, { accountId, request, tick, now }),
      );
    } catch (error) {
      // Otro proceso guardó la misma orden entre la consulta y la escritura.
      if (isUniqueViolation(error)) {
        const replay = await findReplay();
        if (replay) return { order: replay, replayed: true };
      }
      throw error;
    }
    // Después del commit y todavía dentro de la cola de la cuenta: los eventos de dos órdenes
    // seguidas nunca se mezclan. Una repetición por `clientOrderId` no publica nada.
    await publishOrderEvents(deps, accountId, order, log);
    return { order, replayed: false };
  });
}

/**
 * Eventos del WS de cuenta tras una orden nueva (contrato `ws-account`):
 * - ejecutada: `order.filled`, luego `position.update` o `position.closed`, y `account.update`;
 * - rechazada: solo `order.rejected`, porque no cambia ni saldo ni posiciones (B2).
 *
 * Si algo falla aquí, la orden ya está guardada: el error queda en el log y la orden no falla. El
 * cliente se pone al día con el próximo `account.snapshot`.
 */
async function publishOrderEvents(
  deps: OrderDeps,
  accountId: string,
  order: OrderRow,
  log: OrderEventsLogger | undefined,
): Promise<void> {
  const { events } = deps;
  // Nadie escucha esta cuenta: no se lee la base para armar eventos que nadie recibe.
  if (!events?.hasListeners(accountId)) return;
  try {
    const data = toOrderDto(order);
    if (order.status !== 'filled') {
      events.publish(accountId, [{ type: 'order.rejected', data }]);
      return;
    }
    const [view, fill] = await Promise.all([
      getAccountView(deps, accountId),
      deps.db.fill.findUniqueOrThrow({
        where: { orderId: order.id },
        select: { positionId: true },
      }),
    ]);
    const position = view.positions.find((item) => item.id === fill.positionId);
    events.publish(accountId, [
      { type: 'order.filled', data },
      position
        ? { type: 'position.update', data: position }
        : { type: 'position.closed', positionId: fill.positionId },
      { type: 'account.update', data: view.account },
    ]);
  } catch (error) {
    log?.error(
      { err: error, orderId: order.id },
      'no se pudieron publicar los eventos de la orden',
    );
  }
}

/**
 * Corre el motor con la cantidad pedida o, si la orden es por monto, con la que calcula el motor
 * (D-09). Una cantidad calculada que no cabe en `orders.quantity` (monto enorme sobre un precio
 * muy bajo) se rechaza con `invalid_quantity` y se guarda con cantidad 0: se puede guardar porque
 * la orden lleva su `amountUsd`, y el monto ya se validó contra su columna en la ruta.
 */
function sizeAndExecute(
  input: Omit<MarketOrderInput, 'quantity'>,
  request: PlaceOrderRequest,
): { quantity: Decimal; result: MarketOrderResult } {
  if (request.amountUsd === undefined) {
    if (request.quantity === undefined) throw new Error('El contrato exige quantity o amountUsd.');
    const quantity = dec(request.quantity);
    return { quantity, result: executeMarketOrder({ ...input, quantity }) };
  }
  const sized = executeAmountOrder({ ...input, amountUsd: request.amountUsd });
  if (!fitsQuantityColumn(sized.quantity)) {
    return { quantity: ZERO, result: { status: 'rejected', reason: 'invalid_quantity' } };
  }
  return sized;
}

async function executeInTransaction(
  tx: Tx,
  input: { accountId: string; request: PlaceOrderRequest; tick: EngineTick | null; now: number },
): Promise<OrderRow> {
  const { accountId, request, tick, now } = input;
  const at = new Date(now);

  // Bloquea la fila de la cuenta: ninguna otra transacción la lee ni la cambia hasta terminar.
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "accounts" WHERE "id" = ${accountId}::uuid FOR UPDATE`;
  if (locked.length === 0) throw notFound('La cuenta no existe.');

  const account = await tx.account.findUniqueOrThrow({
    where: { id: accountId },
    include: { competition: true },
  });
  const instrument = await tx.instrument.findUnique({ where: { symbol: request.symbol } });
  if (!instrument) throw new Error(`El instrumento ${request.symbol} no está en el catálogo.`);
  const position = await tx.position.findFirst({
    where: { accountId, symbol: request.symbol, closedAt: null },
  });

  const engineInput: Omit<MarketOrderInput, 'quantity'> = {
    now,
    window: {
      startsAt: account.competition.startsAt.getTime(),
      endsAt: account.competition.endsAt.getTime(),
    },
    instrument: {
      tradable: instrument.tradable,
      quantityPrecision: instrument.quantityPrecision,
      minQuantity: instrument.minQuantity.toString(),
    },
    tick,
    // El umbral del símbolo sale de la misma función que usa market-data (D-11): si la pantalla
    // muestra el precio vigente, el motor también lo acepta.
    staleAfterMs: staleAfterMs(request.symbol),
    balance: account.balance.toString(),
    position: position && {
      quantity: position.quantity.toString(),
      costBasis: position.costBasis.toString(),
      realizedPnl: position.realizedPnl.toString(),
    },
    side: request.side,
  };
  const { quantity, result } = sizeAndExecute(engineInput, request);
  const amountUsd = request.amountUsd === undefined ? null : text(dec(request.amountUsd));

  const orderBase = {
    accountId,
    clientOrderId: request.clientOrderId ?? null,
    symbol: request.symbol,
    side: request.side,
    type: request.type,
    quantity: text(quantity),
    amountUsd,
    createdAt: at,
  };
  const tickAudit = tick && { bid: text(dec(tick.bid)), ask: text(dec(tick.ask)), ts: tick.ts };

  if (result.status === 'rejected') {
    const order = await tx.order.create({
      data: { ...orderBase, status: 'rejected', rejectReason: result.reason },
    });
    await tx.auditLog.create({
      data: {
        accountId,
        actor: account.userId,
        action: 'order.rejected',
        entityType: 'order',
        entityId: order.id,
        payload: { ...orderBase, createdAt: now, reason: result.reason, tick: tickAudit },
        createdAt: at,
      },
    });
    return order;
  }

  // Si el motor ejecutó, había tick.
  if (!tick) throw new Error('Ejecución sin tick.');

  const order = await tx.order.create({
    data: { ...orderBase, status: 'filled', filledPrice: text(result.price), filledAt: at },
  });

  const positionData = {
    quantity: text(result.position.quantity),
    costBasis: text(result.position.costBasis),
    avgEntryPrice: text(result.position.avgEntryPrice),
    realizedPnl: text(result.position.realizedPnl),
    closedAt: result.position.closed ? at : null,
  };
  const savedPosition = position
    ? await tx.position.update({ where: { id: position.id }, data: positionData })
    : await tx.position.create({
        data: { ...positionData, accountId, symbol: request.symbol, side: 'long', openedAt: at },
      });

  const fill = await tx.fill.create({
    data: {
      orderId: order.id,
      accountId,
      positionId: savedPosition.id,
      symbol: request.symbol,
      side: request.side,
      quantity: text(quantity),
      price: text(result.price),
      notional: text(result.notional),
      realizedPnl: text(result.realizedPnl),
      tickBid: text(dec(tick.bid)),
      tickAsk: text(dec(tick.ask)),
      tickTs: new Date(tick.ts),
      createdAt: at,
    },
  });

  await tx.ledgerEntry.create({
    data: {
      accountId,
      type: request.side === 'buy' ? 'trade_buy' : 'trade_sell',
      amount: text(result.ledgerAmount),
      balanceAfter: text(result.balanceAfter),
      fillId: fill.id,
      createdAt: at,
    },
  });
  await tx.account.update({
    where: { id: accountId },
    data: { balance: text(result.balanceAfter) },
  });

  await tx.auditLog.create({
    data: {
      accountId,
      actor: account.userId,
      action: 'order.filled',
      entityType: 'order',
      entityId: order.id,
      payload: {
        ...orderBase,
        createdAt: now,
        fillId: fill.id,
        positionId: savedPosition.id,
        price: text(result.price),
        notional: text(result.notional),
        realizedPnl: text(result.realizedPnl),
        balanceBefore: text(dec(account.balance.toString())),
        balanceAfter: text(result.balanceAfter),
        tick: tickAudit,
      },
      createdAt: at,
    },
  });

  return order;
}
