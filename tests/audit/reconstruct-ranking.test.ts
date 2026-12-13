/**
 * La aritmética de la reconstrucción del ranking, con ejemplos fijos y sin base de datos: si falla
 * aquí, la auditoría compararía contra un oráculo equivocado.
 */
import { describe, expect, it } from 'vitest';
import { floorDiv, marketValueCents, returnMicro, scaled } from './reconstruct-ranking.js';

describe('aritmética de reconstruct-ranking', () => {
  it('scaled lee decimales exactos y se niega a perder dígitos', () => {
    expect(scaled('12.5', 2)).toBe(1250n);
    expect(scaled('-0.01', 2)).toBe(-1n);
    expect(scaled('100000', 2)).toBe(10_000_000n);
    expect(scaled('0.12345678', 8)).toBe(12_345_678n);
    expect(scaled('1.500', 2)).toBe(150n);
    expect(() => scaled('1.234', 2)).toThrow();
  });

  it('floorDiv redondea hacia −∞, también con negativos', () => {
    expect(floorDiv(7n, 2n)).toBe(3n);
    expect(floorDiv(-7n, 2n)).toBe(-4n);
    expect(floorDiv(-6n, 2n)).toBe(-3n);
    expect(floorDiv(0n, 5n)).toBe(0n);
  });

  it('marketValueCents redondea a centavos con la mitad hacia arriba', () => {
    // 0,00016 × 60.010,00 = 9,6016 → 9,60.
    expect(marketValueCents('0.00016', '60010.00')).toBe(960n);
    // 0,5 × 0,01 = 0,005 → 0,01 (la mitad sube).
    expect(marketValueCents('0.5', '0.01')).toBe(1n);
    // 0,49999999 × 0,01 = 0,0049999999 → 0,00.
    expect(marketValueCents('0.49999999', '0.01')).toBe(0n);
    expect(() => marketValueCents('-1', '10.00')).toThrow();
  });

  it('returnMicro trunca hacia −∞ a 6 decimales de fracción (D-25)', () => {
    const initial = 10_000_000n; // 100.000,00
    // +5,123490 %… y −5,123410 % del contrato: 5,12349 % → 5,1234 %; −5,12341 % → −5,1235 %.
    expect(returnMicro(10_512_349n, initial)).toBe(51_234n);
    expect(returnMicro(9_487_659n, initial)).toBe(-51_235n);
    expect(returnMicro(initial, initial)).toBe(0n);
    // Un centavo de pérdida ya baja el retorno: −0,0000001 → −0,000001.
    expect(returnMicro(initial - 1n, initial)).toBe(-1n);
  });
});
