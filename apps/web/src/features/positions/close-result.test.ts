import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.js';
import { closeResultView } from './close-result.js';
import { anOrder } from './test-data.js';

describe('closeResultView', () => {
  it('cerrada: lo vendido, el precio y lo recibido con el centavo hacia abajo', () => {
    const view = closeResultView({
      kind: 'order',
      order: anOrder({ side: 'sell', amountUsd: null, filledPrice: 43_370.8 }),
    });
    expect(view.state).toBe('success');
    expect(view.title).toBe(t('positions.closedTitle'));
    // 0,02334 × 43.370,80 = 1.012,274… → 1.012,27
    expect(view.detail).toContain('0,02334 BTCUSD a 43.370,80');
    expect(view.detail).toContain('1.012,27');
  });

  it('rechazada: el motivo y el código crudo', () => {
    const view = closeResultView({
      kind: 'order',
      order: anOrder({
        side: 'sell',
        status: 'rejected',
        rejectReason: 'stale_price',
        filledPrice: null,
      }),
    });
    expect(view).toMatchObject({ state: 'error', code: 'stale_price', retry: false });
    expect(view.title).toBe(t('positions.notClosedTitle'));
  });

  it('404: la posición ya no está abierta (D-27), sin reintento', () => {
    const view = closeResultView({
      kind: 'failed',
      unsure: false,
      failure: {
        kind: 'api',
        status: 404,
        code: 'not_found',
        knownCode: 'not_found',
        message: 'No existe.',
      },
    });
    expect(view).toMatchObject({ state: 'error', code: 'not_found', retry: false });
    expect(view.detail).toBe(t('positions.gone'));
  });

  it('sin respuesta: "No supimos si el cierre llegó" con Reintentar', () => {
    const view = closeResultView({
      kind: 'failed',
      unsure: true,
      failure: { kind: 'network', reason: 'timeout' },
    });
    expect(view).toMatchObject({ state: 'error', code: 'network', retry: true });
    expect(view.title).toBe(t('positions.unsureTitle'));
  });
});
