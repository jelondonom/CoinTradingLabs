import { describe, expect, it } from 'vitest';
import {
  formatChange,
  formatMillions,
  formatMoney,
  formatPercent,
  formatPnlText,
  formatPrice,
  formatQuantity,
  formatTime,
} from './format.js';

describe('format', () => {
  it('formatea precios con los decimales del instrumento', () => {
    expect(formatPrice(67245.1, 2)).toBe('67.245,10');
    expect(formatPrice(1.0542, 4)).toBe('1,0542');
    expect(formatPrice(1234, 2)).toBe('1.234,00');
  });

  it('muestra una raya cuando no hay precio', () => {
    expect(formatPrice(undefined, 2)).toBe('—');
  });

  it('formatea dinero con la moneda escrita, nunca con "$" solo', () => {
    expect(formatMoney(100000)).toBe('100.000,00 USD');
    expect(formatMoney(-8.2)).toBe('−8,20 USD');
    expect(formatMoney(10)).not.toContain('$');
  });

  it('un negativo que redondea a cero no lleva signo', () => {
    expect(formatMoney(-0.004)).toBe('0,00 USD');
    expect(formatMoney(-0.006)).toBe('−0,01 USD');
  });

  it('formatea montos redondos sin decimales', () => {
    expect(formatMoney(1000, 0)).toBe('1.000 USD');
    expect(formatMoney(100, 0)).toBe('100 USD');
  });

  it('une número y moneda con un espacio que no se parte', () => {
    expect(formatMoney(5000, 0)).not.toMatch(/ USD$/);
    expect(formatMoney(5000, 0).endsWith(' USD')).toBe(true);
  });

  it('formatea cantidades', () => {
    expect(formatQuantity(0.0149, 4)).toBe('0,0149');
    expect(formatQuantity(4, 0)).toBe('4');
  });
});

describe('formatMillions', () => {
  it('redondea a millones; los montos pequeños conservan más detalle', () => {
    expect(formatMillions(14_210_400_000)).toBe('14.210\u00a0M\u00a0USD');
    expect(formatMillions(8_460_000)).toBe('8,5\u00a0M\u00a0USD');
    expect(formatMillions(350_000)).toBe('350.000\u00a0USD');
  });
});

describe('formatPercent y formatPnlText', () => {
  it('llevan signo y flecha, nunca solo color', () => {
    expect(formatPercent(1.2689)).toBe('+1,27\u00a0%');
    expect(formatPercent(-0.59)).toBe('−0,59\u00a0%');
    expect(formatPercent(-0.001)).toBe('0,00\u00a0%');
    expect(formatPnlText(12.68)).toBe('▲ +12,68\u00a0USD');
    expect(formatPnlText(-8.2)).toBe('▼ −8,20\u00a0USD');
    expect(formatPnlText(0)).toBe('0,00\u00a0USD');
  });
});

describe('formatChange', () => {
  it('lleva flecha, signo y color', () => {
    expect(formatChange(0.854)).toEqual({ text: '+0,85\u00a0%', arrow: '▲', tone: 'text-up' });
    expect(formatChange(-1.18)).toEqual({ text: '−1,18\u00a0%', arrow: '▼', tone: 'text-down' });
  });

  it('si redondea a cero no lleva flecha ni signo, y sin dato es una raya', () => {
    for (const zero of [0, 0.004, -0.004]) {
      expect(formatChange(zero)).toEqual({ text: '0,00\u00a0%', arrow: '', tone: 'text-muted' });
    }
    expect(formatChange(undefined)).toEqual({ text: '—', arrow: '', tone: 'text-muted' });
  });
});

describe('formatTime', () => {
  it('de hoy, solo la hora; de otro día, con la fecha', () => {
    const now = new Date(2026, 11, 12, 18, 0).getTime();
    expect(formatTime(new Date(2026, 11, 12, 14, 31).getTime(), now)).toBe('14:31');
    expect(formatTime(new Date(2026, 11, 10, 9, 5).getTime(), now)).toMatch(
      /^10 de dic\.?\u00a009:05$/,
    );
  });
});
