import type { SymbolSummary, Tick } from '@coin/shared';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../i18n/index.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useMarketSummaryStore } from '../../stores/market-summary-store.js';
import { mount } from '../../testing/fake-dom.js';
import { DayChange, dayChange } from './day-change.js';

describe('dayChange', () => {
  it('compara el precio en vivo con la apertura de hace 24 h', () => {
    expect(dayChange(110, 100)).toBe(10);
    expect(dayChange(75, 100)).toBe(-25);
    expect(dayChange(100, 100)).toBe(0);
  });

  it('sin precio o sin apertura no hay cambio', () => {
    expect(dayChange(undefined, 100)).toBeUndefined();
    expect(dayChange(100, undefined)).toBeUndefined();
  });
});

describe('DayChange', () => {
  let page: Awaited<ReturnType<typeof mount>>;

  const setPrice = (last: number) => {
    const tick: Tick = { symbol: 'BTCUSD', bid: last, ask: last, last, ts: 1 };
    return act(async () => useMarketStore.getState().applyTicks([tick]));
  };
  const setOpen = (open24h: number) => {
    const summary: SymbolSummary = {
      symbol: 'BTCUSD',
      open24h,
      high24h: open24h,
      low24h: open24h,
      volumeUsd24h: 0,
      closes: [open24h],
    };
    return act(async () => useMarketSummaryStore.setState({ summaries: { BTCUSD: summary } }));
  };
  const change = () => page.byTestId('header-change')!;

  beforeEach(async () => {
    useMarketStore.setState(useMarketStore.getInitialState(), true);
    useMarketSummaryStore.setState(useMarketSummaryStore.getInitialState(), true);
    page = await mount(<DayChange symbol="BTCUSD" testId="header-change" />);
  });

  afterEach(async () => {
    await page.unmount();
    vi.unstubAllGlobals();
  });

  it('es una raya, sin `data-value`, hasta tener el precio y el resumen', async () => {
    const waiting = `${t('symbols.dayChange')}: —`;
    expect(change().textContent).toBe(waiting);
    await setPrice(101);
    expect(change().textContent).toBe(waiting);
    expect(change().attributes.has('data-value')).toBe(false);
    await setOpen(100);
    expect(change().textContent).toContain('▲ +1,00');
  });

  it('se mueve con cada precio, sin pedir otro resumen; `data-value` va sin redondear', async () => {
    await setOpen(300);
    await setPrice(301);
    expect(change().attributes.get('data-value')).toBe(String((1 / 300) * 100));
    await setPrice(299);
    expect(change().textContent).toContain('▼ −0,33');
  });
});
