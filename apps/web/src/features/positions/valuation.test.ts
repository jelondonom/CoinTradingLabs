import { describe, expect, it } from 'vitest';
import { aaplPosition, btcPosition } from './test-data.js';
import { costBasis, liveAccount, valuePosition } from './valuation.js';

describe('costBasis', () => {
  it('despeja lo pagado de la valoración del servidor, al centavo', () => {
    expect(costBasis(btcPosition())).toBe(999.61);
    expect(costBasis(aaplPosition())).toBe(1387.72);
  });
});

describe('valuePosition', () => {
  it('con el bid vivo usa el cálculo del motor: redondear(cantidad × bid) − pagado', () => {
    // 0,02334 × 43.375,20 = 1.012,377… → 1.012,38; 1.012,38 − 999,61 = 12,77
    const valuation = valuePosition(btcPosition(), 43_375.2);
    expect(valuation).toMatchObject({ price: 43_375.2, value: 1012.38, pnl: 12.77, live: true });
    expect(valuation.pnlPct).toBeCloseTo((12.77 / 999.61) * 100, 10);
  });

  it('sin tick usa el precio y el P&L del servidor tal cual', () => {
    expect(valuePosition(aaplPosition(), undefined)).toMatchObject({
      price: 344.88,
      value: 1379.52,
      pnl: -8.2,
      live: false,
    });
  });

  it('con el bid del servidor da lo mismo que el servidor', () => {
    expect(valuePosition(btcPosition(), 43_371.4).pnl).toBe(12.68);
  });

  it('las pérdidas quedan negativas', () => {
    // 4 × 340,00 = 1.360,00; 1.360,00 − 1.387,72 = −27,72
    expect(valuePosition(aaplPosition(), 340).pnl).toBe(-27.72);
  });
});

describe('liveAccount', () => {
  const positions = [btcPosition(), aaplPosition()];

  it('patrimonio = saldo + Σ valor de mercado, y el P&L es la suma de las filas', () => {
    const bids = { BTCUSD: 43_375.2, AAPL: 340 } as const;
    const live = liveAccount(98_000, positions, (symbol) =>
      symbol === 'BTCUSD' || symbol === 'AAPL' ? bids[symbol] : undefined,
    );
    expect(live.equity).toBe(98_000 + 1012.38 + 1360);
    expect(live.unrealizedPnl).toBe(-14.95); // 12,77 − 27,72
  });

  it('sin ticks coincide con el servidor (equity − saldo inicial = realizado + no realizado)', () => {
    const live = liveAccount(98_000, positions, () => undefined);
    expect(live.equity).toBe(98_000 + 1012.29 + 1379.52);
    expect(live.unrealizedPnl).toBe(4.48);
  });

  it('sin posiciones el patrimonio es el saldo', () => {
    expect(liveAccount(100_000, [], () => 1)).toEqual({ equity: 100_000, unrealizedPnl: 0 });
  });
});
