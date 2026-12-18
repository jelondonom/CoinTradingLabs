import { MIN_ORDER_USD } from '@coin/shared';
import { t, type MessageKey } from '../../i18n/index.js';
import { formatMoney } from '../../lib/format.js';
import type { SessionStatus } from '../../stores/session-store.js';
import type { SymbolState } from '../symbols/symbol-state.js';

/** Estado del ticket en `data-state` (`docs/qa/data-testid.md`, D-29 y F6). */
export type TicketStatus =
  'ready' | 'sending' | 'offline' | 'no-session' | 'stale' | 'unavailable' | 'below-minimum';

export type TicketStatusInput = {
  /** Hay conexión con market-data. */
  connected: boolean;
  session: SessionStatus;
  /** Estado del símbolo activo (`symbolState`). */
  symbol: SymbolState;
  /** El costo estimado no llega a `MIN_ORDER_USD`, o no hay monto. */
  belowMinimum: boolean;
  /** Hay una orden en camino. */
  sending: boolean;
};

/**
 * Por qué el ticket deja operar o no, en este orden: una orden en camino, la conexión, la sesión,
 * el precio del símbolo, su disponibilidad y el monto mínimo.
 *
 * `no-session` es solo para `anonymous`. Si la sesión no se pudo comprobar (`unknown`) o se está
 * comprobando, la cookie puede seguir vigente: no se pide ingresar, pero tampoco se opera, y se
 * muestra como un problema de conexión. Sin ningún tick no hay precio, igual que `stale`.
 */
export function ticketStatus(input: TicketStatusInput): TicketStatus {
  if (input.sending) return 'sending';
  if (!input.connected) return 'offline';
  if (input.session === 'anonymous') return 'no-session';
  if (input.session !== 'authenticated') return 'offline';
  if (input.symbol === 'stale' || input.symbol === 'no-price') return 'stale';
  if (input.symbol === 'unavailable') return 'unavailable';
  if (input.belowMinimum) return 'below-minimum';
  return 'ready';
}

/** Texto de cada estado que no deja operar. `ready` lo arma el ticket con el saldo o la posición. */
export const TICKET_STATUS_MESSAGE: Record<Exclude<TicketStatus, 'ready'>, MessageKey> = {
  sending: 'ticket.sending',
  offline: 'ticket.offline',
  'no-session': 'ticket.noSession',
  stale: 'ticket.stale',
  unavailable: 'ticket.unavailable',
  'below-minimum': 'errors.belowMinimum',
};

/** El motivo escrito de un estado que no deja operar. */
export function ticketStatusMessage(
  status: Exclude<TicketStatus, 'ready'>,
  symbol: string,
): string {
  return t(TICKET_STATUS_MESSAGE[status], { symbol, min: formatMoney(MIN_ORDER_USD) });
}

/**
 * Lo que oye el lector de pantalla (A6). Solo cambia con el estado: `ticket-status` lleva el saldo
 * o el valor de la posición, que cambia con cada precio. El envío no se anuncia aquí: lo dicen el
 * botón y después el resultado.
 */
export function ticketAnnouncement(input: Omit<TicketStatusInput, 'sending'>, symbol: string) {
  const status = ticketStatus({ ...input, sending: false });
  return status === 'ready' ? t('ticket.ready') : ticketStatusMessage(status, symbol);
}
