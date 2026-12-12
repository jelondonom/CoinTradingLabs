import type { InstrumentSymbol, Order, OrderSide, PlaceOrderRequest } from '@coin/shared';
import type { ApiFailure, ApiResult } from '../../lib/api/api-client.js';

/** Lo que el usuario confirmó: símbolo, lado y monto en USD (en centavos). */
export type OrderIntent = { symbol: InstrumentSymbol; side: OrderSide; amountUsd: number };

export type SendOutcome =
  /** El servidor respondió con la orden (201, o 200 si repetía un `clientOrderId`). */
  | { kind: 'order'; order: Order }
  /**
   * Sin orden en la respuesta. `unsure`: no se sabe si la orden se creó (sin respuesta, un error
   * sin el cuerpo del contrato, una respuesta que no cumple el contrato o un 5xx). Entonces el
   * próximo envío de la misma orden reutiliza su `clientOrderId`.
   */
  | { kind: 'failed'; failure: ApiFailure; unsure: boolean };

type SenderDeps = {
  placeOrder: (order: PlaceOrderRequest) => Promise<ApiResult<Order>>;
  newId: () => string;
};

/** No se sabe si el servidor creó la orden: el próximo envío de la misma reutiliza su id. */
function isUnsure(failure: ApiFailure): boolean {
  switch (failure.kind) {
    case 'network':
    case 'http':
    case 'invalid_response':
      return true;
    case 'api':
      return failure.status >= 500;
    case 'aborted':
      return false;
  }
}

type RetrySafeDeps<Intent> = {
  /** Qué hace que dos envíos sean "la misma orden". */
  keyOf: (intent: Intent) => string;
  submit: (intent: Intent, clientOrderId: string) => Promise<ApiResult<Order>>;
  newId: () => string;
};

/**
 * Envía órdenes sin duplicarlas. El `clientOrderId` de una orden se guarda hasta tener una
 * respuesta segura: si no se sabe si llegó, reenviar la misma orden usa el mismo id y el servidor
 * devuelve la original con 200 en vez de crear otra.
 *
 * Una orden distinta, o la misma después de una respuesta segura, lleva un id nuevo (P1 del
 * Gerente, 2026-12-10: repetir una compra ejecutada es otra orden). No hay reintentos
 * automáticos: cada intento gasta cupo (B3). Mientras hay una orden en camino no sale otra.
 */
export function createRetrySafeSender<Intent>(deps: RetrySafeDeps<Intent>) {
  let pending: { key: string; clientOrderId: string } | null = null;
  let inFlight = false;

  async function send(intent: Intent): Promise<SendOutcome | null> {
    if (inFlight) return null;
    const key = deps.keyOf(intent);
    const clientOrderId = pending?.key === key ? pending.clientOrderId : deps.newId();
    pending = { key, clientOrderId };
    inFlight = true;
    try {
      const result = await deps.submit(intent, clientOrderId);
      if (result.ok) {
        pending = null;
        return { kind: 'order', order: result.data };
      }
      // Cancelada por quien llamó: no hay nada que mostrar y el id sigue guardado.
      if (result.failure.kind === 'aborted') return null;
      const unsure = isUnsure(result.failure);
      if (!unsure) pending = null;
      return { kind: 'failed', failure: result.failure, unsure };
    } finally {
      inFlight = false;
    }
  }

  return {
    send,
    /** El id que usaría un reenvío de esta orden, si hay uno guardado. */
    pendingId: (intent: Intent): string | null =>
      pending?.key === deps.keyOf(intent) ? pending.clientOrderId : null,
  };
}

const intentKey = ({ symbol, side, amountUsd }: OrderIntent) => `${symbol}|${side}|${amountUsd}`;

/** Órdenes por monto del ticket (D-09): la misma orden es el mismo símbolo, lado y monto. */
export function createOrderSender(deps: SenderDeps) {
  return createRetrySafeSender<OrderIntent>({
    keyOf: intentKey,
    submit: (intent, clientOrderId) =>
      deps.placeOrder({ ...intent, type: 'market', clientOrderId }),
    newId: deps.newId,
  });
}

export type OrderSender = ReturnType<typeof createOrderSender>;
