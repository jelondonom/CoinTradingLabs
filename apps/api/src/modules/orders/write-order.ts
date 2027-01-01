import { randomUUID } from 'node:crypto';
import type { OrderRejectReason, OrderSide, OrderTrigger } from '@coin/shared';
import { Prisma, type Order as OrderRow } from '../../generated/prisma/client.js';
import type { Tx } from '../../db/prisma.js';

/** Los decimales viajan como texto exacto: nunca como `number`. */
type DecimalText = string;

/** Lo común a una orden ejecutada y a una rechazada. */
export type OrderWrite = {
  accountId: string;
  clientOrderId: string | null;
  symbol: string;
  side: OrderSide;
  type: 'market';
  quantity: DecimalText;
  amountUsd: DecimalText | null;
  /** Línea que disparó un cierre automático, y su precio (D-42). Sin ella, la envió el cliente. */
  trigger?: OrderTrigger;
  triggerPrice?: DecimalText;
  createdAt: Date;
};

export type ExecutionWrite = {
  price: DecimalText;
  notional: DecimalText;
  realizedPnl: DecimalText;
  tick: { bid: DecimalText; ask: DecimalText; ts: number };
  position: {
    /** La posición abierta que cambia; `null` si la orden abre una nueva. */
    id: string | null;
    quantity: DecimalText;
    costBasis: DecimalText;
    avgEntryPrice: DecimalText;
    realizedPnl: DecimalText;
    closedAt: Date | null;
  };
  ledgerAmount: DecimalText;
  balanceAfter: DecimalText;
};

/** Quién y con qué datos queda la orden en `audit_log`; los ids los pone esta escritura. */
export type AuditWrite = { actor: string; payload: Prisma.JsonObject };

/** Lo que queda de una orden nueva: su fila y la posición que cambió (`null` si fue rechazada). */
export type SavedOrder = { order: OrderRow; positionId: string | null };

const ORDER_COLUMNS = Prisma.sql`
  "id", "account_id" AS "accountId", "client_order_id" AS "clientOrderId", "symbol", "side", "type",
  "quantity", "amount_usd" AS "amountUsd", "status", "reject_reason" AS "rejectReason",
  "filled_price" AS "filledPrice", "trigger", "trigger_price" AS "triggerPrice",
  "created_at" AS "createdAt", "filled_at" AS "filledAt"`;

function insertOrder(
  id: string,
  order: OrderWrite,
  outcome: { filledPrice: DecimalText } | { rejectReason: OrderRejectReason },
): Prisma.Sql {
  const filled = 'filledPrice' in outcome;
  return Prisma.sql`
    INSERT INTO "orders" ("id", "account_id", "client_order_id", "symbol", "side", "type",
      "quantity", "amount_usd", "status", "reject_reason", "filled_price", "trigger",
      "trigger_price", "created_at", "filled_at")
    VALUES (${id}::uuid, ${order.accountId}::uuid, ${order.clientOrderId}::uuid, ${order.symbol},
      ${order.side}::"order_side", ${order.type}::"order_type", ${order.quantity}::numeric,
      ${order.amountUsd}::numeric, ${filled ? 'filled' : 'rejected'}::"order_status",
      ${filled ? null : outcome.rejectReason}::"order_reject_reason",
      ${filled ? outcome.filledPrice : null}::numeric, ${order.trigger ?? null}::"order_trigger",
      ${order.triggerPrice ?? null}::numeric, ${order.createdAt}::timestamptz,
      ${filled ? order.createdAt : null}::timestamptz)
    RETURNING ${ORDER_COLUMNS}`;
}

function insertAudit(
  action: 'order.filled' | 'order.rejected',
  orderId: string,
  order: OrderWrite,
  actor: string,
  payload: Prisma.JsonObject,
): Prisma.Sql {
  return Prisma.sql`
    INSERT INTO "audit_log" ("account_id", "actor", "action", "entity_type", "entity_id", "payload",
      "created_at")
    VALUES (${order.accountId}::uuid, ${actor}, ${action}, 'order', ${orderId},
      ${JSON.stringify(payload)}::jsonb, ${order.createdAt}::timestamptz)`;
}

/** Guarda una orden rechazada y su auditoría en una sola sentencia. */
export async function writeRejectedOrder(
  tx: Tx,
  order: OrderWrite,
  reason: OrderRejectReason,
  audit: AuditWrite,
): Promise<OrderRow> {
  const orderId = randomUUID();
  const rows = await tx.$queryRaw<OrderRow[]>`
    WITH "new_order" AS (${insertOrder(orderId, order, { rejectReason: reason })}),
    "new_audit" AS (${insertAudit('order.rejected', orderId, order, audit.actor, audit.payload)})
    SELECT * FROM "new_order"`;
  return onlyRow(rows);
}

/**
 * Guarda una orden ejecutada en una sola sentencia (DEF-005, P1): orden, posición, fill, asiento
 * contable, saldo y auditoría. Antes era una consulta por tabla, y el proceso de la API se quedaba
 * sin CPU armándolas.
 *
 * Corre dentro de la transacción que ya bloqueó la cuenta y leyó la posición. Las llaves foráneas
 * entre las filas nuevas se revisan al terminar la sentencia, así que el orden no importa. Si no
 * cambia exactamente una posición y una cuenta, lanza un error y la transacción se deshace.
 */
export async function writeFilledOrder(
  tx: Tx,
  order: OrderWrite,
  execution: ExecutionWrite,
  audit: AuditWrite,
): Promise<SavedOrder> {
  const { position, tick } = execution;
  const at = order.createdAt;
  const orderId = randomUUID();
  const fillId = randomUUID();
  const positionId = position.id ?? randomUUID();
  const payload = { ...audit.payload, fillId, positionId };

  const savePosition = position.id
    ? Prisma.sql`
        UPDATE "positions" SET "quantity" = ${position.quantity}::numeric,
          "cost_basis" = ${position.costBasis}::numeric,
          "avg_entry_price" = ${position.avgEntryPrice}::numeric,
          "realized_pnl" = ${position.realizedPnl}::numeric,
          "closed_at" = ${position.closedAt}::timestamptz, "updated_at" = ${at}::timestamptz
        WHERE "id" = ${positionId}::uuid AND "account_id" = ${order.accountId}::uuid
          AND "closed_at" IS NULL
        RETURNING 1`
    : Prisma.sql`
        INSERT INTO "positions" ("id", "account_id", "symbol", "side", "quantity", "cost_basis",
          "avg_entry_price", "realized_pnl", "opened_at", "updated_at", "closed_at")
        VALUES (${positionId}::uuid, ${order.accountId}::uuid, ${order.symbol}, 'long',
          ${position.quantity}::numeric, ${position.costBasis}::numeric,
          ${position.avgEntryPrice}::numeric, ${position.realizedPnl}::numeric,
          ${at}::timestamptz, ${at}::timestamptz, ${position.closedAt}::timestamptz)
        RETURNING 1`;

  const rows = await tx.$queryRaw<(OrderRow & { positions: number; accounts: number })[]>`
    WITH "new_order" AS (${insertOrder(orderId, order, { filledPrice: execution.price })}),
    "saved_position" AS (${savePosition}),
    "new_fill" AS (
      INSERT INTO "fills" ("id", "order_id", "account_id", "position_id", "symbol", "side",
        "quantity", "price", "notional", "realized_pnl", "tick_bid", "tick_ask", "tick_ts",
        "created_at")
      VALUES (${fillId}::uuid, ${orderId}::uuid, ${order.accountId}::uuid, ${positionId}::uuid,
        ${order.symbol}, ${order.side}::"order_side", ${order.quantity}::numeric,
        ${execution.price}::numeric, ${execution.notional}::numeric,
        ${execution.realizedPnl}::numeric, ${tick.bid}::numeric, ${tick.ask}::numeric,
        ${new Date(tick.ts)}::timestamptz, ${at}::timestamptz)
    ),
    "new_entry" AS (
      INSERT INTO "ledger_entries" ("account_id", "type", "amount", "balance_after", "fill_id",
        "created_at")
      VALUES (${order.accountId}::uuid,
        ${order.side === 'buy' ? 'trade_buy' : 'trade_sell'}::"ledger_entry_type",
        ${execution.ledgerAmount}::numeric, ${execution.balanceAfter}::numeric, ${fillId}::uuid,
        ${at}::timestamptz)
    ),
    "saved_account" AS (
      UPDATE "accounts" SET "balance" = ${execution.balanceAfter}::numeric,
        "updated_at" = ${at}::timestamptz
      WHERE "id" = ${order.accountId}::uuid
      RETURNING 1
    ),
    "new_audit" AS (${insertAudit('order.filled', orderId, order, audit.actor, payload)})
    SELECT "new_order".*, (SELECT count(*)::int FROM "saved_position") AS "positions",
      (SELECT count(*)::int FROM "saved_account") AS "accounts"
    FROM "new_order"`;
  const { positions, accounts, ...saved } = onlyRow(rows);
  if (positions !== 1 || accounts !== 1) {
    throw new Error(
      `La orden cambió ${positions} posiciones y ${accounts} cuentas; debía ser 1 y 1.`,
    );
  }
  return { order: saved, positionId };
}

function onlyRow<T>(rows: T[]): T {
  const [row] = rows;
  if (!row || rows.length !== 1) throw new Error(`La orden guardó ${rows.length} filas, no una.`);
  return row;
}
