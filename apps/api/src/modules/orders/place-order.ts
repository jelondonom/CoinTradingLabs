import {
  staleAfterMs,
  symbolSchema,
  type InstrumentSymbol,
  type PlaceOrderRequest,
} from '@coin/shared';
import { isTransactionTimeout, isUniqueViolation, type Tx } from '../../db/prisma.js';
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
import type {
  Instrument as InstrumentRow,
  Order as OrderRow,
  Prisma,
} from '../../generated/prisma/client.js';
import { getAccountView } from '../accounts/get-account.js';
import type { TradingDeps } from '../deps.js';
import { toOrderDto } from '../dto.js';
import { OrderSlotTimeoutError } from './order-slots.js';
import { fitsQuantityColumn } from './quantity-column.js';

export type PlaceOrderResult = {
  order: OrderRow;
  /** `true` si el `clientOrderId` ya existía: se devuelve la orden original sin ejecutar. */
  replayed: boolean;
};

type OrderDeps = Pick<
  TradingDeps,
  'db' | 'ticks' | 'queue' | 'now' | 'events' | 'orderSlots' | 'instruments'
>;

/**
 * Respaldo de la fila de órdenes (DEF-006): cuánto espera Prisma una conexión para iniciar la
 * transacción, y cuánto puede durar. Con la fila casi nunca se espera conexión; si igual pasa,
 * falla con P2028 en vez de quedar colgada.
 */
export const TX_MAX_WAIT_MS = 10_000;
export const TX_TIMEOUT_MS = 10_000;

/** Lo único que se usa del logger de Fastify (`request.log`). */
export type OrderEventsLogger = { error(details: object, message: string): void };

/** Texto exacto de un decimal para guardarlo en una columna NUMERIC. */
function text(value: { toFixed(): string }): string {
  return value.toFixed();
}

/**
 * Lo que pide el cliente: una orden de `POST /orders`, o cerrar una posición completa con
 * `POST /positions/:id/close` (tarea 8).
 */
type OrderIntent =
  | { kind: 'order'; request: PlaceOrderRequest }
  | { kind: 'close'; positionId: string; clientOrderId: string };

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
  return runOrder(deps, accountId, { kind: 'order', request }, log);
}

/**
 * Cierra la posición completa con una venta market al `bid` (tarea 8). Se permite aunque valga
 * menos de 10 USD (D-31): el motor exime del mínimo la venta de toda la posición.
 *
 * - Un `clientOrderId` ya usado por la cuenta devuelve la orden original, sea cual sea, aunque la
 *   posición ya no exista (C1, Gerente, 2026-12-10).
 * - Una posición de otra cuenta, ya cerrada o que no existe da el mismo 404, sin revelar cuál de
 *   los tres casos es (D-27).
 * - Sin precio vigente o con el mercado cerrado queda una orden rechazada, como en `POST /orders`.
 */
export function closePosition(
  deps: OrderDeps,
  accountId: string,
  input: { positionId: string; clientOrderId: string },
  log?: OrderEventsLogger,
): Promise<PlaceOrderResult> {
  return runOrder(deps, accountId, { kind: 'close', ...input }, log);
}

const positionNotFound = (): Error => notFound('La posición no existe o ya está cerrada.');

function runOrder(
  deps: OrderDeps,
  accountId: string,
  intent: OrderIntent,
  log: OrderEventsLogger | undefined,
): Promise<PlaceOrderResult> {
  return deps.queue.run(accountId, async () => {
    const clientOrderId =
      intent.kind === 'order' ? (intent.request.clientOrderId ?? null) : intent.clientOrderId;

    const findReplay = async (): Promise<OrderRow | null> =>
      clientOrderId
        ? deps.db.order.findUnique({
            where: { accountId_clientOrderId: { accountId, clientOrderId } },
          })
        : null;

    const existing = await findReplay();
    if (existing) return { order: existing, replayed: true };

    // El tick se lee antes de la transacción. En un cierre hace falta el símbolo de la posición;
    // dentro de la transacción se vuelve a buscar con la cuenta bloqueada.
    let symbol: InstrumentSymbol;
    if (intent.kind === 'order') {
      symbol = intent.request.symbol;
    } else {
      const position = await deps.db.position.findFirst({
        where: { id: intent.positionId, accountId, closedAt: null },
        select: { symbol: true },
      });
      if (!position) throw positionNotFound();
      symbol = symbolSchema.parse(position.symbol);
    }
    // DEF-006: la transacción espera su lugar en la fila de órdenes, no una conexión del pool. El
    // tick, el catálogo y la hora se leen ya con lugar: una orden que esperó se ejecuta con el
    // precio de ese momento, y si el tick envejeció mientras tanto, el motor la rechaza.
    const transact = async (): Promise<OrderRow> => {
      const tick = await deps.ticks.getLastTick(symbol);
      // Del catálogo en memoria (P3): una consulta menos dentro de la transacción.
      const instrument = deps.instruments ? await deps.instruments.get(symbol) : undefined;
      const now = deps.now();
      return deps.db.$transaction(
        (tx) => executeInTransaction(tx, { accountId, intent, symbol, instrument, tick, now }),
        { maxWait: TX_MAX_WAIT_MS, timeout: TX_TIMEOUT_MS },
      );
    };

    let order: OrderRow;
    try {
      order = await (deps.orderSlots ? deps.orderSlots.run(transact) : transact());
    } catch (error) {
      // Otro proceso guardó la misma orden entre la consulta y la escritura.
      if (isUniqueViolation(error)) {
        const replay = await findReplay();
        if (replay) return { order: replay, replayed: true };
      }
      // Evidencia si DEF-006 vuelve a aparecer: la orden no se guardó y el cliente ve un 500. El
      // manejador general también registra el error, sin la cuenta; esta línea la trae.
      if (error instanceof OrderSlotTimeoutError || isTransactionTimeout(error)) {
        log?.error(
          { err: error, accountId, clientOrderId },
          'orden sin guardar: venció la espera de la fila o de la transacción (DEF-006)',
        );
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

/** Tamaño de la orden: una cantidad (pedida o la de la posición que se cierra) o un monto (D-09). */
type OrderSize = { quantity: Decimal } | { amountUsd: number };

function sizeOf(request: PlaceOrderRequest): OrderSize {
  if (request.amountUsd !== undefined) return { amountUsd: request.amountUsd };
  if (request.quantity === undefined) throw new Error('El contrato exige quantity o amountUsd.');
  return { quantity: dec(request.quantity) };
}

/**
 * Corre el motor con la cantidad o, si la orden es por monto, con la que calcula el motor (D-09).
 * Una cantidad calculada que no cabe en `orders.quantity` (monto enorme sobre un precio muy bajo)
 * se rechaza con `invalid_quantity` y se guarda con cantidad 0: se puede guardar porque la orden
 * lleva su `amountUsd`, y el monto ya se validó contra su columna en la ruta.
 */
function sizeAndExecute(
  input: Omit<MarketOrderInput, 'quantity'>,
  size: OrderSize,
): { quantity: Decimal; result: MarketOrderResult } {
  if ('quantity' in size) {
    return { quantity: size.quantity, result: executeMarketOrder({ ...input, ...size }) };
  }
  const sized = executeAmountOrder({ ...input, amountUsd: size.amountUsd });
  if (!fitsQuantityColumn(sized.quantity)) {
    return { quantity: ZERO, result: { status: 'rejected', reason: 'invalid_quantity' } };
  }
  return sized;
}

async function executeInTransaction(
  tx: Tx,
  input: {
    accountId: string;
    intent: OrderIntent;
    symbol: InstrumentSymbol;
    /** Del catálogo en memoria; sin él se lee en la transacción. */
    instrument: InstrumentRow | undefined;
    tick: EngineTick | null;
    now: number;
  },
): Promise<OrderRow> {
  const { accountId, intent, symbol, tick, now } = input;
  const at = new Date(now);

  // Bloquea la fila de la cuenta y, en la misma consulta, lee lo que la orden necesita de la cuenta
  // y de su competencia (DEF-006: una ida y vuelta menos). Ninguna otra transacción la lee ni la
  // cambia hasta terminar.
  const [account] = await tx.$queryRaw<
    { userId: string; balance: Prisma.Decimal; startsAt: Date; endsAt: Date }[]
  >`
    SELECT a."user_id" AS "userId", a."balance", c."starts_at" AS "startsAt",
           c."ends_at" AS "endsAt"
    FROM "accounts" a JOIN "competitions" c ON c."id" = a."competition_id"
    WHERE a."id" = ${accountId}::uuid
    FOR UPDATE OF a`;
  if (!account) throw notFound('La cuenta no existe.');

  const instrument = input.instrument ?? (await tx.instrument.findUnique({ where: { symbol } }));
  if (!instrument) throw new Error(`El instrumento ${symbol} no está en el catálogo.`);
  // En un cierre, la misma posición, todavía abierta: otro proceso pudo cerrarla entre la lectura
  // del tick y el bloqueo de la cuenta. La venta es siempre por toda la cantidad.
  const position = await tx.position.findFirst({
    where:
      intent.kind === 'close'
        ? { id: intent.positionId, accountId, symbol, closedAt: null }
        : { accountId, symbol, closedAt: null },
  });
  let side: PlaceOrderRequest['side'];
  let size: OrderSize;
  if (intent.kind === 'close') {
    if (!position) throw positionNotFound();
    side = 'sell';
    size = { quantity: dec(position.quantity.toString()) };
  } else {
    side = intent.request.side;
    size = sizeOf(intent.request);
  }

  const engineInput: Omit<MarketOrderInput, 'quantity'> = {
    now,
    window: {
      startsAt: account.startsAt.getTime(),
      endsAt: account.endsAt.getTime(),
    },
    instrument: {
      tradable: instrument.tradable,
      quantityPrecision: instrument.quantityPrecision,
      minQuantity: instrument.minQuantity.toString(),
    },
    tick,
    // El umbral del símbolo sale de la misma función que usa market-data (D-11): si la pantalla
    // muestra el precio vigente, el motor también lo acepta.
    staleAfterMs: staleAfterMs(symbol),
    balance: account.balance.toString(),
    position: position && {
      quantity: position.quantity.toString(),
      costBasis: position.costBasis.toString(),
      realizedPnl: position.realizedPnl.toString(),
    },
    side,
  };
  const { quantity, result } = sizeAndExecute(engineInput, size);
  const amountUsd = 'amountUsd' in size ? text(dec(size.amountUsd)) : null;

  const orderBase = {
    accountId,
    clientOrderId:
      intent.kind === 'order' ? (intent.request.clientOrderId ?? null) : intent.clientOrderId,
    symbol,
    side,
    type: 'market' as const,
    quantity: text(quantity),
    amountUsd,
    createdAt: at,
  };
  // En la auditoría, de dónde vino la orden: un cierre lleva la posición que pidió cerrar.
  const source =
    intent.kind === 'close' ? { source: 'close_position', positionId: intent.positionId } : {};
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
        payload: {
          ...orderBase,
          ...source,
          createdAt: now,
          reason: result.reason,
          tick: tickAudit,
        },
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
        data: { ...positionData, accountId, symbol, side: 'long', openedAt: at },
      });

  const fill = await tx.fill.create({
    data: {
      orderId: order.id,
      accountId,
      positionId: savedPosition.id,
      symbol,
      side,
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
      type: side === 'buy' ? 'trade_buy' : 'trade_sell',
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
        ...source,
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
