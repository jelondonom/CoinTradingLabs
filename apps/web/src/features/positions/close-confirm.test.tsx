import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.js';
import { CloseConfirm, type CloseConfirmProps } from './close-confirm.js';
import { partSale } from './close-part.js';
import { btcPosition } from './test-data.js';

const BID = 43_371.4;

const PROPS: CloseConfirmProps = {
  symbol: 'BTCUSD',
  part: 100,
  sale: partSale(btcPosition(), 100, BID),
  blockedReason: null,
  sending: false,
  cancelRef: createRef(),
  onPart: () => undefined,
  onConfirm: () => undefined,
};
const render = (overrides: Partial<CloseConfirmProps> = {}) =>
  renderToStaticMarkup(<CloseConfirm {...PROPS} {...overrides} />);

describe('CloseConfirm', () => {
  it('pregunta qué se cierra y dice cuánto se vende y cuánto se recibe', () => {
    const html = render();
    expect(html).toContain(t('positions.confirmTitle', { symbol: 'BTCUSD' }));
    expect(html).toContain('0,02334');
    expect(html).toContain('1.012,28');
    expect(html).toMatch(/<button[^>]*data-testid="position-confirm"/);
  });

  it('al vender una parte, dice cuál, cuánto se vende y cuánto se recibe', () => {
    const html = render({ part: 50, sale: partSale(btcPosition(), 50, BID) });
    expect(html).toContain('¿Vender el 50\u00a0% de BTCUSD?');
    expect(html).toContain('0,01167');
    expect(html).toContain('506,14');
    expect(html).toContain('Vender 50\u00a0%');
    expect(html).not.toContain(t('positions.confirm'));
  });

  it('ofrece 25, 50, 75 % y "Todo", con una sola marcada', () => {
    const parts = render({ part: 75 }).match(/<button[^>]*position-part-[^>]*>/g) ?? [];
    expect(parts.map((button) => /position-part-(\d+)/.exec(button)?.[1])).toEqual([
      '25',
      '50',
      '75',
      '100',
    ]);
    expect(parts.map((button) => button.includes('aria-pressed="true"'))).toEqual([
      false,
      false,
      true,
      false,
    ]);
  });

  it('bloqueada: "Cerrar posición" desactivado con el motivo', () => {
    const html = render({
      blockedReason: 'Sin conexión',
      sale: partSale(btcPosition(), 100, undefined),
    });
    expect(html).toMatch(/<button[^>]*data-testid="position-confirm"[^>]*disabled=""/);
    expect(html).toContain('Sin conexión');
    expect(html).not.toContain('NaN');
  });

  it('enviando: lo dice el botón y ya no sale ningún motivo', () => {
    const html = render({ sending: true, blockedReason: 'Sin conexión' });
    expect(html).toContain(t('positions.closing'));
    expect(html).not.toContain('Sin conexión');
  });
});
