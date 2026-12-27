import { getInstrument, type Position } from '@coin/shared';
import { t } from '../../i18n/index.js';
import { formatMoney, formatQuantity } from '../../lib/format.js';
import { estimateQuantity } from './estimate-quantity.js';

/** Lo que conviene saber antes de confirmar. Con `warning`, el servidor rechazaría la orden. */
export type ConfirmHint = { text: string; warning: boolean };

/**
 * En la confirmación de una venta: cuánto tiene el usuario. Avisa si la cantidad pasa de la posición, que
 * es lo que el servidor rechaza (`insufficient_position`, regla 8 de engine-rules). Se comparan cantidades
 * y no dólares: por el redondeo, vender 1.000 USD después de comprar 1.000 USD sí pasa.
 */
export function saleHint(
  position: Position | undefined,
  amountUsd: number,
  bid: number | undefined,
): ConfirmHint | null {
  if (!position || bid === undefined) return null;
  const { symbol } = position;
  const { quantityPrecision } = getInstrument(symbol);
  const value = formatMoney(position.quantity * bid);
  if ((estimateQuantity(amountUsd, bid, quantityPrecision) ?? 0) > position.quantity) {
    return { text: t('ticket.overPosition', { symbol, value }), warning: true };
  }
  const quantity = formatQuantity(position.quantity, quantityPrecision);
  return { text: t('ticket.holding', { quantity, symbol, value }), warning: false };
}
