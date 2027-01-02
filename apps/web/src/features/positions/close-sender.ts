import type {
  ClosePositionRequest,
  InstrumentSymbol,
  Order,
  PlaceOrderRequest,
} from '@coin/shared';
import type { ApiResult } from '../../lib/api/api-client.js';
import { createRetrySafeSender } from '../order-ticket/order-sender.js';
import type { ClosePart, PartSale, PricedSale } from './close-part.js';

/** Lo que el usuario confirmó, con los números que vio: cerrar la posición o vender una parte. */
export type CloseIntent = { positionId: string; symbol: InstrumentSymbol } & (
  | { part: 100; sale: PartSale }
  /** `held`: cuánto había en la posición. */
  | { part: Exclude<ClosePart, 100>; sale: PricedSale; held: number }
);

type CloseDeps = {
  closePosition: (positionId: string, body: ClosePositionRequest) => Promise<ApiResult<Order>>;
  placeOrder: (order: PlaceOrderRequest) => Promise<ApiResult<Order>>;
  newId: () => string;
};

/**
 * Cierres y ventas de una parte sin duplicarlos: el mismo envío seguro del ticket (F6). Reintentar lo mismo,
 * cuando no se supo si llegó, usa el mismo `clientOrderId`; el servidor devuelve la orden original con 200
 * aunque la posición ya no exista (C1).
 *
 * Una parte es la misma si vende la misma cantidad de la misma posición, aunque el monto cambie con el precio.
 * Si la primera sí llegó, la posición ya es más pequeña: lo que se venda de ahí es otra venta.
 */
export function createCloseSender(deps: CloseDeps) {
  return createRetrySafeSender<CloseIntent>({
    keyOf: (intent) =>
      intent.part === 100
        ? intent.positionId
        : `${intent.positionId}|${intent.held}|${intent.sale.quantity}`,
    submit: (intent, clientOrderId) =>
      intent.part === 100
        ? deps.closePosition(intent.positionId, { clientOrderId })
        : deps.placeOrder({
            symbol: intent.symbol,
            side: 'sell',
            type: 'market',
            amountUsd: intent.sale.amountUsd,
            clientOrderId,
          }),
    newId: deps.newId,
  });
}
