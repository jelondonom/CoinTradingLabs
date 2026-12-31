import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountWithDialogs } from '../../components/ui/fake-dialog.js';
import { DESKTOP_QUERY } from '../../lib/use-media-query.js';
import { useChartStore, type ChartIndicator } from '../../stores/chart-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { indicatorsButtonId } from './chart-toolbar.js';
import { ObjectsPanel, ObjectsSheet } from './objects-tree.js';

const saved: ChartIndicator[] = [
  { id: 'macd', params: { fast: 12, slow: 26, signal: 9 }, color: 1 },
  { id: 'ema', params: { period: 20 }, color: 2 },
  { id: 'volume', params: {}, color: 3 },
  { id: 'ema', params: { period: 50 }, color: 4, hidden: true },
];

let page: Awaited<ReturnType<typeof mountWithDialogs>>;

const get = (testId: string) => page.byTestId(testId)!;
const attribute = (testId: string, name: string) => get(testId).attributes.get(name);
const current = () => useChartStore.getState().indicators;

/** Lo que dice el árbol: cada grupo con sus filas. */
const tree = () =>
  get('objects-tree')
    .all()
    .filter(({ tagName, attributes }) => tagName === 'UL' && attributes.has('aria-labelledby'))
    .map((list) => {
      const title = list.ownerDocument.getElementById(list.attributes.get('aria-labelledby')!)!;
      const rows = list.childNodes.map((row) => row.childNodes[1]!.textContent);
      return [title.textContent, ...rows];
    });

beforeEach(() => useChartStore.setState({ indicators: saved, paneWeights: [3, 1, 1] }));

afterEach(async () => {
  await page.unmount();
  vi.unstubAllGlobals();
  useChartStore.setState(useChartStore.getInitialState(), true);
  useUiStore.setState(useUiStore.getInitialState(), true);
});

describe('árbol de objetos en la columna derecha', () => {
  const open = async () => {
    page = await mountWithDialogs(<ObjectsPanel />, [DESKTOP_QUERY]);
  };

  it('dice qué hay en cada panel de la gráfica, y sigue al símbolo', async () => {
    await open();
    expect(tree()).toEqual([
      ['Gráfica principal', 'BTCUSD', 'EMA 20', 'EMA 50'],
      ['Panel 1', 'MACD 12 26 9'],
      ['Panel 2', 'Volumen'],
    ]);
    const panes = ['macd-1', 'ema-1', 'volume-1', 'ema-2'].map((key) =>
      attribute(`object-${key}`, 'data-pane'),
    );
    expect(panes).toEqual(['1', '0', '2', '0']);
    // Aquí se cambia de pestaña: la X es de la hoja de celular.
    expect(page.byLabel('Cerrar')).toBeUndefined();
    await act(async () => useUiStore.setState({ symbol: 'NVDA' }));
    expect(tree()[0]![1]).toBe('NVDA');
  });

  it('el ojo y el engranaje hacen lo mismo que en la leyenda', async () => {
    await open();
    expect(attribute('object-toggle-ema-2', 'aria-pressed')).toBe('false');
    await page.pressTestId('object-toggle-ema-2');
    expect(attribute('object-toggle-ema-2', 'aria-pressed')).toBe('true');
    expect(current()[3]).toMatchObject({ params: { period: 50 }, hidden: false });

    expect(page.testIds()).not.toContain('object-settings-volume-1');
    await page.pressTestId('object-settings-macd-1');
    expect(attribute('object-settings-macd-1', 'aria-expanded')).toBe('true');
    expect(page.testIds()).toContain('indicator-param-fast');
  });

  it('la X lo quita, los paneles de abajo suben, y el foco pasa a "Agregar indicador"', async () => {
    await open();
    await page.pressTestId('object-remove-macd-1');
    expect(current()).toEqual(saved.slice(1));
    expect(tree().slice(1)).toEqual([['Panel 1', 'Volumen']]);
    expect(page.focusedTestId()).toBe('objects-add');
  });

  it('"Agregar indicador" abre el menú, y el nuevo sale en el árbol', async () => {
    await open();
    Object.assign(document, { documentElement: { clientWidth: 1000, clientHeight: 800 } });
    Object.assign(get('objects-add'), {
      getBoundingClientRect: () => ({ left: 700, top: 100, right: 800, bottom: 130 }),
    });
    await page.pressTestId('objects-add');
    expect(attribute('objects-add', 'aria-expanded')).toBe('true');
    await page.pressTestId('indicators-option-rsi');
    expect(tree().at(-1)).toEqual(['Panel 3', 'RSI 14']);
  });

  it('sin indicadores dice qué va ahí', async () => {
    useChartStore.setState({ indicators: [] });
    await open();
    expect(tree()).toEqual([['Gráfica principal', 'BTCUSD']]);
    expect(page.text()).toContain('Aquí salen los indicadores que agregues.');
    await act(async () => useChartStore.getState().addIndicator('sma'));
    expect(page.text()).not.toContain('Aquí salen');
  });

  it('en celular no está: allá va en el lugar de la gráfica', async () => {
    page = await mountWithDialogs(<ObjectsPanel />);
    expect(page.testIds()).toEqual([]);
  });
});

describe('árbol de objetos en celular', () => {
  beforeEach(async () => {
    useChartStore.setState({ objectsOpen: true });
    page = await mountWithDialogs(
      <>
        <button type="button" id={indicatorsButtonId(false)} />
        <ObjectsSheet />
      </>,
    );
  });

  it('salen también los que tienen panel, y dice cómo verlos si la gráfica no está ampliada', async () => {
    const titles = () => tree().map(([title]) => title);
    expect(titles()).toEqual([
      'Gráfica principal',
      'Panel 1 · Amplía la gráfica',
      'Panel 2 · Amplía la gráfica',
    ]);
    await act(async () => useUiStore.getState().toggleChart());
    expect(titles()).toEqual(['Gráfica principal', 'Panel 1', 'Panel 2']);
  });

  it('ahí se cambia el tipo de gráfica', async () => {
    const select = get('object-chart-type');
    Object.assign(select, { value: 'line' });
    await page.send('change', select);
    expect(useChartStore.getState().chartType).toBe('line');
  });

  it('se cierra con la X, y el foco vuelve al botón que lo abrió', async () => {
    await page.press('Cerrar');
    expect(useChartStore.getState().objectsOpen).toBe(false);
    expect(page.focusedId()).toBe(indicatorsButtonId(false));
  });
});
