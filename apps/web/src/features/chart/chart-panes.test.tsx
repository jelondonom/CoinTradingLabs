import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountWithDialogs } from '../../components/ui/fake-dialog.js';
import { DESKTOP_QUERY } from '../../lib/use-media-query.js';
import { useChartStore, type ChartIndicator } from '../../stores/chart-store.js';
import { ChartPanes } from './chart-panes.js';
import { indicatorsButtonId } from './chart-toolbar.js';
import { stubSize } from './fake-size.js';
import { findSoloPane, placeIndicators } from './placed-indicator.js';
import { createReadings } from './readings.js';

const saved: ChartIndicator[] = [
  { id: 'ema', params: { period: 20 }, color: 1 },
  { id: 'macd', params: { fast: 12, slow: 26, signal: 9 }, color: 2 },
  { id: 'squeeze', params: { period: 20, bands: 2, channel: 1.5 }, color: 3 },
  { id: 'volume', params: {}, color: 4 },
];

let page: Awaited<ReturnType<typeof mountWithDialogs>>;
let resize: ReturnType<typeof stubSize>;
let readings: ReturnType<typeof createReadings>;
const onResize = vi.fn<(weights: readonly number[]) => void>();

/** Lo mismo que hace la gráfica con lo guardado, y los dos botones de la barra: uno por ancho. */
function Screen({ width }: { width: number }) {
  const indicators = placeIndicators(
    useChartStore((state) => state.indicators),
    true,
  );
  return (
    <>
      <button type="button" id={indicatorsButtonId(true)} />
      <button type="button" id={indicatorsButtonId(false)} />
      <ChartPanes
        indicators={indicators}
        solo={findSoloPane(
          indicators,
          useChartStore((state) => state.soloPane),
        )}
        symbol="BTCUSD"
        readings={readings}
        axes={{ paneWidth: width, timeAxis: 28 }}
        priceLegendRef={null}
        onResize={onResize}
      />
    </>
  );
}

/** Los cuatro paneles suman 600 px, y hay tres divisores de uno. */
async function open({ height = 603, width = 800, media = [DESKTOP_QUERY] } = {}) {
  vi.stubGlobal('getComputedStyle', () => ({ fontSize: '16px' }));
  resize = stubSize({ clientHeight: height });
  page = await mountWithDialogs(<Screen width={width} />, media);
}

beforeEach(() => {
  onResize.mockReset();
  readings = createReadings();
  useChartStore.setState({ indicators: saved, paneWeights: [3, 1, 1, 1] });
});

afterEach(async () => {
  await page.unmount();
  vi.unstubAllGlobals();
  useChartStore.setState(useChartStore.getInitialState(), true);
});

const get = (testId: string) => page.byTestId(testId)!;
const attribute = (testId: string, name: string) => get(testId).attributes.get(name);

describe('leyenda', () => {
  beforeEach(() => open());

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

describe('botones de un indicador', () => {
  beforeEach(() => open());

  const current = () => useChartStore.getState().indicators;

  it('el ojo lo oculta y lo vuelve a mostrar: sigue en la leyenda', async () => {
    expect(attribute('indicator-toggle-ema-1', 'aria-pressed')).toBe('true');
    expect(attribute('indicator-toggle-ema-1', 'aria-label')).toBe('Ver EMA 20');
    await page.pressTestId('indicator-toggle-ema-1');
    expect(attribute('indicator-toggle-ema-1', 'aria-pressed')).toBe('false');
    expect(current()).toEqual([{ ...saved[0], hidden: true }, ...saved.slice(1)]);
    await page.pressTestId('indicator-toggle-ema-1');
    expect(attribute('indicator-toggle-ema-1', 'aria-pressed')).toBe('true');
  });

  it('el engranaje abre sus números. Volumen no tiene, y no lo lleva', async () => {
    expect(attribute('indicator-settings-squeeze-1', 'aria-expanded')).toBe('false');
    await page.pressTestId('indicator-settings-squeeze-1');
    expect(attribute('indicator-settings-squeeze-1', 'aria-expanded')).toBe('true');
    expect(page.testIds()).toContain('indicator-param-channel');
    expect(page.testIds()).not.toContain('indicator-settings-volume-1');
  });

  it('la X lo quita, y el foco pasa al botón "Indicadores"', async () => {
    await page.pressTestId('indicator-remove-macd-1');
    expect(current()).toEqual([saved[0], saved[2], saved[3]]);
    expect(page.testIds()).not.toContain('indicator-macd-1');
    expect(attribute('indicator-squeeze-1', 'data-pane')).toBe('1');
    expect(page.focusedId()).toBe(indicatorsButtonId(true));
  });

  it('un doble clic en la X quita uno solo, aunque el siguiente suba a ese lugar', async () => {
    await page.pressTestId('indicator-remove-macd-1');
    const second = new Event('click', { cancelable: true });
    document.dispatchEvent(Object.defineProperty(second, 'detail', { value: 2 }));
    expect(second.defaultPrevented).toBe(true);
  });
});

describe('lista del precio', () => {
  /** Si la fila y su valor están a la vista. */
  const shows = () => ({
    row: !get('indicator-ema-1').parentNode!.attributes.has('hidden'),
    value: !get('indicator-value-ema-1-value').parentNode!.attributes.has('hidden'),
  });

  beforeEach(() => readings.setState({ 'ema-1': { ready: true, point: { value: 105 } } }));

  it('se pliega y se despliega con su botón, que cuenta los que van sobre el precio', async () => {
    await open();
    expect(get('indicators-legend').textContent).toBe('Indicadores 1');
    expect([attribute('indicators-legend', 'aria-expanded'), shows().row]).toEqual(['true', true]);
    await page.pressTestId('indicators-legend');
    expect([attribute('indicators-legend', 'aria-expanded'), shows().row]).toEqual([
      'false',
      false,
    ]);
  });

  it('en celular empieza plegada', async () => {
    await open({ media: [] });
    expect([attribute('indicators-legend', 'aria-expanded'), shows().row]).toEqual([
      'false',
      false,
    ]);
    await page.pressTestId('indicators-legend');
    expect(shows()).toEqual({ row: true, value: true });
    // "Indicadores" es de escritorio: al quitar uno, el foco va al botón de los objetos.
    await page.pressTestId('indicator-remove-ema-1');
    expect(page.focusedId()).toBe(indicatorsButtonId(false));
  });

  it('en celular no sale si la gráfica es muy baja para abrirla, y vuelve como estaba', async () => {
    useChartStore.setState({ indicators: saved.slice(0, 1), paneWeights: [3] });
    await open({ height: 106, media: [] });
    await page.pressTestId('indicators-legend');
    await resize({ clientHeight: 105 });
    expect(page.testIds()).toEqual([]);
    await resize({ clientHeight: 106 });
    expect(attribute('indicators-legend', 'aria-expanded')).toBe('true');
  });

  it('en escritorio sale también en una gráfica muy baja', async () => {
    await open({ height: 105 });
    expect(page.testIds()).toContain('indicators-legend');
  });

  it('sin indicadores sobre el precio no sale', async () => {
    useChartStore.setState({ indicators: saved.slice(1) });
    await open();
    expect(page.testIds()).not.toContain('indicators-legend');
    expect(page.testIds()).toContain('indicator-macd-1');
  });

  it.each([
    ['baja y angosta va en renglones, sin valores', { height: 403, width: 700 }, false],
    ['baja y ancha caben los valores', { height: 403, width: 800 }, true],
    ['alta y angosta va en columna, con valores', { height: 503, width: 700 }, true],
    ['en celular, siempre con valores', { height: 403, width: 300, media: [] }, true],
  ])('en una gráfica %s', async (_name, size, value) => {
    await open(size);
    expect(shows().value).toBe(value);
    // El dato sigue en la página para quien lo lea de ahí.
    expect(attribute('indicator-value-ema-1-value', 'data-value')).toBe('105');
  });
});

describe('leyenda de un panel en celular', () => {
  const shown = (testId: string) => page.testIds().includes(testId) && page.visible(testId);

  beforeEach(() =>
    readings.setState({
      'macd-1': { ready: true, point: { macd: 48.2, signal: 60.3, histogram: -12.1 } },
      'volume-1': { ready: true, point: { value: 64.7 } },
    }),
  );

  it('sus botones salen al tocar el nombre, en lugar de los valores', async () => {
    await open({ media: [] });
    const name = 'indicator-options-macd-1';
    const state = () => [
      attribute(name, 'aria-expanded'),
      shown('indicator-value-macd-1-macd'),
      ...['toggle', 'settings', 'remove'].map((action) => shown(`indicator-${action}-macd-1`)),
    ];
    expect(attribute(name, 'aria-label')).toBe('Opciones de MACD 12 26 9');
    expect(state()).toEqual(['false', true, false, false, false]);
    await page.pressTestId(name);
    expect(state()).toEqual(['true', false, true, true, true]);
    expect(shown('indicator-remove-squeeze-1')).toBe(false);
    await page.pressTestId(name);
    expect(state()).toEqual(['false', true, false, false, false]);
  });

  it('la X lo quita: el foco va a los objetos, y el que sube a su lugar sigue cerrado', async () => {
    await open({ media: [] });
    await page.pressTestId('indicator-options-macd-1');
    await page.pressTestId('indicator-remove-macd-1');
    expect(useChartStore.getState().indicators).toEqual([saved[0], saved[2], saved[3]]);
    expect(page.focusedId()).toBe(indicatorsButtonId(false));
    expect(attribute('indicator-options-squeeze-1', 'aria-expanded')).toBe('false');
  });

  it('sobre el precio, y en escritorio, los botones están siempre', async () => {
    const names = () => page.testIds().filter((testId) => testId.startsWith('indicator-options'));
    await open({ media: [] });
    expect(names()).toEqual(['macd', 'squeeze', 'volume'].map((id) => `indicator-options-${id}-1`));
    expect(page.testIds()).toContain('indicator-remove-ema-1');
    await page.unmount();
    await open();
    expect(names()).toEqual([]);
    expect(page.testIds()).toContain('indicator-remove-macd-1');
  });

  it('en un panel de menos de 80 px va sin valores: taparían las líneas', async () => {
    await open({ height: 483, media: [] });
    expect(shown('indicator-value-macd-1-macd')).toBe(true);
    await resize({ clientHeight: 477 });
    expect(shown('indicator-value-macd-1-macd')).toBe(false);
    expect(attribute('indicator-value-macd-1-macd', 'data-value')).toBe('48.2');
  });

  it('si no cabe de dónde sale el volumen, va debajo de su nombre, en lugar del valor', async () => {
    /** Si está en columna, si se ve su valor y si dice de dónde sale. */
    const state = () => [
      attribute('indicator-volume-1', 'class')!.includes('flex-col'),
      shown('indicator-value-volume-1-value'),
      get('indicator-volume-1').textContent.includes('Negociado en Binance'),
    ];
    await open({ width: 260, media: [] });
    expect(state()).toEqual([false, true, true]);
    await page.unmount();
    await open({ width: 259, media: [] });
    expect(state()).toEqual([true, false, true]);
    expect(shown('indicator-value-macd-1-macd')).toBe(true);
    await page.pressTestId('indicator-options-volume-1');
    expect(state()).toEqual([false, false, false]);
    await page.unmount();
    // Con paneles de 81 px va al lado del logo, y pierde 45 de ancho.
    await open({ height: 489, width: 304, media: [] });
    expect(state()).toEqual([true, false, true]);
  });

  it('en un panel más bajo que ella, sube para quedar centrada', async () => {
    const lift = (key: string) => get(key).parentNode!.parentNode!.style.marginTop;
    await open({ height: 285, media: [] });
    // Paneles de 47 px: su mitad está en 23,5, y la de la leyenda, en 30.
    expect(lift('indicator-macd-1')).toBe('-6.5px');
    await resize({ clientHeight: 603 });
    expect(lift('indicator-macd-1')).toBe('0');
  });
});

describe('ampliar un panel', () => {
  const panes = () => page.testIds().filter((testId) => testId.startsWith('pane-'));
  const all = [
    'pane-maximize-0',
    ...[1, 2, 3].flatMap((pane) => [`pane-divider-${pane}`, `pane-maximize-${pane}`]),
  ];

  it.each([
    [0, 'Ver solo el precio', 'indicator-ema-1'],
    [2, 'Ver solo Squeeze 20 2 1,5', 'indicator-squeeze-1'],
  ])('el %d queda solo, y con el mismo botón vuelven los demás', async (pane, name, row) => {
    await open();
    const button = `pane-maximize-${pane}`;
    expect(panes()).toEqual(all);
    expect([attribute(button, 'aria-label'), attribute(button, 'aria-pressed')]).toEqual([
      name,
      'false',
    ]);

    await page.pressTestId(button);
    expect(panes()).toEqual([button]);
    expect([attribute(button, 'aria-label'), attribute(button, 'aria-pressed')]).toEqual([
      name,
      'true',
    ]);
    const rows = page.testIds().filter((testId) => /^indicator-[a-z]+-\d$/.test(testId));
    expect(rows).toEqual([row]);

    await page.pressTestId(button);
    expect(panes()).toEqual(all);
  });

  it('si solo hay uno, no hay nada que ampliar', async () => {
    useChartStore.setState({ indicators: saved.slice(0, 1), paneWeights: [3] });
    await open();
    expect(panes()).toEqual([]);
  });
});

describe('logo de TradingView', () => {
  /** Lo que se corre a la derecha la leyenda de cada panel. */
  const shifts = (...keys: string[]) =>
    keys.map((key) => get(`indicator-${key}`).parentNode!.style.marginLeft || null);
  /** Lo mismo, de cada divisor. */
  const dividers = () => [1, 2, 3].map((pane) => get(`pane-divider-${pane}`).style.left || null);

  it('en el último panel, si es muy bajo, la leyenda va a su lado', async () => {
    // Paneles de 60 px: no caben los 32 de la leyenda y los 30 del logo.
    await open({ height: 363 });
    expect(shifts('macd-1', 'squeeze-1', 'volume-1')).toEqual([null, null, '45px']);
    await resize({ clientHeight: 375 });
    expect(shifts('macd-1', 'squeeze-1', 'volume-1')).toEqual([null, null, null]);
  });

  it('en celular cuentan los 44 px que se tocan', async () => {
    // Paneles de 81 px: no caben los 52 de la leyenda y los 30 del logo.
    await open({ height: 489, media: [] });
    expect(shifts('macd-1', 'squeeze-1', 'volume-1')).toEqual([null, null, '45px']);
    await resize({ clientHeight: 495 });
    expect(shifts('macd-1', 'squeeze-1', 'volume-1')).toEqual([null, null, null]);
  });

  it('su divisor también, contando la zona que agarra el dedo', async () => {
    // Paneles de 51 px: no caben los 22 del divisor y los 30 del logo.
    await open({ height: 309 });
    expect(dividers()).toEqual([null, null, '45px']);
    await resize({ clientHeight: 315 });
    expect(dividers()).toEqual([null, null, null]);
  });

  it('si el último panel mide menos que el logo, la leyenda de encima también', async () => {
    await open({ height: 171 });
    expect(shifts('macd-1', 'squeeze-1', 'volume-1')).toEqual([null, '45px', '45px']);
    await resize({ clientHeight: 177 });
    expect(shifts('macd-1', 'squeeze-1', 'volume-1')).toEqual([null, null, '45px']);
  });

  it('un panel ampliado es el último, y toma todo el alto', async () => {
    useChartStore.setState({ soloPane: 2 });
    await open({ height: 61 });
    expect(shifts('macd-1')).toEqual(['45px']);
    await resize({ clientHeight: 62 });
    expect(shifts('macd-1')).toEqual([null]);
  });
});

describe('divisores', () => {
  beforeEach(() => open());

  /** Lanza un evento sobre el divisor `pane`. */
  async function fire(pane: number, type: string, given: object) {
    const divider = Object.assign(get(`pane-divider-${pane}`), { setPointerCapture: vi.fn() });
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

  it('con el dedo, el navegador no toma el gesto: se perdería el toque siguiente', () => {
    const event = new Event('touchmove', { cancelable: true });
    get('pane-divider-1').dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('el botón derecho no arrastra', async () => {
    await drag('pointerdown', 400, 2);
    await drag('pointermove', 340);
    expect(onResize).not.toHaveBeenCalled();
  });
});
