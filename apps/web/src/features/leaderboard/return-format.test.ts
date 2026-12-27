import { describe, expect, it } from 'vitest';
import { formatReturn, meDecimals, returnDecimals, truncatedReturn } from './return-format.js';

const rows = (...values: number[]) => values.map((returnPct) => ({ returnPct }));

/** Lo que se ve: flecha, espacio y valor. */
const shown = (returnPct: number, decimals?: 2 | 4) => {
  const { arrow, value } = formatReturn(returnPct, decimals);
  return arrow ? `${arrow} ${value}` : value;
};

describe('truncatedReturn', () => {
  it('trunca hacia abajo, nunca redondea (D-25)', () => {
    expect(truncatedReturn(5.1299, 2)).toBe(512);
    expect(truncatedReturn(-5.1201, 2)).toBe(-513);
    expect(truncatedReturn(-0.0001, 2)).toBe(-1);
  });

  it('no pierde un centésimo por la coma flotante', () => {
    // 1,13 × 100 da 112,99999… en coma flotante.
    expect(truncatedReturn(1.13, 2)).toBe(113);
    expect(truncatedReturn(-1.13, 2)).toBe(-113);
    expect(truncatedReturn(4.82, 2)).toBe(482);
  });

  it('con 4 decimales deja el valor del servidor tal cual', () => {
    expect(truncatedReturn(5.1234, 4)).toBe(51_234);
    expect(truncatedReturn(-5.1235, 4)).toBe(-51_235);
  });
});

describe('formatReturn', () => {
  it('flecha y signo, con 2 decimales truncados', () => {
    expect(formatReturn(4.8299)).toEqual({ arrow: '▲', value: '+4,82\u00a0%', tone: 'text-up' });
    expect(formatReturn(-0.8301)).toEqual({ arrow: '▼', value: '−0,84\u00a0%', tone: 'text-down' });
    expect(shown(-100)).toBe('▼ −100,00\u00a0%');
  });

  it('cero sin flecha ni signo; un retorno apenas negativo no se muestra como cero', () => {
    expect(formatReturn(0)).toEqual({ arrow: '', value: '0,00\u00a0%', tone: 'text-muted' });
    expect(shown(0.0099)).toBe('0,00\u00a0%');
    expect(shown(-0.0001)).toBe('▼ −0,01\u00a0%');
  });

  it('con 4 decimales muestra los del servidor', () => {
    expect(shown(1.2345, 4)).toBe('▲ +1,2345\u00a0%');
    expect(shown(-1.2, 4)).toBe('▼ −1,2000\u00a0%');
  });

  it('separa los miles', () => {
    expect(shown(1234.5)).toBe('▲ +1.234,50\u00a0%');
  });
});

describe('returnDecimals', () => {
  it('2 decimales si ninguna vecina coincide', () => {
    expect(returnDecimals(rows(4.82, 3.51, 2))).toEqual([2, 2, 2]);
  });

  it('4 decimales en las vecinas que coinciden a 2 decimales', () => {
    expect(returnDecimals(rows(4.82, 1.2399, 1.2345, 0.95))).toEqual([2, 4, 4, 2]);
  });

  it('un grupo de tres que coincide lleva 4 decimales en las tres', () => {
    expect(returnDecimals(rows(1.239, 1.2351, 1.23, 1.22))).toEqual([4, 4, 4, 2]);
  });

  it('compara ya truncado: 1,2399 y 1,2400 no coinciden', () => {
    expect(returnDecimals(rows(1.24, 1.2399))).toEqual([2, 2]);
  });

  it('también con negativos y con empates exactos', () => {
    expect(returnDecimals(rows(-0.8301, -0.8399))).toEqual([4, 4]);
    expect(returnDecimals(rows(0, 0))).toEqual([4, 4]);
  });

  it('una lista vacía o de una fila', () => {
    expect(returnDecimals([])).toEqual([]);
    expect(returnDecimals(rows(1))).toEqual([2]);
  });
});

describe('meDecimals', () => {
  const top = [{ rank: 1 }, { rank: 2 }, { rank: 3 }];

  it('copia los decimales de su fila del top', () => {
    expect(meDecimals(top, [2, 4, 4], 2)).toBe(4);
    expect(meDecimals(top, [2, 4, 4], 1)).toBe(2);
  });

  it('fuera del top, 2', () => {
    expect(meDecimals(top, [4, 4, 2], 137)).toBe(2);
  });
});
