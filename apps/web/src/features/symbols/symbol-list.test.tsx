import type { InstrumentSymbol, MarketSummaryResponse, SymbolSummary } from '@coin/shared';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../i18n/index.js';
import type * as ApiModule from '../../lib/api/index.js';
import type { ApiResult } from '../../lib/api/api-client.js';
import { useFavoritesStore } from '../../stores/favorites-store.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useMarketSummaryStore } from '../../stores/market-summary-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { aSummary } from '../../testing/a-summary.js';
import { mount } from '../../testing/fake-dom.js';
import { SymbolList } from './symbol-list.js';

const getMarketSummary = vi.hoisted(() => vi.fn<() => Promise<ApiResult<MarketSummaryResponse>>>());
vi.mock('../../lib/api/index.js', async (importActual) => ({
  ...(await importActual<typeof ApiModule>()),
  api: { getMarketSummary },
}));

let page: Awaited<ReturnType<typeof mount>>;

const setPrice = (symbol: InstrumentSymbol, last: number) =>
  act(async () =>
    useMarketStore.getState().applyTicks([{ symbol, bid: last, ask: last, last, ts: 1 }]),
  );
const setSummary = (summary: SymbolSummary) =>
  act(async () => useMarketSummaryStore.setState({ summaries: { [summary.symbol]: summary } }));

const node = (testId: string) => page.byTestId(testId)!;
const rows = () => page.testIds().filter((testId) => testId.startsWith('symbol-row-'));
/** Si la fila tiene su mini-gráfica: la línea empieza en el borde izquierdo; la de un ícono, no. */
const hasChart = (symbol: InstrumentSymbol) =>
  node(`symbol-row-${symbol}`)
    .all()
    .some(({ attributes }) => attributes.get('d')?.startsWith('M0.0 '));
/** Dónde está la marca del precio entre el mínimo y el máximo. */
const placeIn = (symbol: InstrumentSymbol) =>
  node(`symbol-row-${symbol}`)
    .all()
    .map(({ style }) => style['left'])
    .find(Boolean);

beforeEach(async () => {
  useMarketStore.setState(useMarketStore.getInitialState(), true);
  useMarketSummaryStore.setState(useMarketSummaryStore.getInitialState(), true);
  useFavoritesStore.setState({ favorites: [] });
  useUiStore.setState(useUiStore.getInitialState(), true);
  page = await mount(<SymbolList />);
});

afterEach(async () => {
  await page.unmount();
  vi.unstubAllGlobals();
});

describe('SymbolList: favoritos (G14)', () => {
  it('la estrella sube la fila y la trae a la vista, sin elegir el símbolo', async () => {
    const before = rows();
    const scroll = vi.spyOn(node('symbol-row-NVDA').parentNode!, 'scrollIntoView');
    expect(node('symbol-favorite-NVDA').attributes.get('aria-pressed')).toBe('false');

    await page.pressTestId('symbol-favorite-NVDA');
    expect(rows()[0]).toBe('symbol-row-NVDA');
    expect(node('symbol-favorite-NVDA').attributes.get('aria-pressed')).toBe('true');
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(useUiStore.getState().symbol).toBe('BTCUSD');

    await page.pressTestId('symbol-favorite-NVDA');
    expect(rows()).toEqual(before);
  });
});

describe('SymbolList: los datos de cada fila', () => {
  it('el cambio de 24 h y la mini-gráfica salen con el resumen; el cambio se mueve con el precio', async () => {
    const change = () => node('symbol-change-ETHUSD');
    await setPrice('ETHUSD', 101);
    expect(change().attributes.has('data-value')).toBe(false);
    expect(hasChart('ETHUSD')).toBe(false);

    await setSummary(aSummary({ symbol: 'ETHUSD', open24h: 100 }));
    expect(change().attributes.get('data-value')).toBe('1');
    expect(hasChart('ETHUSD')).toBe(true);

    await setPrice('ETHUSD', 98);
    expect(change().attributes.get('data-value')).toBe('-2');
  });

  it('sin precios al día, el aviso ocupa el lugar del cambio y de la mini-gráfica', async () => {
    await setPrice('ETHUSD', 101);
    await setSummary(aSummary({ symbol: 'ETHUSD' }));
    await act(async () =>
      useMarketStore.getState().setStatus({ symbol: 'ETHUSD', stale: true, marketOpen: true }),
    );
    expect(node('symbol-status-ETHUSD').attributes.get('data-state')).toBe('stale');
    expect(node('symbol-status-ETHUSD').textContent).toBe(t('symbols.stale'));
    expect(node('symbol-price-ETHUSD').attributes.get('data-value')).toBe('101');
    expect(page.testIds()).not.toContain('symbol-change-ETHUSD');
    expect(hasChart('ETHUSD')).toBe(false);
  });
});

describe('SymbolList: el rango de 24 h', () => {
  it('va solo en la fila del símbolo elegido', async () => {
    const withRange = () =>
      rows().filter((testId) => node(testId).textContent.includes(t('symbols.range')));
    expect(withRange()).toEqual(['symbol-row-BTCUSD']);
    await page.pressTestId('symbol-row-ETHUSD');
    expect(withRange()).toEqual(['symbol-row-ETHUSD']);
  });

  it('marca dónde está el precio, y el límite se corre si el precio en vivo lo pasa', async () => {
    await setSummary(aSummary({ low24h: 90, high24h: 110 }));
    expect(placeIn('BTCUSD')).toBeUndefined();
    await setPrice('BTCUSD', 95);
    expect(placeIn('BTCUSD')).toBe('25%');
    await setPrice('BTCUSD', 120);
    expect(placeIn('BTCUSD')).toBe('100%');
    expect(node('symbol-row-BTCUSD').textContent).toContain(`90,00120,00${t('symbols.range')}`);
  });

  it('dice el volumen solo si lo hay', async () => {
    const text = () => node('symbol-row-BTCUSD').textContent;
    await setSummary(aSummary({ volumeUsd24h: 0 }));
    expect(text()).not.toContain('Volumen');
    await setSummary(aSummary({ volumeUsd24h: 14_210_400_000 }));
    expect(text()).toContain('Volumen ≈ 14.210\u00a0M\u00a0USD');
  });
});

describe('SymbolList: si falla el resumen de 24 h', () => {
  it('avisa sin quitar la lista, y "Reintentar" muestra la carga en el mismo botón', async () => {
    await act(async () =>
      useMarketSummaryStore.setState({ failure: { kind: 'network', reason: 'offline' } }),
    );
    expect(page.text()).toContain(t('symbols.summaryError'));
    expect(rows()).toHaveLength(31);

    let answer: (result: ApiResult<MarketSummaryResponse>) => void = () => undefined;
    getMarketSummary.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await page.press(t('ticket.retry'));
    expect(page.text()).toContain(t('errors.retrying'));
    expect(page.focusedId()).toBe('symbols-filter-tab-all');

    await act(async () =>
      answer({ ok: true, status: 200, data: { ts: 1, symbols: [aSummary()] } }),
    );
    expect(page.text()).not.toContain(t('symbols.summaryError'));
    expect(node('symbol-row-BTCUSD').textContent).toContain('110,00');
  });
});
