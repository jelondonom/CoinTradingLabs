import { describe, expect, it } from 'vitest';
import { chart } from './es/chart.js';
import { terminal } from './es/terminal.js';
import { ui } from './es/ui.js';
import { t } from './index.js';

const FILES = { terminal, chart, ui };

describe('textos por dueño', () => {
  it('ninguna clave está en dos archivos', () => {
    const keys = Object.values(FILES).flatMap((file) => Object.keys(file));
    const repeated = keys.filter((key, index) => keys.indexOf(key) !== index);
    expect(repeated).toEqual([]);
  });

  it('`t()` lee los textos de cada archivo', () => {
    expect(t('nav.terminal')).toBe(terminal['nav.terminal']);
    expect(t('chart.title')).toBe(chart['chart.title']);
  });

  it('reemplaza las variables', () => {
    expect(t('chart.label', { symbol: 'BTCUSD' })).toBe('Gráfica de precios de BTCUSD');
  });
});
