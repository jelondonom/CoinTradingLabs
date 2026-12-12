import { t } from '../../i18n/index.js';
import type { SendOutcome } from '../order-ticket/order-sender.js';
import { resultView, type ResultTexts, type ResultView } from '../order-ticket/result-view.js';

const CLOSE_TEXTS: ResultTexts = {
  bought: 'ticket.boughtTitle',
  sold: 'positions.closedTitle',
  rejected: 'positions.notClosedTitle',
  pending: 'ticket.pendingTitle',
  unsure: 'positions.unsureTitle',
  failed: 'positions.notClosedTitle',
};

/**
 * Lo que muestra `position-result` tras un cierre: lo mismo que el ticket, con sus propios títulos.
 * El 404 de una posición ajena, cerrada o inexistente es uno solo (D-27): aquí, la de la pantalla
 * ya no está abierta.
 */
export function closeResultView(outcome: SendOutcome): ResultView {
  if (
    outcome.kind === 'failed' &&
    outcome.failure.kind === 'api' &&
    outcome.failure.code === 'not_found'
  ) {
    return {
      state: 'error',
      code: 'not_found',
      title: t('positions.notClosedTitle'),
      detail: t('positions.gone'),
      retry: false,
    };
  }
  return resultView(outcome, CLOSE_TEXTS);
}
