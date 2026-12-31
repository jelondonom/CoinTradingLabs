import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppView } from './app.js';
import { TICKET_SECTION_ID } from './components/go-to-ticket.js';
import { useMarketStore } from './stores/market-store.js';
import { useUiStore } from './stores/ui-store.js';
import { mount } from './testing/fake-dom.js';

// La terminal de celular con toques de verdad. La gráfica se reemplaza por una que cuenta cuántas veces
// se monta.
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

let page: Awaited<ReturnType<typeof mount>>;
/** De `testIds`, los que están a la vista. */
const shown = (...testIds: string[]) => testIds.filter((testId) => page.visible(testId));
const isExpanded = () => page.byTestId('chart-expand')?.attributes.get('aria-pressed');

beforeEach(async () => {
  chart.mounts = 0;
  useUiStore.setState(useUiStore.getInitialState(), true);
  useMarketStore.setState(useMarketStore.getInitialState(), true);
  page = await mount(<AppView isDesktop={false} />);
});

afterEach(async () => {
  await page.unmount();
  vi.unstubAllGlobals();
});

it('la barra de abajo muestra una sección a la vez', async () => {
  const sections = () => shown('chart', 'ticket-buy', 'symbols-search', 'ranking-cutoff-live');
  expect(sections()).toEqual(['chart', 'ticket-buy']);
  await page.pressTestId('nav-markets');
  expect(sections()).toEqual(['symbols-search']);
  await page.pressTestId('nav-ranking');
  expect(sections()).toEqual(['ranking-cutoff-live']);
  expect(page.byTestId('nav-ranking')?.attributes.get('aria-current')).toBe('page');
  await page.pressTestId('nav-terminal');
  await page.pressTestId('tab-positions');
  expect(sections()).toEqual(['chart']);
});

it('la gráfica conserva el alto mínimo para que el logo de TradingView se vea entero', () => {
  expect(page.byTestId('chart')?.parentNode?.attributes.get('class')).toContain('min-h-24');
});

describe('gráfica ampliada', () => {
  const pieces = () => shown('theme-toggle', 'chart', 'tab-trade', 'ticket-buy', 'nav-terminal');

  it('se queda con toda la pantalla y, con el mismo botón, vuelve a su lugar', async () => {
    const everything = pieces();
    expect(everything).toHaveLength(5);
    expect(isExpanded()).toBe('false');
    const button = page.byTestId('chart-expand');

    await page.pressTestId('chart-expand');
    expect(pieces()).toEqual(['chart']);
    expect(isExpanded()).toBe('true');
    // No se crea otro botón: quien va con el teclado no pierde el lugar.
    expect(page.byTestId('chart-expand')).toBe(button);

    await page.pressTestId('chart-expand');
    expect(pieces()).toEqual(everything);
    expect(chart.mounts).toBe(1);
  });

  it('un doble toque la cambia una sola vez: en ese punto queda el botón de tema', async () => {
    await page.pressTestId('chart-expand');
    const second = new Event('click', { cancelable: true });
    document.dispatchEvent(Object.defineProperty(second, 'detail', { value: 2 }));
    expect(second.defaultPrevented).toBe(true);
  });

  it('"Operar" solo sale ahí: la reduce y lleva al ticket, también desde Posiciones', async () => {
    await page.pressTestId('tab-positions');
    expect(page.byTestId('ticket-open')).toBeUndefined();
    await page.pressTestId('chart-expand');
    expect(pieces()).toEqual(['chart']);
    await page.pressTestId('ticket-open');
    expect(isExpanded()).toBe('false');
    expect(shown('ticket-buy', 'ticket-open')).toEqual(['ticket-buy']);
    expect(page.focusedId()).toBe(TICKET_SECTION_ID);
  });

  it('el símbolo abre Seguimiento con la barra de abajo y, al elegir otro, sigue ampliada', async () => {
    await page.pressTestId('chart-expand');
    await page.pressTestId('header-symbol');
    expect(shown('chart', 'symbols-search', 'nav-terminal')).toEqual([
      'symbols-search',
      'nav-terminal',
    ]);
    await page.pressTestId('symbol-row-ETHUSD');
    expect(page.byTestId('header-symbol')?.textContent).toBe('ETHUSD');
    expect(pieces()).toEqual(['chart']);
  });

  it('el aviso de que se cayó la conexión se sigue viendo', async () => {
    await page.pressTestId('chart-expand');
    await act(async () => useMarketStore.setState({ connection: 'reconnecting' }));
    expect(page.visible('connection-banner')).toBe(true);
  });

  it('en escritorio ocupa el lugar de los paneles; las barras se quedan y "Operar" los devuelve', async () => {
    await page.render(<AppView isDesktop />);
    const panels = () => shown('tab-positions', 'tab-watchlist', 'ticket-buy');
    await page.pressTestId('chart-expand');
    expect(panels()).toEqual([]);
    expect(shown('theme-toggle', 'chart', 'chart-expand', 'ticket-open')).toHaveLength(4);
    await page.pressTestId('ticket-open');
    expect(panels()).toHaveLength(3);
    expect(page.focusedId()).toBe(TICKET_SECTION_ID);
    expect(chart.mounts).toBe(1);
  });
});
