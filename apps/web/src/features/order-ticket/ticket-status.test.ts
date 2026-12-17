import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.js';
import {
  TICKET_STATUS_MESSAGE,
  ticketAnnouncement,
  ticketStatus,
  type TicketStatusInput,
} from './ticket-status.js';

const READY: TicketStatusInput = {
  connected: true,
  session: 'authenticated',
  symbol: 'live',
  belowMinimum: false,
  sending: false,
};
const status = (overrides: Partial<TicketStatusInput>) => ticketStatus({ ...READY, ...overrides });

describe('ticketStatus', () => {
  it('con conexión, sesión, precio vivo y monto suficiente es ready', () => {
    expect(status({})).toBe('ready');
  });

  it('una orden en camino es sending, antes que todo', () => {
    expect(status({ sending: true, connected: false, belowMinimum: true })).toBe('sending');
  });

  it('sin conexión es offline, aunque falte la sesión o el precio esté obsoleto', () => {
    expect(status({ connected: false })).toBe('offline');
    expect(status({ connected: false, session: 'anonymous', symbol: 'stale' })).toBe('offline');
  });

  it('sin sesión es no-session, antes que el precio obsoleto', () => {
    expect(status({ session: 'anonymous', symbol: 'stale' })).toBe('no-session');
  });

  it('si la sesión no se pudo comprobar o se está comprobando, no pide ingresar ni deja operar', () => {
    expect(status({ session: 'unknown' })).toBe('offline');
    expect(status({ session: 'checking' })).toBe('offline');
  });

  it('precio obsoleto o sin ningún precio es stale; deshabilitado es unavailable', () => {
    expect(status({ symbol: 'stale' })).toBe('stale');
    expect(status({ symbol: 'no-price' })).toBe('stale');
    expect(status({ symbol: 'unavailable', belowMinimum: true })).toBe('unavailable');
  });

  it('un monto que no llega al mínimo es below-minimum', () => {
    expect(status({ belowMinimum: true })).toBe('below-minimum');
  });

  it('cada estado que no deja operar tiene su texto', () => {
    for (const key of Object.values(TICKET_STATUS_MESSAGE)) {
      expect(t(key, { symbol: 'BTCUSD', min: '10,00 USD' })).not.toMatch(/\{|^$/);
    }
  });
});

describe('ticketAnnouncement: lo que oye el lector de pantalla (A6)', () => {
  it('dice el estado, sin cifras que cambien con el precio', () => {
    expect(ticketAnnouncement(READY, 'BTCUSD')).toBe(t('ticket.ready'));
    expect(ticketAnnouncement({ ...READY, connected: false }, 'BTCUSD')).toBe(t('ticket.offline'));
    expect(ticketAnnouncement({ ...READY, symbol: 'stale' }, 'BTCUSD')).toBe(
      t('ticket.stale', { symbol: 'BTCUSD' }),
    );
  });

  it('bajo el mínimo dice el mínimo, sin dejar la variable a la vista', () => {
    const text = ticketAnnouncement({ ...READY, belowMinimum: true }, 'BTCUSD');
    expect(text).not.toMatch(/[{}]/);
    expect(text).not.toBe(t('ticket.ready'));
  });
});
