import { getInstrument } from '@coin/shared';
import { t, type MessageKey } from '../../i18n/index.js';
import {
  errorCodeAttribute,
  errorMessage,
  rejectReasonMessage,
} from '../../lib/api/error-message.js';
import { formatMoney, formatPrice, formatQuantity } from '../../lib/format.js';
import { centsDown, centsUp } from './order-math.js';
import type { SendOutcome } from './order-sender.js';

/** Lo que muestra `ticket-result`. `code` va en `data-error-code` (regla 5 de data-testid). */
export type ResultView = {
  state: 'success' | 'error';
  code?: string;
  title: string;
  detail: string;
  /** No se sabe si la orden llegó: "Reintentar" la reenvía con el mismo `clientOrderId`. */
  retry: boolean;
};

/** Títulos del resultado. El ticket y el cierre de posición dicen cosas distintas. */
export type ResultTexts = Record<
  'bought' | 'sold' | 'rejected' | 'pending' | 'unsure' | 'failed',
  MessageKey
>;

export const TICKET_RESULT_TEXTS: ResultTexts = {
  bought: 'ticket.boughtTitle',
  sold: 'ticket.soldTitle',
  rejected: 'ticket.rejectedTitle',
  pending: 'ticket.pendingTitle',
  unsure: 'ticket.unsureTitle',
  failed: 'ticket.failedTitle',
};

/**
 * Resultado de un envío, con los datos tal como los responde el servidor (`orderSchema`). Lo
 * gastado o recibido es `cantidad × precio` con el centavo en la dirección del motor (D-01): es el
 * mismo `notional` que el servidor descuenta o abona.
 */
export function resultView(
  outcome: SendOutcome,
  texts: ResultTexts = TICKET_RESULT_TEXTS,
): ResultView {
  if (outcome.kind === 'failed') {
    const message = errorMessage(outcome.failure) ?? t('errors.unknown');
    const code = errorCodeAttribute(outcome.failure);
    return outcome.unsure
      ? {
          state: 'error',
          code,
          title: t(texts.unsure),
          detail: `${message} ${t('ticket.unsureHint')}`,
          retry: true,
        }
      : { state: 'error', code, title: t(texts.failed), detail: message, retry: false };
  }

  const { order } = outcome;
  if (order.status === 'rejected') {
    return {
      state: 'error',
      code: order.rejectReason ?? undefined,
      title: t(texts.rejected),
      detail: order.rejectReason ? rejectReasonMessage(order.rejectReason) : t('errors.unknown'),
      retry: false,
    };
  }
  if (order.status !== 'filled' || order.filledPrice === null) {
    return {
      state: 'success',
      title: t(texts.pending),
      detail: t('ticket.pendingDetail'),
      retry: false,
    };
  }

  const instrument = getInstrument(order.symbol);
  const notional = order.quantity * order.filledPrice;
  const buy = order.side === 'buy';
  return {
    state: 'success',
    title: t(buy ? texts.bought : texts.sold),
    detail: t(buy ? 'ticket.bought' : 'ticket.sold', {
      quantity: formatQuantity(order.quantity, instrument.quantityPrecision),
      symbol: order.symbol,
      price: formatPrice(order.filledPrice, instrument.pricePrecision),
      amount: formatMoney(buy ? centsUp(notional) : centsDown(notional)),
    }),
    retry: false,
  };
}
