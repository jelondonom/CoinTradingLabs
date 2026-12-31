import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.js';
import { historyRowView, mergeOrders } from './history.js';
import { anOrder } from './test-data.js';

describe('mergeOrders', () => {
  it('une páginas y órdenes del WS sin repetir, de la más nueva a la más antigua', () => {
    const old = anOrder({ createdAt: 100 });
    const mid = anOrder({ createdAt: 200 });
    const fresh = anOrder({ createdAt: 300 });
    const merged = mergeOrders([fresh, mid], [mid, old]);
    expect(merged.map((order) => order.id)).toEqual([fresh.id, mid.id, old.id]);
  });

  it('en un empate de hora desempata por id, como el servidor', () => {
    const a = anOrder({ id: '00000000-0000-4000-8000-00000000000a', createdAt: 5 });
    const b = anOrder({ id: '00000000-0000-4000-8000-00000000000b', createdAt: 5 });
    expect(mergeOrders([a], [b]).map((order) => order.id)).toEqual([b.id, a.id]);
  });
});

describe('historyRowView', () => {
  it('ejecutada por monto: lado, monto pedido, cantidad y precio', () => {
    const view = historyRowView(anOrder({ createdAt: Date.UTC(2026, 11, 12, 15) }));
    expect(view).toMatchObject({
      state: 'filled',
      code: undefined,
      symbol: 'BTCUSD',
      buy: true,
      side: t('history.buy'),
      requested: '1.000,00\u00a0USD',
      quantity: '0,02334',
      price: '42.828,10',
      status: t('history.filled'),
      reason: undefined,
    });
    expect(view.close).toBe(false);
    expect(view.summary).toBe('0,02334 a 42.828,10');
  });

  it('venta de cierre: sin monto pedido, dice "Venta" y lleva la marca "Cierre" (P3)', () => {
    const view = historyRowView(anOrder({ side: 'sell', amountUsd: null }));
    expect(view).toMatchObject({
      buy: false,
      side: t('history.sell'),
      requested: '—',
      close: true,
    });
    expect(historyRowView(anOrder({ side: 'sell' })).close).toBe(false);
  });

  it('rechazada: el motivo en palabras y el código crudo para data-error-code', () => {
    const view = historyRowView(
      anOrder({
        amountUsd: 5,
        // El servidor dice cuánta sería, pero no quedó ninguna.
        quantity: 0.00011,
        status: 'rejected',
        rejectReason: 'below_minimum',
        filledPrice: null,
        filledAt: null,
      }),
    );
    expect(view).toMatchObject({
      state: 'rejected',
      code: 'below_minimum',
      quantity: '—',
      price: '—',
      status: t('history.rejected'),
    });
    expect(view.reason).toContain('10,00');
    expect(view.summary).toBe('5,00\u00a0USD');
  });
});
