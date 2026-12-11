import { MIN_ORDER_USD } from '@coin/shared';
import { describe, expect, it } from 'vitest';
import { centsDown, centsUp, estimateOrder, parseAmount, sanitizeAmount } from './order-math.js';

describe('montos', () => {
  it('acepta coma o punto y deja como mucho 2 decimales', () => {
    expect(sanitizeAmount('1.000,509')).toBe('1.00');
    expect(sanitizeAmount('12,5')).toBe('12.5');
    expect(sanitizeAmount('abc150')).toBe('150');
    expect(sanitizeAmount('10.')).toBe('10.');
  });

  it('parseAmount da el monto en centavos o null', () => {
    expect(parseAmount('99.99')).toBe(99.99);
    expect(parseAmount('0')).toBeNull();
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('.')).toBeNull();
  });

  it('redondea al centavo en la dirección del motor, sin errores binarios', () => {
    expect(centsUp(999.581)).toBe(999.59);
    expect(centsUp(0.1 * 3)).toBe(0.3);
    expect(centsDown(999.589)).toBe(999.58);
    expect(centsDown(0.1 * 3)).toBe(0.3);
  });
});

describe('estimateOrder', () => {
  it('cantidad hacia abajo y costo con el centavo hacia arriba, por el ask', () => {
    // 1000 / 42827,30 = 0,023349… → 0,02334; 0,02334 × 42827,30 = 999,589… → 999,59
    expect(estimateOrder(1000, 42_827.3, 5)).toEqual({
      quantity: 0.02334,
      cost: 999.59,
      belowMinimum: false,
    });
  });

  it('bloquea si el costo estimado no llega al mínimo, aunque el monto sí', () => {
    const atMinimum = estimateOrder(MIN_ORDER_USD, 42_827.3, 5);
    expect(atMinimum.cost).toBeLessThan(MIN_ORDER_USD);
    expect(atMinimum.belowMinimum).toBe(true);
    expect(estimateOrder(11, 42_827.3, 5).belowMinimum).toBe(false);
  });

  it('sin monto, sin precio o sin una unidad completa también bloquea', () => {
    expect(estimateOrder(null, 100, 2).belowMinimum).toBe(true);
    expect(estimateOrder(1000, undefined, 2)).toEqual({
      quantity: null,
      cost: null,
      belowMinimum: true,
    });
    expect(estimateOrder(500, 600, 0).belowMinimum).toBe(true);
  });
});
