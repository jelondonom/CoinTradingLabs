import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useChartStore, type ChartIndicator } from '../../stores/chart-store.js';
import { mount } from '../../testing/fake-dom.js';
import { ChartPanes } from './chart-panes.js';
import { placeIndicators } from './placed-indicator.js';
import { createReadings } from './readings.js';

const saved: ChartIndicator[] = [
  { id: 'ema', params: { period: 20 }, color: 1 },
  { id: 'macd', params: { fast: 12, slow: 26, signal: 9 }, color: 2 },
  { id: 'squeeze', params: { period: 20, bands: 2, channel: 1.5 }, color: 3 },
  { id: 'volume', params: {}, color: 4 },
];

let page: Awaited<ReturnType<typeof mount>>;
let readings: ReturnType<typeof createReadings>;
const onResize = vi.fn<(weights: readonly number[]) => void>();

beforeEach(async () => {
  onResize.mockReset();
  readings = createReadings();
  useChartStore.setState({ indicators: saved, paneWeights: [3, 1, 1, 1] });
  page = await mount(
    <ChartPanes
      indicators={placeIndicators(saved, true)}
      symbol="BTCUSD"
      readings={readings}
      axes={{ paneWidth: 300, timeAxis: 28 }}
      priceLegendRef={null}
      onResize={onResize}
    />,
  );
  vi.stubGlobal('getComputedStyle', () => ({ fontSize: '16px' }));
});

afterEach(async () => {
  await page.unmount();
  vi.unstubAllGlobals();
  useChartStore.setState(useChartStore.getInitialState(), true);
});

const get = (testId: string) => page.byTestId(testId)!;
const attribute = (testId: string, name: string) => get(testId).attributes.get(name);

describe('leyenda', () => {
  const publish = (state: ReturnType<typeof readings.getState>) =>
    act(async () => readings.setState(state, true));

  it('cada indicador dice su panel y sus números', () => {
    const rows = ['ema-1', 'macd-1', 'squeeze-1', 'volume-1'].map((key) =>
      ['data-pane', 'data-params'].map((name) => attribute(`indicator-${key}`, name)),
    );
    expect(rows).toEqual([
      ['0', '20'],
      ['1', '12,26,9'],
      ['2', '20,2,1.5'],
      ['3', ''],
    ]);
  });

  it('sin velas suficientes lo dice, y no deja un valor que leer', async () => {
    await publish({ 'ema-1': { ready: false, point: null } });
    expect(attribute('indicator-ema-1', 'data-state')).toBe('insufficient');
    expect(get('indicator-ema-1').textContent).toBe('EMA 20Faltan velas');
    expect(get('indicator-value-ema-1-value').attributes.has('data-value')).toBe(false);
  });

  it('con velas escribe el valor de cada línea, redondeado para leer y exacto para probar', async () => {
    const point = { macd: 48.2249, signal: 60.28, histogram: -12.0551 };
    await publish({ 'macd-1': { ready: true, point } });
    expect(attribute('indicator-macd-1', 'data-state')).toBe('ready');
    expect(get('indicator-macd-1').textContent).toBe('MACD 12 26 948,22señal60,28histograma−12,06');
    expect(attribute('indicator-value-macd-1-macd', 'data-value')).toBe('48.2249');
    expect(attribute('indicator-value-macd-1-histogram', 'data-value')).toBe('-12.0551');
    expect(get('indicator-value-macd-1-macd').attributes.has('data-squeeze')).toBe(false);
  });

  it('si la vela que señala el cursor no tiene valor, pone una raya', async () => {
    await publish({ 'ema-1': { ready: true, point: { value: 105 } } });
    await publish({ 'ema-1': { ready: true, point: null } });
    expect(get('indicator-value-ema-1-value').textContent).toBe('—');
    expect(get('indicator-value-ema-1-value').attributes.has('data-value')).toBe(false);
  });

  it.each([
    [1, 'on', '73,33 con compresión'],
    [-1, 'off', '73,33 sin compresión'],
    [0, 'none', '73,33 sin compresión'],
  ])('Squeeze dice también si hay compresión (%d)', async (squeeze, state, text) => {
    await publish({ 'squeeze-1': { ready: true, point: { momentum: 73.33, squeeze } } });
    expect(attribute('indicator-value-squeeze-1-momentum', 'data-squeeze')).toBe(state);
    expect(get('indicator-value-squeeze-1-momentum').textContent).toBe(text);
  });

  it('el volumen dice de dónde sale', () => {
    expect(get('indicator-volume-1').textContent).toContain('Negociado en Binance');
  });
});

describe('divisores', () => {
  /** Lanza un evento sobre el divisor `pane`. Los paneles suman 600 px y hay tres divisores de uno. */
  async function fire(pane: number, type: string, given: object) {
    const divider = Object.assign(get(`pane-divider-${pane}`), { setPointerCapture: vi.fn() });
    Object.assign(divider.parentNode!.parentNode!, { clientHeight: 603 });
    const event = Object.assign(new Event(type, { cancelable: true }), given);
    Object.defineProperty(event, 'target', { value: divider });
    await act(async () => divider.ownerDocument.root.dispatchEvent(event));
    return event;
  }
  const press = (pane: number, key: string) => fire(pane, 'keydown', { key });
  const drag = (type: string, clientY: number, button = 0) =>
    fire(1, type, { clientY, button, pointerId: 7 });

  /** Los altos guardados, en píxeles: cada peso vale 100. */
  const heights = () =>
    useChartStore.getState().paneWeights.map((weight) => Math.round(weight * 1e4) / 100);

  it('hay uno por panel, con su nombre y su alto en %', () => {
    const dividers = page.testIds().filter((testId) => testId.startsWith('pane-divider'));
    expect(dividers).toEqual(['pane-divider-1', 'pane-divider-2', 'pane-divider-3']);
    expect(attribute('pane-divider-2', 'aria-label')).toBe('Alto del panel de Squeeze 20 2 1,5');
    expect(attribute('pane-divider-2', 'aria-valuenow')).toBe('17');
    expect(attribute('pane-divider-2', 'tabindex')).toBe('0');
  });

  it('con las flechas se mueve 8 px y queda guardado', async () => {
    const event = await press(1, 'ArrowUp');
    expect(event.defaultPrevented).toBe(true);
    expect(heights()).toEqual([292, 108, 100, 100]);
    expect(onResize).toHaveBeenLastCalledWith(useChartStore.getState().paneWeights);
    await press(2, 'ArrowDown');
    expect(heights()).toEqual([292, 116, 92, 100]);
    expect(attribute('pane-divider-1', 'aria-valuenow')).toBe('19');
  });

  it('Inicio deja el panel en su mínimo y Fin en su máximo', async () => {
    await press(1, 'Home');
    expect(heights()).toEqual([344, 56, 100, 100]);
    await press(1, 'End');
    expect(heights()).toEqual([80, 320, 100, 100]);
  });

  it('las demás teclas siguen haciendo lo suyo', async () => {
    const event = await press(1, 'Tab');
    expect(event.defaultPrevented).toBe(false);
    expect(onResize).not.toHaveBeenCalled();
  });

  it('al arrastrar cambia la gráfica, y se guarda al soltar', async () => {
    await drag('pointermove', 380);
    expect(onResize).not.toHaveBeenCalled();

    await drag('pointerdown', 400);
    await drag('pointermove', 380);
    await drag('pointermove', 340);
    expect(onResize.mock.calls.map(([weights]) => Math.round(weights[1]! * 100))).toEqual([
      120, 160,
    ]);
    expect(attribute('pane-divider-1', 'aria-valuenow')).toBe('27');
    expect(heights()).toEqual([300, 100, 100, 100]);

    await drag('lostpointercapture', 340);
    expect(heights()).toEqual([240, 160, 100, 100]);
    await drag('pointermove', 300);
    expect(heights()).toEqual([240, 160, 100, 100]);

    // Ya no manda el arrastre, sino lo guardado.
    await act(async () => useChartStore.setState({ paneWeights: [1, 1, 1, 1] }));
    expect(attribute('pane-divider-1', 'aria-valuenow')).toBe('25');
  });

  it('el botón derecho no arrastra', async () => {
    await drag('pointerdown', 400, 2);
    await drag('pointermove', 340);
    expect(onResize).not.toHaveBeenCalled();
  });
});
