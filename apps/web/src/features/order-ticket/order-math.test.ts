import { MIN_ORDER_USD } from '@coin/shared';
import { describe, expect, it } from 'vitest';
import { centsDown, centsUp, estimateOrder, parseAmount, sanitizeAmount } from './order-math.js';

describe('montos', () => {
  it('conserva lo escrito, sin letras y con 2 decimales como mucho', () => {
    expect(sanitizeAmount('1.000,509')).toBe('1.000,50');
    expect(sanitizeAmount('1234.567')).toBe('1234.56');
    expect(sanitizeAmount('12,5')).toBe('12,5');
    expect(sanitizeAmount('abc150')).toBe('150');
    expect(sanitizeAmount('10.')).toBe('10.');
  });

  it.each([
    ['2500', 2500],
    ['2500,50', 2500.5],
    ['2500.50', 2500.5],
    ['0,500', 0.5],
    ['.5', 0.5],
    ['10.', 10],
    ['50.000', 50_000],
    ['50,000', 50_000],
    ['2.500,50', 2500.5],
    ['2,500.50', 2500.5],
    ['1.000,509', 1000.5],
    ['1.250.000', 1_250_000],
    ['1,250,000.75', 1_250_000.75],
    ['50.0000', 500_000],
    ['1234.567', 1234.56],
    ['$ 50.000,00', 50_000],
    ['50 000', 50_000],
  ])('"%s" son %d USD, escrito o pegado (DEF-016)', (text, usd) => {
    expect(parseAmount(text)).toBe(usd);
    // Tecla por tecla, como queda en el campo.
    const typed = [...text].reduce((field, key) => sanitizeAmount(field + key), '');
    expect(parseAmount(typed)).toBe(usd);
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
