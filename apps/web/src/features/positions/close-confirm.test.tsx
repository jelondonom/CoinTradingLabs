import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.js';
import { CloseConfirm, closeEstimate, type CloseConfirmProps } from './close-confirm.js';
import { btcPosition } from './test-data.js';

const PROPS: CloseConfirmProps = {
  position: btcPosition(),
  bid: 43_371.4,
  blockedReason: null,
  layout: 'sheet',
  onConfirm: () => undefined,
  onCancel: () => undefined,
};
const render = (overrides: Partial<CloseConfirmProps> = {}) =>
  renderToStaticMarkup(<CloseConfirm {...PROPS} {...overrides} />);

describe('closeEstimate', () => {
  it('recibe redondear hacia abajo(cantidad × bid) y el resultado es eso menos lo pagado', () => {
    // 0,02334 × 43.371,40 = 1.012,288… → 1.012,28; 1.012,28 − 999,61 = 12,67
    expect(closeEstimate(btcPosition(), 43_371.4)).toEqual({ proceeds: 1012.28, pnl: 12.67 });
  });

  it('sin precio no estima', () => {
    expect(closeEstimate(btcPosition(), undefined)).toBeNull();
  });

  it('una posición chica no se bloquea por el mínimo: solo se estima (D-31)', () => {
    const tiny = btcPosition({ quantity: 0.0001, marketPrice: 43_000, unrealizedPnl: 0.02 });
    expect(closeEstimate(tiny, 43_000)?.proceeds).toBe(4.3);
  });
});

describe('CloseConfirm', () => {
  it('en celular: hoja modal con lo que vende, el bid, lo que recibe y el resultado', () => {
    const html = render();
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain(t('positions.confirmTitle', { symbol: 'BTCUSD' }));
    expect(html).toContain('0,02334 BTCUSD (todo)');
    expect(html).toContain('43.371,40');
    expect(html).toContain('1.012,28');
    expect(html).toContain('+12,67');
    expect(html).toContain('data-testid="position-confirm"');
    expect(html).toContain('data-testid="position-cancel"');
  });

  it('en escritorio: pequeña, en una línea, sin aria-modal', () => {
    const html = render({ layout: 'inline' });
    expect(html).not.toContain('aria-modal');
    expect(html).toContain(t('positions.confirmTitleShort', { symbol: 'BTCUSD' }));
    expect(html).toContain('recibes ≈ 1.012,28');
  });

  it('bloqueada: Confirmar desactivado con el motivo', () => {
    const html = render({ blockedReason: 'Sin conexión', bid: undefined });
    expect(html).toMatch(/<button[^>]*data-testid="position-confirm"[^>]*disabled=""/);
    expect(html).toContain('Sin conexión');
    expect(html).not.toContain('NaN');
  });
});
