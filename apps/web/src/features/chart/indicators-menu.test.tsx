import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountWithDialogs } from '../../components/ui/fake-dialog.js';
import { INDICATORS } from '../../lib/indicators/catalog.js';
import { DESKTOP_QUERY } from '../../lib/use-media-query.js';
import { useChartStore } from '../../stores/chart-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { IndicatorsMenu } from './indicators-menu.js';

let page: Awaited<ReturnType<typeof mountWithDialogs>>;

afterEach(async () => {
  await page.unmount();
  vi.unstubAllGlobals();
  useChartStore.setState(useChartStore.getInitialState(), true);
  useUiStore.setState(useUiStore.getInitialState(), true);
});

/** Abre el menú. Sin `desktop`, en un celular. */
async function open({ desktop = true } = {}) {
  page = await mountWithDialogs(
    <IndicatorsMenu data-testid="indicators-open">Indicadores</IndicatorsMenu>,
    desktop ? [DESKTOP_QUERY] : [],
  );
  Object.assign(document, { documentElement: { clientWidth: 1000, clientHeight: 800 } });
  const button = page.byTestId('indicators-open')!;
  Object.assign(button, {
    getBoundingClientRect: () => ({ left: 100, top: 100, right: 200, bottom: 130 }),
  });
  button.focus();
  await page.pressTestId('indicators-open');
}

const PREFIX = 'indicators-option-';
const options = () =>
  page
    .testIds()
    .flatMap((testId) => (testId.startsWith(PREFIX) ? [testId.slice(PREFIX.length)] : []));
const option = (id: string) => page.byTestId(PREFIX + id)!;
const isOff = (id: string) => option(id).attributes.get('aria-disabled') === 'true';
const placed = () => useChartStore.getState().indicators.map(({ id }) => id);

/** Escribe en el buscador. En Node, React sigue lo escrito como en los navegadores más viejos. */
async function search(text: string) {
  const field = option(options()[0]!)
    .ownerDocument.root.all()
    .find(({ tagName }) => tagName === 'INPUT')!;
  const nothing = () => undefined;
  const old = { attachEvent: nothing, detachEvent: nothing, selectionStart: 0 };
  Object.assign(field, { value: text, ...old });
  await page.send('focusin', field);
  await page.send('keyup', field);
}

describe('IndicatorsMenu', () => {
  it('se abre con todos, y dice si está abierto', async () => {
    await open();
    expect(options()).toEqual(Object.keys(INDICATORS));
    expect(page.byTestId('indicators-open')!.attributes.get('aria-expanded')).toBe('true');
  });

  it('al elegir uno lo agrega, se cierra y el foco vuelve al botón', async () => {
    await open();
    await page.pressTestId('indicators-option-rsi');
    expect(useChartStore.getState().indicators).toEqual([
      { id: 'rsi', params: { period: 14 }, color: 1 },
    ]);
    expect(page.testIds()).toEqual(['indicators-open']);
    expect(page.focusedTestId()).toBe('indicators-open');
  });

  it('el que está puesto lo dice, y se puede poner otro igual', async () => {
    useChartStore.getState().addIndicator('ema');
    await open();
    expect(option('ema').attributes.get('aria-pressed')).toBe('true');
    expect(option('ema').textContent).toBe('EMAMedia móvil exponencialEn la gráfica');
    expect(option('sma').attributes.get('aria-pressed')).toBe('false');
    expect(option('sma').textContent).toBe('SMAMedia móvil simple');
    await page.pressTestId('indicators-option-ema');
    expect(placed()).toEqual(['ema', 'ema']);
  });

  it('con seis puestos no se puede agregar otro, y dice por qué', async () => {
    for (let i = 0; i < 6; i++) useChartStore.getState().addIndicator('sma');
    await open();
    expect(options().every(isOff)).toBe(true);
    expect(option('ema').textContent).toContain('Máximo 6');
    await page.pressTestId('indicators-option-ema');
    expect(placed()).toHaveLength(6);
    expect(page.testIds()).toContain('indicators-menu');
  });

  it('en celular no se puede poner uno con panel: no se vería. Dice cómo', async () => {
    await open({ desktop: false });
    expect(options().filter(isOff)).toEqual(['rsi', 'macd', 'adx', 'squeeze', 'volume']);
    expect(option('rsi').textContent).toContain('Amplía la gráfica');
    await page.pressTestId('indicators-option-rsi');
    expect(placed()).toEqual([]);
    await page.pressTestId('indicators-option-bollinger');
    expect(placed()).toEqual(['bollinger']);
  });

  it('en celular, con la gráfica ampliada, sí se puede', async () => {
    useUiStore.getState().toggleChart();
    await open({ desktop: false });
    expect(options().filter(isOff)).toEqual([]);
    await page.pressTestId('indicators-option-rsi');
    expect(placed()).toEqual(['rsi']);
  });

  it.each([
    ['movil', ['sma', 'ema']],
    [' Média ', ['sma', 'ema', 'macd']],
    ['macd', ['macd']],
    ['fuerza', ['rsi', 'adx']],
  ])('buscar "%s" mira el nombre y la descripción, sin tildes ni mayúsculas', async (text, ids) => {
    await open();
    await search(text);
    expect(options()).toEqual(ids);
  });

  it('si ninguno coincide lo dice, y al abrir otra vez salen todos', async () => {
    await open();
    await search(' ichimoku ');
    expect(options()).toEqual([]);
    expect(page.text()).toContain('Ningún indicador se llama “ichimoku”.');
    await page.send('cancel', page.byTestId('indicators-menu')!);
    await page.pressTestId('indicators-open');
    expect(options()).toHaveLength(8);
  });
});
