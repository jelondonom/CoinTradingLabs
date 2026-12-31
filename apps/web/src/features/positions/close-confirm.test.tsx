import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.js';
import { CloseConfirm, closeProceeds, type CloseConfirmProps } from './close-confirm.js';
import { btcPosition } from './test-data.js';

const PROPS: CloseConfirmProps = {
  position: btcPosition(),
  bid: 43_371.4,
  blockedReason: null,
  sending: false,
  cancelRef: createRef(),
  onConfirm: () => undefined,
};
const render = (overrides: Partial<CloseConfirmProps> = {}) =>
  renderToStaticMarkup(<CloseConfirm {...PROPS} {...overrides} />);

describe('closeProceeds', () => {
  it('recibe redondear hacia abajo(cantidad × bid)', () => {
    // 0,02334 × 43.371,40 = 1.012,288… → 1.012,28
    expect(closeProceeds(btcPosition(), 43_371.4)).toBe(1012.28);
  });

  it('sin precio no estima', () => {
    expect(closeProceeds(btcPosition(), undefined)).toBeNull();
    expect(closeProceeds(btcPosition(), 0)).toBeNull();
  });

  it('una posición chica no se bloquea por el mínimo: solo se estima (D-31)', () => {
    expect(closeProceeds(btcPosition({ quantity: 0.0001 }), 43_000)).toBe(4.3);
  });
});

describe('CloseConfirm', () => {
  it('pregunta qué se cierra y dice cuánto se vende y cuánto se recibe', () => {
    const html = render();
    expect(html).toContain(t('positions.confirmTitle', { symbol: 'BTCUSD' }));
    expect(html).toContain('0,02334');
    expect(html).toContain('1.012,28');
    expect(html).toMatch(/<button[^>]*data-testid="position-confirm"/);
  });

  it('bloqueada: "Cerrar posición" desactivado con el motivo', () => {
    const html = render({ blockedReason: 'Sin conexión', bid: undefined });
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
