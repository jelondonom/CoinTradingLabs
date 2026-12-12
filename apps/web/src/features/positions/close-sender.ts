import type { ClosePositionRequest, InstrumentSymbol, Order } from '@coin/shared';
import type { ApiResult } from '../../lib/api/api-client.js';
import { createRetrySafeSender } from '../order-ticket/order-sender.js';

/** El cierre que el usuario confirmó. El símbolo solo sirve para mostrar el resultado. */
export type CloseIntent = { positionId: string; symbol: InstrumentSymbol };

type CloseDeps = {
  closePosition: (positionId: string, body: ClosePositionRequest) => Promise<ApiResult<Order>>;
  newId: () => string;
};

/**
 * Cierres de posición (tarea 8) sin duplicarlos: el mismo envío seguro del ticket (F6). Reintentar
 * el cierre de la misma posición, cuando no se supo si llegó, usa el mismo `clientOrderId`; el
 * servidor devuelve la orden original con 200 aunque la posición ya no exista (C1).
 */
export function createCloseSender(deps: CloseDeps) {
  return createRetrySafeSender<CloseIntent>({
    keyOf: (intent) => intent.positionId,
    submit: (intent, clientOrderId) => deps.closePosition(intent.positionId, { clientOrderId }),
    newId: deps.newId,
  });
}
