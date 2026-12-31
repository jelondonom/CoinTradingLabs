import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppView } from './app.js';
import { TICKET_SECTION_ID } from './components/go-to-ticket.js';
import { t } from './i18n/index.js';
import { useHistoryStore } from './stores/history-store.js';
import { useLeaderboardStore } from './stores/leaderboard-store.js';
import { useSessionStore } from './stores/session-store.js';
import { useUiStore } from './stores/ui-store.js';
import { mount } from './testing/fake-dom.js';

// La columna derecha de escritorio (R7) con clics de verdad. La gráfica se reemplaza por una que
// cuenta cuántas veces se monta.
const chart = vi.hoisted(() => ({ mounts: 0 }));
vi.mock('./features/chart/price-chart.js', async () => {
  const { useEffect } = await import('react');
  return {
    PriceChart: function PriceChart() {
      useEffect(() => {
        chart.mounts += 1;
      }, []);
      return <div data-testid="chart" />;
    },
  };
});

const getLeaderboard = vi.hoisted(() => vi.fn(() => new Promise<never>(() => undefined)));
const listOrders = vi.hoisted(() => vi.fn(() => new Promise<never>(() => undefined)));
vi.mock('./lib/api/index.js', () => ({ api: { getLeaderboard, listOrders } }));

let page: Awaited<ReturnType<typeof mount>>;
const attribute = (testId: string, name: string) => page.byTestId(testId)?.attributes.get(name);

const visible = (testId: string) => page.visible(testId);

beforeEach(async () => {
  chart.mounts = 0;
  getLeaderboard.mockClear();
  listOrders.mockClear();
  useHistoryStore.getState().reset();
  useUiStore.setState(useUiStore.getInitialState(), true);
  useSessionStore.setState(useSessionStore.getInitialState(), true);
  useLeaderboardStore.setState(useLeaderboardStore.getInitialState(), true);
  page = await mount(<AppView isDesktop />);
});

afterEach(async () => {
  vi.useRealTimers();
  await page.unmount();
  vi.unstubAllGlobals();
});

describe('Columna derecha en escritorio', () => {
  it('una pestaña cambia la lista y el ticket sigue debajo', async () => {
    expect([visible('symbols-search'), visible('ranking-cutoff-live')]).toEqual([true, false]);
    await page.pressTestId('tab-ranking');
    expect([visible('symbols-search'), visible('ranking-cutoff-live')]).toEqual([false, true]);
    expect(attribute('tab-ranking', 'aria-pressed')).toBe('true');
    expect(attribute('tab-watchlist', 'aria-pressed')).toBe('false');
    expect(visible('ticket-buy')).toBe(true);
  });

  it('el último botón la oculta entera y sale "Operar", que la trae con el foco en el ticket', async () => {
    expect(page.byTestId('ticket-open')).toBeUndefined();
    await page.pressTestId('sidebar-toggle');
    expect([visible('symbols-search'), visible('ticket-buy')]).toEqual([false, false]);
    expect(attribute('sidebar-toggle', 'aria-expanded')).toBe('false');
    expect(attribute('tab-watchlist', 'aria-pressed')).toBe('false');

    await page.pressTestId('ticket-open');
    expect([visible('symbols-search'), visible('ticket-buy')]).toEqual([true, true]);
    expect(page.focusedId()).toBe(TICKET_SECTION_ID);
    expect(page.byTestId('ticket-open')).toBeUndefined();
  });

  it('oculta, vuelve con el mismo botón, con una pestaña o con "Saltar al ticket"', async () => {
    for (const show of [
      () => page.pressTestId('sidebar-toggle'),
      () => page.pressTestId('tab-ranking'),
      () => page.press(t('ticket.skip')),
    ]) {
      await page.pressTestId('sidebar-toggle');
      expect(visible('ticket-buy')).toBe(false);
      await show();
      expect(visible('ticket-buy')).toBe(true);
    }
    // La última pestaña elegida es la que vuelve.
    expect(visible('ranking-cutoff-live')).toBe(true);
    expect(page.focusedId()).toBe(TICKET_SECTION_ID);
  });

  it('el ranking solo se pide con su pestaña a la vista', async () => {
    vi.useFakeTimers();
    const wait = () => act(async () => vi.advanceTimersByTime(60_000));
    // El corte del día 2: "En vivo" lo pide también el puesto de la barra superior.
    useLeaderboardStore.setState({ selected: 'two_day' });
    await act(async () => useSessionStore.setState({ status: 'authenticated' }));
    await wait();
    expect(getLeaderboard).not.toHaveBeenCalledWith('two_day');
    await page.pressTestId('tab-ranking');
    await wait();
    expect(getLeaderboard).toHaveBeenCalledWith('two_day');
  });

  it('pasar de 1024 px y volver no monta otra vez la gráfica ni pierde lo que se veía', async () => {
    await page.pressTestId('tab-ranking');
    await page.render(<AppView isDesktop={false} />);
    expect(visible('ticket-buy')).toBe(true);
    expect(visible('ranking-cutoff-live')).toBe(false);
    await page.render(<AppView isDesktop />);
    expect(visible('ranking-cutoff-live')).toBe(true);
    expect(chart.mounts).toBe(1);
  });
});

describe('Panel de abajo en escritorio', () => {
  it('se pliega sin ninguna pestaña elegida, y una pestaña o el mismo botón lo abren', async () => {
    expect(visible('positions-empty')).toBe(true);
    for (const open of ['tab-positions', 'panel-toggle']) {
      await page.pressTestId('panel-toggle');
      expect(visible('positions-empty')).toBe(false);
      expect(visible('tab-positions')).toBe(true);
      expect(attribute('panel-toggle', 'aria-expanded')).toBe('false');
      expect(attribute('tab-positions', 'aria-pressed')).toBe('false');
      await page.pressTestId(open);
      expect(visible('positions-empty')).toBe(true);
      expect(attribute('tab-positions', 'aria-pressed')).toBe('true');
    }
    expect(chart.mounts).toBe(1);
  });

  it('plegado no pide el historial, aunque fuera la pestaña elegida', async () => {
    useUiStore.setState({ panelTab: 'history', panelOpen: false });
    await act(async () => useSessionStore.setState({ status: 'authenticated' }));
    expect(listOrders).not.toHaveBeenCalled();
    await page.pressTestId('panel-toggle');
    expect(listOrders).toHaveBeenCalledTimes(1);
  });
});
