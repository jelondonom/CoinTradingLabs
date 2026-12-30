import { z } from 'zod';
import { symbolSchema } from './instrument.js';
import { idSchema, priceSchema, quantitySchema, timestampSchema } from './primitives.js';
import { emptyAsUndefined } from './query.js';

/**
 * Ruta del servidor `api`: `POST` crea una orden y `GET` lista las órdenes de la cuenta. El
 * navegador usa `/api/orders`.
 */
export const ORDERS_PATH = '/orders';

/** Monto mínimo por orden en USD (D-01). Por debajo, el servidor rechaza con `below_minimum`. */
export const MIN_ORDER_USD = 10;

export const orderSideSchema = z.enum(['buy', 'sell']);
export type OrderSide = z.infer<typeof orderSideSchema>;

/** V0: solo órdenes market. */
export const orderTypeSchema = z.literal('market');
export type OrderType = z.infer<typeof orderTypeSchema>;

export const orderStatusSchema = z.enum(['pending', 'filled', 'rejected']);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

/** Motivos de rechazo de una orden. Todos son también códigos de `apiError`. */
export const ORDER_REJECT_REASONS = [
  'insufficient_funds',
  'insufficient_position',
  'invalid_quantity',
  'below_minimum',
  'no_price',
  'stale_price',
  'market_closed',
] as const;
export const orderRejectReasonSchema = z.enum(ORDER_REJECT_REASONS);
export type OrderRejectReason = z.infer<typeof orderRejectReasonSchema>;

/** Línea de la posición que dispara un cierre automático (D-42). */
export const orderTriggerSchema = z.enum(['stop_loss', 'take_profit']);
export type OrderTrigger = z.infer<typeof orderTriggerSchema>;

/**
 * Cuerpo de `POST /orders`. Se indica `quantity` (unidades del activo) o `amountUsd` (monto en
 * USD), exactamente uno de los dos. Con `amountUsd` el servidor calcula la cantidad con
 * `quantityPrecision`, redondeando hacia abajo (D-09). El mínimo de `MIN_ORDER_USD` lo valida el
 * servidor con `below_minimum`, no este esquema.
 */
export const placeOrderRequestSchema = z
  .object({
    symbol: symbolSchema,
    side: orderSideSchema,
    type: orderTypeSchema,
    quantity: quantitySchema.optional(),
    amountUsd: z.number().positive().finite().optional(),
    /** Generado por el cliente (UUID) para que un reintento no duplique la orden. */
    clientOrderId: idSchema,
  })
  .refine((order) => (order.quantity === undefined) !== (order.amountUsd === undefined), {
    message: 'Indica quantity o amountUsd, exactamente uno de los dos.',
  });
export type PlaceOrderRequest = z.infer<typeof placeOrderRequestSchema>;

export const orderSchema = z.object({
  id: idSchema,
  accountId: idSchema,
  /**
   * Obligatorio en lo que envía el cliente desde el contrato v2. Es `null` en un cierre automático
   * (`trigger`, D-42), que nadie envía, y en las órdenes anteriores a v2.
   */
  clientOrderId: idSchema.nullable(),
  symbol: symbolSchema,
  side: orderSideSchema,
  type: orderTypeSchema,
  /**
   * Cantidad ejecutada o pedida, en unidades del activo. Es 0 solo en una orden por monto rechazada
   * antes de tener una cantidad positiva: por `market_closed`, `no_price` o `stale_price` (no hay
   * precio con qué calcularla), o porque el monto, redondeado hacia abajo con `quantityPrecision`,
   * no alcanza una unidad.
   */
  quantity: z.number().nonnegative().finite(),
  /** Monto pedido en USD si la orden fue por monto (D-09); `null` si fue por cantidad. */
  amountUsd: z.number().positive().finite().nullable().default(null),
  status: orderStatusSchema,
  filledPrice: priceSchema.nullable(),
  rejectReason: orderRejectReasonSchema.nullable(),
  /** Qué línea disparó este cierre automático (D-42); `null` si la orden la envió el cliente. */
  trigger: orderTriggerSchema.nullable().default(null),
  /**
   * Precio de la línea que se disparó; `null` sin `trigger`. No es el de ejecución: la venta sale
   * al `bid` del tick que cruzó la línea (`filledPrice`).
   */
  triggerPrice: priceSchema.nullable().default(null),
  createdAt: timestampSchema,
  filledAt: timestampSchema.nullable(),
});
export type Order = z.infer<typeof orderSchema>;

export const ORDERS_DEFAULT_LIMIT = 50;
export const ORDERS_MAX_LIMIT = 100;

/**
 * Query de `GET /orders`: órdenes de la cuenta de la sesión, de la más nueva a la más antigua. Es
 * el historial de V0.1 (D-26). Para la página siguiente se envía el `nextCursor` de la respuesta
 * anterior. El cursor es opaco: lo arma y lo valida el Backend; uno que no reconoce responde 400
 * `validation_error`.
 */
export const ordersQuerySchema = z.object({
  limit: z.preprocess(
    emptyAsUndefined,
    z.coerce.number().int().min(1).max(ORDERS_MAX_LIMIT).default(ORDERS_DEFAULT_LIMIT),
  ),
  cursor: z.preprocess(emptyAsUndefined, z.string().max(256).optional()),
});
export type OrdersQuery = z.infer<typeof ordersQuerySchema>;

/** Respuesta de `GET /orders`. */
export const ordersResponseSchema = z.object({
  orders: z.array(orderSchema).max(ORDERS_MAX_LIMIT),
  /** Cursor de la página siguiente; `null` si no hay más órdenes. */
  nextCursor: z.string().min(1).max(256).nullable(),
});
export type OrdersResponse = z.infer<typeof ordersResponseSchema>;
