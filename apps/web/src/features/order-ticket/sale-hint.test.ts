import { describe, expect, it } from 'vitest';
import { aPosition } from '../../testing/a-position.js';
import { saleHint } from './sale-hint.js';

describe('saleHint: lo que se tiene, en la confirmación de una venta', () => {
  it('dice la cantidad y cuánto vale al bid', () => {
    const hint = saleHint(aPosition(), 400, 47_000);
    expect(hint?.warning).toBe(false);
    expect(hint?.text).toContain('0,02120 BTCUSD');
    // 0,0212 × 47.000 = 996,40
    expect(hint?.text).toContain('996,40');
  });

  it('vender 1.000 USD después de comprar 1.000 USD no avisa: la cantidad alcanza', () => {
    // La posición vale 999,65 USD, menos que el monto; pero 1.000 / 47.153,67 da 0,02120, que es justo
    // lo que se tiene, y el servidor la ejecuta.
    expect(saleHint(aPosition(), 1000, 47_153.67)?.warning).toBe(false);
  });

  it('avisa si la cantidad pasa de la posición: el servidor la rechazaría', () => {
    // Bajó el precio: 1.000 / 46.900 da 0,02132.
    const hint = saleHint(aPosition(), 1000, 46_900);
    expect(hint?.warning).toBe(true);
    expect(hint?.text).toContain('Para vender todo usa «Cerrar»');
  });

  it('sin posición o sin precio no hay nada que decir', () => {
    expect(saleHint(undefined, 1000, 47_000)).toBeNull();
    expect(saleHint(aPosition(), 1000, undefined)).toBeNull();
  });
});
