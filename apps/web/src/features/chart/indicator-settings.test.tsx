import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountWithDialogs } from '../../components/ui/fake-dialog.js';
import { INDICATORS } from '../../lib/indicators/catalog.js';
import { useChartStore, type ChartIndicator } from '../../stores/chart-store.js';
import { IndicatorSettings, PARAM_NAMES } from './indicator-settings.js';

const ema: ChartIndicator = { id: 'ema', params: { period: 20 }, color: 1 };
const macd: ChartIndicator = { id: 'macd', params: { fast: 12, slow: 26, signal: 9 }, color: 2 };
const squeeze: ChartIndicator = {
  id: 'squeeze',
  params: { period: 20, bands: 2, channel: 1.5 },
  color: 3,
};

let page: Awaited<ReturnType<typeof mountWithDialogs>>;
const onClose = vi.fn();

async function open(indicator: ChartIndicator) {
  useChartStore.setState({ indicators: [ema, macd, squeeze] });
  page = await mountWithDialogs(<IndicatorSettings indicator={indicator} onClose={onClose} />);
}

const input = (name: string) => page.byTestId(`indicator-param-${name}`)! as { value?: string };
/** El error de un campo, si lo tiene. */
function errorOf(name: string) {
  const field = page.byTestId(`indicator-param-${name}`)!;
  if (field.attributes.get('aria-invalid') !== 'true') return null;
  const note = field.attributes.get('aria-describedby')!;
  return field.ownerDocument.getElementById(note)!.textContent;
}

/** Escribe esos textos y envía, como con Enter o con "Aplicar". */
async function apply(texts: Record<string, string>) {
  for (const [name, value] of Object.entries(texts)) Object.assign(input(name), { value });
  const form = page
    .byTestId('indicator-settings-apply')!
    .ownerDocument.root.all()
    .find(({ tagName }) => tagName === 'FORM')!;
  Object.assign(form, { elements: { namedItem: input } });
  // Sin cancelarlo, el navegador recargaría la página.
  expect(await page.send('submit', form)).toBe(false);
}

const paramsNow = () => useChartStore.getState().indicators.map(({ params }) => params);

it('cada parámetro de cada indicador tiene su nombre', () => {
  const params = Object.values(INDICATORS).flatMap((indicator) => Object.keys(indicator.params));
  expect(Object.keys(PARAM_NAMES).sort()).toEqual([...new Set(params)].sort());
});

describe('IndicatorSettings', () => {
  afterEach(async () => {
    await page.unmount();
    vi.unstubAllGlobals();
    onClose.mockReset();
    useChartStore.setState(useChartStore.getInitialState(), true);
  });

  it('abre con los números de ahora, y dice entre cuáles se puede', async () => {
    await open(squeeze);
    expect(['period', 'bands', 'channel'].map((name) => input(name).value)).toEqual([
      '20',
      '2',
      '1,5',
    ]);
    expect(page.focusedTestId()).toBe('indicator-param-period');
    expect(page.text()).toContain('Ajustes de Squeeze 20 2 1,5');
    expect(page.text()).toContain('Cantidad de velasDe 2 a 200.');
  });

  it('al aplicar cambia solo ese indicador, y se cierra', async () => {
    await open(macd);
    await apply({ fast: '5', slow: ' 35 ', signal: '5' });
    expect(paramsNow()).toEqual([ema.params, { fast: 5, slow: 35, signal: 5 }, squeeze.params]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each(['2,5', '2.5'])('acepta %s: con coma o con punto', async (text) => {
    await open(squeeze);
    await apply({ bands: text });
    expect(paramsNow()[2]).toEqual({ period: 20, bands: 2.5, channel: 1.5 });
  });

  it('con uno malo no cambia nada: lo dice y lleva el foco al primero', async () => {
    await open(macd);
    await apply({ fast: '5', slow: '500', signal: 'nueve' });
    expect(['fast', 'slow', 'signal'].map(errorOf)).toEqual([
      null,
      'Escribe un número entero de 2 a 200.',
      'Escribe un número entero de 2 a 50.',
    ]);
    expect(page.focusedTestId()).toBe('indicator-param-slow');
    expect(paramsNow()[1]).toEqual(macd.params);
    expect(onClose).not.toHaveBeenCalled();

    // Corregidos, se quitan los avisos y se aplica.
    await apply({ slow: '50', signal: '10' });
    expect(['fast', 'slow', 'signal'].map(errorOf)).toEqual([null, null, null]);
    expect(paramsNow()[1]).toEqual({ fast: 5, slow: 50, signal: 10 });
  });

  it.each(['', '20,5', '1e3', '1.000'])('una cantidad de velas no puede ser "%s"', async (text) => {
    await open(ema);
    await apply({ period: text });
    expect(errorOf('period')).toBe('Escribe un número entero de 2 a 200.');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('en los que aceptan decimales no pide un entero', async () => {
    await open(squeeze);
    await apply({ channel: '9' });
    expect(errorOf('channel')).toMatch(/^Escribe un número de 0,5 a \d+\.$/);
  });

  it('"Cancelar" cierra sin cambiar nada', async () => {
    await open(ema);
    Object.assign(input('period'), { value: '50' });
    await page.press('Cancelar');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(paramsNow()[0]).toEqual(ema.params);
  });
});
