import { describe, expect, it } from 'vitest';
import type { ChartIndicator } from '../../stores/chart-store.js';
import { barOpacity, lineToken, valueFormat } from './indicator-style.js';

const make = (id: ChartIndicator['id']): ChartIndicator => ({ id, params: {}, color: 3 });

describe('color de cada línea', () => {
  it('es el de su indicador, salvo la señal del MACD, +DI y −DI', () => {
    expect(lineToken(make('ema'), 'value')).toBe('chart-3');
    expect(lineToken(make('macd'), 'macd')).toBe('chart-3');
    expect(lineToken(make('macd'), 'signal')).toBe('chart-6');
    expect(lineToken(make('adx'), 'adx')).toBe('chart-3');
    expect(lineToken(make('adx'), 'plusDi')).toBe('up');
    expect(lineToken(make('adx'), 'minusDi')).toBe('down');
  });

  it('solo el histograma, el momento y el volumen son barras', () => {
    expect(barOpacity('macd', 'histogram')).toBe('bf');
    expect(barOpacity('squeeze', 'momentum')).toBe('bf');
    expect(barOpacity('volume', 'value')).toBe('80');
    expect(barOpacity('rsi', 'value')).toBeUndefined();
    expect(barOpacity('macd', 'macd')).toBeUndefined();
  });
});

describe('cómo se escribe un valor', () => {
  const write = (id: ChartIndicator['id'], value: number, precision = 5) =>
    valueFormat(id, precision).formatter(value);

  it('RSI y ADX, con dos decimales; los que se miden en precio, con los del símbolo', () => {
    expect(write('rsi', 46.8649)).toBe('46,86');
    expect(write('adx', 7)).toBe('7,00');
    expect(write('ema', 1.17038)).toBe('1,17038');
    expect(write('macd', 47_056.744, 2)).toBe('47.056,74');
    expect(valueFormat('rsi', 5).minMove).toBe(0.01);
    expect(valueFormat('ema', 5).minMove).toBe(0.00001);
  });

  it('con menos de cero lleva el signo −, salvo si redondeado es cero', () => {
    expect(write('macd', -12.051, 2)).toBe('−12,05');
    expect(write('squeeze', -0.004, 2)).toBe('0,00');
    expect(write('squeeze', -0.006, 2)).toBe('−0,01');
  });

  it.each([
    [0, '0'],
    [0.001234, '0,00123'],
    [12.34, '12,3'],
    [999.4, '999'],
    [999.6, '1 mil'],
    [1234, '1,23 mil'],
    [45_600_000, '45,6 M'],
    [999_999, '1 M'],
    [1_230_000_000, '1,23 mil M'],
  ])('el volumen va en tres cifras: %d es %s', (value, text) => {
    expect(write('volume', value)).toBe(text);
  });
});
