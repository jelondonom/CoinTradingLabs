import { z } from 'zod';
import { symbolSchema } from './instrument.js';
import {
  idSchema,
  moneySchema,
  priceSchema,
  quantitySchema,
  timestampSchema,
} from './primitives.js';

/**
 * El contrato admite cortos; en V0.1 solo hay largos (D-02) y eso lo aplica el motor de trading.
 */
export const positionSideSchema = z.enum(['long', 'short']);
export type PositionSide = z.infer<typeof positionSideSchema>;

/** Ruta del servidor `api` que lista las posiciones abiertas. El navegador usa `/api/positions`. */
export const POSITIONS_PATH = '/positions';

/** Posición abierta. Una posición cerrada deja de existir (ver `position.closed`). */
export const positionSchema = z.object({
  id: idSchema,
  accountId: idSchema,
  symbol: symbolSchema,
  side: positionSideSchema,
  quantity: quantitySchema,
  avgEntryPrice: priceSchema,
  /** Precio de valoración: `bid` para posiciones largas (D-10). */
  marketPrice: priceSchema,
  unrealizedPnl: moneySchema,
  realizedPnl: moneySchema,
  /**
   * Stop loss y take profit (D-42): el precio de cada línea, o `null` si no tiene. Cubren toda la
   * posición. Se cambian con `PUT /positions/:id/protection`.
   */
  stopLoss: priceSchema.nullable().default(null),
  takeProfit: priceSchema.nullable().default(null),
  openedAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Position = z.infer<typeof positionSchema>;

/** Respuesta de `GET /positions`: las posiciones abiertas de la cuenta de la sesión. */
export const positionsResponseSchema = z.object({
  positions: z.array(positionSchema),
});
export type PositionsResponse = z.infer<typeof positionsResponseSchema>;

/**
 * `POST /positions/:id/close`: cierra la posición completa con una orden market. Responde la orden
 * creada (`orderSchema`), 201 si es nueva y 200 si repite un `clientOrderId` ya usado.
 */
export const CLOSE_POSITION_ROUTE = '/positions/:id/close';
export const closePositionPath = (positionId: string): string =>
  `/positions/${encodeURIComponent(positionId)}/close`;

export const closePositionRequestSchema = z.object({
  /** Generado por el cliente (UUID) para que un reintento no cierre dos veces. */
  clientOrderId: idSchema,
});
export type ClosePositionRequest = z.infer<typeof closePositionRequestSchema>;

/**
 * `PUT /positions/:id/protection` (D-42): fija el stop loss y el take profit de una posición
 * abierta. Responde 200 con la posición (`positionSchema`).
 */
export const POSITION_PROTECTION_ROUTE = '/positions/:id/protection';
export const positionProtectionPath = (positionId: string): string =>
  `/positions/${encodeURIComponent(positionId)}/protection`;

/**
 * Siempre el estado completo: los dos campos son obligatorios y `null` quita esa línea. Este
 * esquema solo pide precios válidos; el servidor responde 422:
 * - `invalid_protection` si una línea ya está cruzada, si el stop loss no queda por debajo del take
 *   profit o si un precio trae más decimales que `pricePrecision`;
 * - `no_price` o `stale_price` si se pone o se mueve una línea sin precio vigente. Quitar una línea
 *   siempre se puede.
 */
export const positionProtectionRequestSchema = z.object({
  stopLoss: priceSchema.nullable(),
  takeProfit: priceSchema.nullable(),
});
export type PositionProtectionRequest = z.infer<typeof positionProtectionRequestSchema>;
