import { getInstrument, type Order } from '@coin/shared';
import { t } from '../../i18n/index.js';
import { rejectReasonMessage } from '../../lib/api/error-message.js';
import { formatMoney, formatPrice, formatQuantity, formatTime } from '../../lib/format.js';

/**
 * Une las listas de órdenes (las páginas de `GET /orders` y las que llegan por el WS de cuenta) sin
 * repetir ninguna, de la más nueva a la más antigua, como las ordena el servidor (`createdAt` y,
 * en un empate, `id`).
 */
export function mergeOrders(...lists: readonly (readonly Order[])[]): Order[] {
  const byId = new Map<string, Order>();
  for (const list of lists) for (const order of list) byId.set(order.id, order);
  return [...byId.values()].sort(
    (a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
  );
}

export type HistoryRowView = {
  /** `data-state`: `filled`, `rejected` (o `pending`, que una orden market no debería tener). */
  state: Order['status'];
  /** `data-error-code` de una rechazada: su `rejectReason` tal cual. */
  code: string | undefined;
  symbol: string;
  buy: boolean;
  side: string;
  /** Es el cierre de una posición: una venta sin monto, porque la web siempre vende por monto (D-09). */
  close: boolean;
  /** Monto pedido, si la orden fue por monto (D-09). */
  requested: string;
  quantity: string;
  price: string;
  time: string;
  status: string;
  /** Por qué se rechazó, en palabras. */
  reason: string | undefined;
  /** Para celular: "0,02334 a 42.828,10" o, si no se ejecutó, lo que se pidió. */
  summary: string;
};

/** Cómo se ve una orden en el historial (boceto `terminal-v2`). */
export function historyRowView(order: Order, now?: number): HistoryRowView {
  const instrument = getInstrument(order.symbol);
  const buy = order.side === 'buy';
  const byAmount = order.amountUsd !== null;
  // De una orden por monto que se rechazó no quedó ninguna cantidad, aunque el servidor diga cuánta sería.
  const hasQuantity = order.quantity > 0 && !(byAmount && order.status === 'rejected');
  const quantity = hasQuantity ? formatQuantity(order.quantity, instrument.quantityPrecision) : '—';
  const price =
    order.filledPrice === null ? '—' : formatPrice(order.filledPrice, instrument.pricePrecision);
  const requested = order.amountUsd === null ? '—' : formatMoney(order.amountUsd);
  const summary =
    order.status === 'filled' && hasQuantity && order.filledPrice !== null
      ? t('history.at', { quantity, price })
      : byAmount
        ? requested
        : quantity;
  return {
    state: order.status,
    code: order.status === 'rejected' ? (order.rejectReason ?? undefined) : undefined,
    symbol: order.symbol,
    buy,
    side: t(buy ? 'history.buy' : 'history.sell'),
    close: !buy && !byAmount,
    requested,
    quantity,
    price,
    time: formatTime(order.createdAt, now),
    status: t(
      order.status === 'filled'
        ? 'history.filled'
        : order.status === 'rejected'
          ? 'history.rejected'
          : 'history.pending',
    ),
    reason:
      order.status === 'rejected' && order.rejectReason
        ? rejectReasonMessage(order.rejectReason)
        : undefined,
    summary,
  };
}
