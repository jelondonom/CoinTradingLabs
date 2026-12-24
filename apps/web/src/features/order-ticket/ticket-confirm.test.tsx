import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.js';
import { ignoreRepeatedPress, TicketConfirm, type ConfirmProps } from './ticket-confirm.js';

const PROPS: ConfirmProps = {
  side: 'buy',
  symbol: 'BTCUSD',
  amountUsd: 1000,
  price: 42_827.3,
  blockedReason: null,
  layout: 'inline',
  onConfirm: () => undefined,
  onCancel: () => undefined,
};
const render = (overrides: Partial<ConfirmProps> = {}) =>
  renderToStaticMarkup(<TicketConfirm {...PROPS} {...overrides} />);

describe('TicketConfirm', () => {
  it('muestra símbolo, monto, cantidad, precio y costo estimado', () => {
    const html = render();
    expect(html).toContain(t('ticket.confirmBuyTitle'));
    expect(html).toContain('1.000,00');
    expect(html).toContain('0,02334 BTCUSD');
    expect(html).toContain('42.827,30');
    expect(html).toContain('999,59');
    expect(html).toContain('data-testid="ticket-confirm"');
    expect(html).toContain('data-testid="ticket-cancel"');
  });

  it('en la venta usa el bid y lo recibido con el centavo hacia abajo', () => {
    const html = render({ side: 'sell', price: 42_818.9 });
    expect(html).toContain(t('ticket.confirmSellTitle'));
    // 0,02335 × 42.818,90 = 999,821… → 999,82
    expect(html).toContain('999,82');
  });

  it('si el ticket deja de estar listo, Confirmar se desactiva con el motivo', () => {
    const html = render({ blockedReason: 'Sin conexión' });
    expect(html).toMatch(/<button[^>]*data-testid="ticket-confirm"[^>]*disabled=""/);
    expect(html).toContain('Sin conexión');
  });

  it('en celular es una hoja modal; en escritorio, la columna del ticket', () => {
    expect(render({ layout: 'sheet' })).toContain('aria-modal="true"');
    expect(render({ layout: 'inline' })).not.toContain('aria-modal');
    expect(render({ layout: 'inline' })).toContain(t('ticket.confirmKeys'));
  });

  it('la ventana puede recibir el foco: tocar su texto no lo saca de ella y Esc sigue cerrando', () => {
    for (const layout of ['sheet', 'inline'] as const) {
      expect(render({ layout })).toMatch(/<div role="dialog" tabindex="-1"/);
    }
  });

  it('una repetición de Enter o Espacio no confirma: solo una pulsación nueva', () => {
    let prevented = 0;
    const press = (repeat: boolean, key = 'Enter') =>
      ignoreRepeatedPress({
        key,
        repeat,
        preventDefault: () => {
          prevented += 1;
        },
      });
    press(false);
    expect(prevented).toBe(0);
    press(true);
    press(true, ' ');
    expect(prevented).toBe(2);
    press(true, 'Escape');
    expect(prevented).toBe(2);
  });
});
