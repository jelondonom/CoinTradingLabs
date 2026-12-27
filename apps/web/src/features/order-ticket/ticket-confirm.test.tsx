import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ignoreRepeatedPress } from '../../components/confirm-dialog.js';
import { t } from '../../i18n/index.js';
import { TicketConfirm, type ConfirmProps } from './ticket-confirm.js';

const PROPS: ConfirmProps = {
  side: 'buy',
  symbol: 'BTCUSD',
  amountUsd: 1000,
  price: 42_827.3,
  hint: null,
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
    expect(html).toContain(t('ticket.confirmBuyTitle', { symbol: 'BTCUSD' }));
    expect(html).toContain('1.000,00');
    expect(html).toContain('0,02334 BTCUSD');
    expect(html).toContain('42.827,30');
    expect(html).toContain('999,59');
    expect(html).toContain('data-testid="ticket-confirm"');
    expect(html).toContain('data-testid="ticket-cancel"');
  });

  it('en la venta usa el bid y lo recibido con el centavo hacia abajo', () => {
    const html = render({ side: 'sell', price: 42_818.9 });
    expect(html).toContain(t('ticket.confirmSellTitle', { symbol: 'BTCUSD' }));
    // 0,02335 × 42.818,90 = 999,821… → 999,82
    expect(html).toContain('999,82');
  });

  it('dice lo que conviene saber antes de confirmar; si el servidor la rechazaría, como aviso', () => {
    const warned = (warning: boolean) =>
      render({ side: 'sell', hint: { text: 'Tienes 0,01 BTCUSD', warning } });
    for (const warning of [false, true]) expect(warned(warning)).toContain('Tienes 0,01 BTCUSD');
    expect(warned(false)).not.toContain('text-warn-text');
    expect(warned(true)).toContain('text-warn-text');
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
