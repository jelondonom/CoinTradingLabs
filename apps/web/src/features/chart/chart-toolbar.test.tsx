import { CANDLE_INTERVALS } from '@coin/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { mountWithDialogs } from '../../components/ui/fake-dialog.js';
import { useChartStore } from '../../stores/chart-store.js';
import { ChartToolbar } from './chart-toolbar.js';

let page: Awaited<ReturnType<typeof mountWithDialogs>>;

afterEach(async () => {
  await page.unmount();
  vi.unstubAllGlobals();
  useChartStore.setState(useChartStore.getInitialState(), true);
});

it('cambia la temporalidad y marca la elegida', async () => {
  page = await mountWithDialogs(<ChartToolbar />);
  const chosen = () =>
    CANDLE_INTERVALS.filter(
      (interval) =>
        page.byTestId(`chart-interval-${interval}`)?.attributes.get('aria-pressed') === 'true',
    );
  expect(chosen()).toEqual(['1m']);
  await page.pressTestId('chart-interval-4h');
  expect(chosen()).toEqual(['4h']);
  expect(useChartStore.getState().interval).toBe('4h');
});

it('cambia el tipo de gráfica con la lista del sistema', async () => {
  page = await mountWithDialogs(<ChartToolbar />);
  const select = page.byTestId('chart-type')!;
  expect(select.options.map((option) => option.textContent)).toEqual(['Velas', 'Línea', 'Área']);
  Object.assign(select, { value: 'area' });
  await page.send('change', select);
  expect(useChartStore.getState().chartType).toBe('area');
});
