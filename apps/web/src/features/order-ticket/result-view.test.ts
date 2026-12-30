import type { Order } from '@coin/shared';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.js';
import { resultView } from './result-view.js';

const ORDER: Order = {
  id: '6f9c1d2e-0000-4000-8000-000000000001',
  accountId: '6f9c1d2e-0000-4000-8000-000000000002',
  clientOrderId: '6f9c1d2e-0000-4000-8000-000000000003',
  symbol: 'BTCUSD',
  side: 'buy',
  type: 'market',
  quantity: 0.02334,
  amountUsd: 1000,
  status: 'filled',
  filledPrice: 42_828.1,
  rejectReason: null,
  trigger: null,
  triggerPrice: null,
  createdAt: 1,
  filledAt: 1,
};

describe('resultView', () => {
  it('compra ejecutada: cantidad, precio y lo gastado con el centavo hacia arriba', () => {
    const view = resultView({ kind: 'order', order: ORDER });
    expect(view).toMatchObject({ state: 'success', title: t('ticket.boughtTitle'), retry: false });
    expect(view.code).toBeUndefined();
    // 0,02334 × 42.828,10 = 999,6078… → 999,61
    expect(view.detail).toContain('0,02334 BTCUSD a 42.828,10');
    expect(view.detail).toContain('999,61');
  });

  it('venta ejecutada: lo recibido con el centavo hacia abajo', () => {
    const view = resultView({ kind: 'order', order: { ...ORDER, side: 'sell' } });
    expect(view.title).toBe(t('ticket.soldTitle'));
    expect(view.detail).toContain('999,60');
  });

  it('orden rechazada (201): el motivo en español y el código crudo', () => {
    const view = resultView({
      kind: 'order',
      order: { ...ORDER, status: 'rejected', filledPrice: null, rejectReason: 'stale_price' },
    });
    expect(view).toMatchObject({
      state: 'error',
      code: 'stale_price',
      detail: t('errors.stalePrice'),
      retry: false,
    });
  });

  it('sin saber si llegó: código network y botón de reintento', () => {
    const view = resultView({
      kind: 'failed',
      failure: { kind: 'network', reason: 'timeout' },
      unsure: true,
    });
    expect(view).toMatchObject({ state: 'error', code: 'network', retry: true });
    expect(view.title).toBe(t('ticket.unsureTitle'));
    expect(view.detail).toContain(t('ticket.unsureHint'));
  });

  it('429: la espera en palabras, sin reintento', () => {
    const view = resultView({
      kind: 'failed',
      failure: {
        kind: 'api',
        status: 429,
        code: 'rate_limited',
        knownCode: 'rate_limited',
        message: '',
        retryAfterSeconds: 30,
      },
      unsure: false,
    });
    expect(view).toMatchObject({ code: 'rate_limited', retry: false });
    expect(view.detail).toContain('30 segundos');
  });
});
