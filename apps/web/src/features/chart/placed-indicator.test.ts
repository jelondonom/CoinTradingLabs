import { describe, expect, it } from 'vitest';
import type { ChartIndicator } from '../../stores/chart-store.js';
import { findSoloPane, indicatorName, placeIndicators } from './placed-indicator.js';

const make = (id: ChartIndicator['id'], params = {}): ChartIndicator => ({ id, params, color: 1 });

describe('placeIndicators', () => {
  const indicators = [make('rsi'), make('ema'), make('volume'), make('ema'), make('rsi')];
  const places = (withPanes: boolean) =>
    placeIndicators(indicators, withPanes).map(({ key, pane }) => [key, pane]);

  it('numera los del mismo tipo y le da un panel a cada uno que no va sobre el precio', () => {
    expect(places(true)).toEqual([
      ['rsi-1', 1],
      ['ema-1', 0],
      ['volume-1', 2],
      ['ema-2', 0],
      ['rsi-2', 3],
    ]);
  });

  it('en celular quedan solo los que van sobre el precio, con el mismo nombre', () => {
    expect(places(false)).toEqual([
      ['ema-1', 0],
      ['ema-2', 0],
    ]);
  });
});

describe('findSoloPane', () => {
  const indicators: ChartIndicator[] = [
    { ...make('ema'), color: 1 },
    { ...make('rsi'), color: 2 },
    { ...make('macd'), color: 3 },
  ];
  const wide = placeIndicators(indicators, true);

  it('dice qué panel es el del indicador de ese color, o el del precio', () => {
    expect([null, 0, 2, 3].map((pane) => findSoloPane(wide, pane as 0 | null))).toEqual([
      null,
      0,
      1,
      2,
    ]);
  });

  it('si ese panel no está en la pantalla, se ven todos', () => {
    // El 1 va sobre el precio, y el 6 no lo tiene nadie.
    expect([findSoloPane(wide, 1), findSoloPane(wide, 6)]).toEqual([null, null]);
    expect(findSoloPane(placeIndicators(indicators, false), 2)).toBeNull();
  });
});

it('el nombre lleva sus números, en su orden y con coma', () => {
  expect(indicatorName(make('volume'))).toBe('Volumen');
  expect(indicatorName(make('macd', { signal: 9, fast: 12, slow: 26 }))).toBe('MACD 12 26 9');
  expect(indicatorName(make('squeeze', { period: 20, bands: 2, channel: 1.5 }))).toBe(
    'Squeeze 20 2 1,5',
  );
});
