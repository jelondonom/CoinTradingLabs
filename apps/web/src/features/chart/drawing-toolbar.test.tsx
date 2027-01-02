import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountWithDialogs } from '../../components/ui/fake-dialog.js';
import { MAX_DRAWINGS } from '../../lib/drawings/saved-drawings.js';
import { DESKTOP_QUERY } from '../../lib/use-media-query.js';
import { useChartStore } from '../../stores/chart-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { DrawingToolbar } from './drawing-toolbar.js';

const line = { tool: 'horizontal', points: [{ time: 1_798_700_400_000, price: 47_000 }] } as const;
const onInsert = vi.fn<(tool: string) => boolean>();

let page: Awaited<ReturnType<typeof mountWithDialogs>>;

const state = () => useChartStore.getState();
const attribute = (testId: string, name: string) => page.byTestId(testId)!.attributes.get(name);
const isOff = (testId: string) => attribute(testId, 'aria-disabled') === 'true';
/** Agrega unos dibujos. El último queda elegido. */
const add = (count: number, symbol: 'BTCUSD' | 'AAPL' = 'BTCUSD') =>
  act(async () => {
    for (let i = 0; i < count; i++) state().addDrawing(symbol, line);
  });
/** Los botones apretados. */
const pressed = () =>
  page.testIds().filter((testId) => attribute(testId, 'aria-pressed') === 'true');

beforeEach(async () => {
  onInsert.mockReset().mockReturnValue(true);
  page = await mountWithDialogs(<DrawingToolbar onInsert={onInsert} />, [DESKTOP_QUERY]);
});

afterEach(async () => {
  await page.unmount();
  vi.unstubAllGlobals();
  useChartStore.setState(useChartStore.getInitialState(), true);
  useUiStore.setState(useUiStore.getInitialState(), true);
});

describe('herramientas', () => {
  it('están el cursor y las cuatro, en el orden del boceto. Al entrar, el cursor', () => {
    expect(page.testIds()).toEqual([
      'drawings-toolbar',
      'drawing-tool-cursor',
      'drawing-tool-trend',
      'drawing-tool-horizontal',
      'drawing-tool-rectangle',
      'drawing-tool-fibonacci',
      'drawing-delete',
      'drawings-clear',
    ]);
    expect(pressed()).toEqual(['drawing-tool-cursor']);
  });

  it('en escritorio va de pie, y en celular, acostada', async () => {
    const orientation = () => attribute('drawings-toolbar', 'aria-orientation');
    expect(orientation()).toBe('vertical');
    await page.unmount();
    page = await mountWithDialogs(<DrawingToolbar onInsert={onInsert} />);
    expect(orientation()).toBe('horizontal');
  });

  it('con el ratón se elige una, y con el cursor se suelta', async () => {
    await page.press('Retroceso de Fibonacci');
    expect(state().drawingTool).toBe('fibonacci');
    expect(pressed()).toEqual(['drawing-tool-fibonacci']);
    expect(onInsert).not.toHaveBeenCalled();
    await page.press('Cursor');
    expect(state().drawingTool).toBeNull();
  });

  it('con el teclado sale el dibujo. Si no se puede, queda la herramienta', async () => {
    const pressEnter = () => page.send('click', page.byLabel('Rectángulo')!, { detail: 0 });
    await pressEnter();
    expect(onInsert.mock.calls).toEqual([['rectangle']]);
    expect(state().drawingTool).toBeNull();
    onInsert.mockReturnValue(false);
    await pressEnter();
    expect(state().drawingTool).toBe('rectangle');
  });

  it('con treinta dibujos se apagan, y dicen por qué', async () => {
    await add(MAX_DRAWINGS - 1);
    expect(isOff('drawing-tool-trend')).toBe(false);
    await add(1);
    const tools = page.testIds().filter((testId) => testId.startsWith('drawing-tool-'));
    expect(tools.filter(isOff)).toEqual(tools.slice(1));
    expect(attribute('drawing-tool-trend', 'aria-label')).toBe(
      'Línea de tendencia: máximo 30 dibujos',
    );
    // Cada símbolo tiene sus treinta.
    await act(async () => useUiStore.setState({ symbol: 'AAPL' }));
    expect(isOff('drawing-tool-trend')).toBe(false);
  });
});

describe('borrar', () => {
  it('la papelera borra el elegido, y sin ninguno está apagada', async () => {
    expect(isOff('drawing-delete')).toBe(true);
    await add(3);
    await act(async () => state().selectDrawing(2));
    expect(isOff('drawing-delete')).toBe(false);
    await page.press('Borrar el dibujo elegido');
    expect(state().drawings.BTCUSD.map(({ id }) => id)).toEqual([1, 3]);
    expect(isOff('drawing-delete')).toBe(true);
  });

  it('la escoba pregunta antes, y borra los de este símbolo', async () => {
    expect(isOff('drawings-clear')).toBe(true);
    await add(2);
    await add(1, 'AAPL');
    await page.press('Borrar todos los dibujos');
    expect(page.text()).toContain('¿Borrar todos los dibujos de BTCUSD?');
    expect(page.text()).toContain('Hay 2 dibujos en esta gráfica. No se pueden recuperar.');
    expect(page.focusedTestId()).toBe('drawings-clear-confirm');
    expect(state().drawings.BTCUSD).toHaveLength(2);

    await page.pressTestId('drawings-clear-confirm');
    expect(state().drawings).toMatchObject({ BTCUSD: [], AAPL: [line] });
    expect(page.text()).not.toContain('¿Borrar');
    expect(isOff('drawings-clear')).toBe(true);
  });

  it('"Cancelar" no borra nada. De uno solo habla en singular', async () => {
    await add(1);
    await page.press('Borrar todos los dibujos');
    expect(page.text()).toContain('Hay 1 dibujo en esta gráfica. No se puede recuperar.');
    await page.press('Cancelar');
    expect(page.text()).not.toContain('¿Borrar');
    expect(state().drawings.BTCUSD).toHaveLength(1);
  });
});
