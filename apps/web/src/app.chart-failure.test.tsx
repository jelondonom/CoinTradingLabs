import { act, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppView, RouteView } from './app.js';
import type * as Toolbar from './features/chart/chart-toolbar.js';
import { t } from './i18n/index.js';
import { useChartStore } from './stores/chart-store.js';
import { useUiStore } from './stores/ui-store.js';
import { mount } from './testing/fake-dom.js';

// Aparte de `app.test.tsx`: aquí la gráfica se reemplaza por una que falla cuando se le pide.
const working = { fails: false, failsOnClose: false, toolbarFails: false, mounts: 0 };
const chart = vi.hoisted(() => ({}) as typeof working);

/** Una gráfica que, si `chart.fails`, falla como la real: en su efecto, al montarse. */
vi.mock('./features/chart/price-chart.js', () => ({
  PriceChart: function PriceChart() {
    const symbol = useUiStore((state) => state.symbol);
    useEffect(() => {
      chart.mounts += 1;
      if (chart.fails) throw new Error('falla forzada de la gráfica');
      return () => {
        if (chart.failsOnClose) throw new Error('falla forzada al cerrar la gráfica');
      };
    }, [symbol]);
    return <div data-testid="chart" />;
  },
}));

vi.mock('./features/chart/chart-toolbar.js', async (importActual) => {
  const { ChartToolbar } = await importActual<typeof Toolbar>();
  return {
    ChartToolbar: () => {
      if (chart.toolbarFails) throw new Error('falla forzada de los controles');
      return <ChartToolbar />;
    },
  };
});

let page: Awaited<ReturnType<typeof mount>>;

beforeEach(() => {
  Object.assign(chart, working, { fails: true });
  useUiStore.setState(useUiStore.getInitialState(), true);
  useChartStore.setState(useChartStore.getInitialState(), true);
});

afterEach(async () => {
  await page.unmount();
  vi.unstubAllGlobals();
});

describe('AppView: una falla de la gráfica no deja la página en blanco', () => {
  for (const [name, isDesktop] of [
    ['celular', false],
    ['escritorio', true],
  ] as const) {
    it(`en ${name} siguen el ticket y las temporalidades, con un aviso`, async () => {
      page = await mount(<AppView isDesktop={isDesktop} />);
      expect(page.byTestId('chart')).toBeUndefined();
      expect(page.text()).toContain(t('errors.chartFailed'));
      expect(page.byTestId('ticket-buy')).toBeDefined();
      expect(page.byTestId('header-price')).toBeDefined();
      expect(page.byTestId('chart-interval-5m')).toBeDefined();
    });
  }

  it('si fallan los controles, siguen la gráfica, el precio y el ticket', async () => {
    Object.assign(chart, { fails: false, toolbarFails: true });
    page = await mount(<AppView isDesktop />);
    expect(page.text()).toContain(t('errors.chartControlsFailed'));
    for (const testId of ['chart', 'header-price', 'ticket-buy']) {
      expect(page.byTestId(testId), testId).toBeDefined();
    }
  });

  it('"Reintentar" vuelve a montar la gráfica y el foco pasa a su sección', async () => {
    page = await mount(<AppView isDesktop />);
    chart.fails = false;
    await page.press(t('ticket.retry'));
    expect(page.byTestId('chart')).toBeDefined();
    expect(page.text()).not.toContain(t('errors.chartFailed'));
    expect(page.focusedId()).toBe('chart-section');
  });

  it('otra temporalidad u otro símbolo vuelven a intentar solos', async () => {
    page = await mount(<AppView isDesktop />);
    await act(async () => useChartStore.getState().setInterval('5m'));
    expect(chart.mounts).toBe(2);
    chart.fails = false;
    await act(async () => useUiStore.getState().selectSymbol('NVDA'));
    expect(page.byTestId('chart')).toBeDefined();
  });

  it('si el cambio de símbolo es lo que la daña, no reintenta en bucle', async () => {
    chart.fails = false;
    page = await mount(<AppView isDesktop />);
    expect(page.byTestId('chart')).toBeDefined();
    chart.fails = true;
    await act(async () => useUiStore.getState().selectSymbol('NVDA'));
    expect(chart.mounts).toBe(2);
    expect(page.text()).toContain(t('errors.chartFailed'));
    expect(page.byTestId('ticket-buy')).toBeDefined();
  });

  it('si falla otra parte de la terminal, sale un aviso y "Reintentar" la recupera', async () => {
    chart.fails = false;
    page = await mount(<RouteView route="terminal" isDesktop />);
    await act(async () => useUiStore.setState({ symbol: 'NO_EXISTE' as 'BTCUSD' }));
    expect(page.byTestId('ticket-buy')).toBeUndefined();
    expect(page.text()).toContain(t('errors.unknown'));
    useUiStore.setState({ symbol: 'BTCUSD' });
    await page.press(t('ticket.retry'));
    expect(page.byTestId('ticket-buy')).toBeDefined();
  });

  it('si falla al cerrarse, el ingreso se ve igual y al volver la terminal funciona', async () => {
    chart.fails = false;
    page = await mount(<RouteView route="terminal" isDesktop />);
    chart.failsOnClose = true;
    await page.render(<RouteView route="login" isDesktop />);
    expect(page.byTestId('login-code')).toBeDefined();
    expect(page.text()).not.toContain(t('errors.unknown'));
    chart.failsOnClose = false;
    await page.render(<RouteView route="terminal" isDesktop />);
    expect(page.byTestId('chart')).toBeDefined();
    expect(page.byTestId('ticket-buy')).toBeDefined();
  });
});
