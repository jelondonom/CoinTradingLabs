import type { Tick } from '@coin/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { symbolState } from '../../features/symbols/symbol-state.js';
import { useMarketStore } from '../../stores/market-store.js';
import { OFFLINE_CLOCK_MS, createOfflineClock, handleMarketMessage } from './market-feed.js';

beforeEach(() => {
  useMarketStore.setState(useMarketStore.getInitialState(), true);
});

describe('handleMarketMessage', () => {
  it('un status guarda stale y marketOpen del símbolo', () => {
    const pending = new Map<Tick['symbol'], Tick>();
    handleMarketMessage(
      { type: 'status', data: { symbol: 'NVDA', stale: false, marketOpen: false, ts: 1 } },
      pending,
    );
    const { stale, marketOpen } = useMarketStore.getState();
    expect(stale.NVDA).toBe(false);
    expect(marketOpen.NVDA).toBe(false);
  });

  it('un símbolo deshabilitado (marketOpen false, stale false) queda unavailable (M3)', () => {
    const pending = new Map<Tick['symbol'], Tick>();
    handleMarketMessage(
      { type: 'tick', data: { symbol: 'NVDA', bid: 99, ask: 101, last: 100, ts: 1 } },
      pending,
    );
    useMarketStore.getState().applyTicks([...pending.values()], 1_000);
    handleMarketMessage(
      { type: 'status', data: { symbol: 'NVDA', stale: false, marketOpen: false, ts: 2 } },
      pending,
    );
    const state = useMarketStore.getState();
    expect(
      symbolState({
        symbol: 'NVDA',
        hasTick: state.ticks.NVDA !== undefined,
        stale: state.stale.NVDA === true,
        marketOpen: state.marketOpen.NVDA !== false,
        connected: true,
        msSinceTick: 0,
      }),
    ).toBe('unavailable');
  });

  it('un tick espera en pending hasta el próximo lote', () => {
    const pending = new Map<Tick['symbol'], Tick>();
    handleMarketMessage(
      { type: 'tick', data: { symbol: 'BTCUSD', bid: 99, ask: 101, last: 100, ts: 1 } },
      pending,
    );
    expect(pending.get('BTCUSD')?.last).toBe(100);
    expect(useMarketStore.getState().ticks.BTCUSD).toBeUndefined();
  });
});

describe('createOfflineClock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sin conexión mueve el reloj de inmediato y cada segundo', () => {
    const setClock = vi.fn();
    let now = 1_000;
    const clock = createOfflineClock(setClock, () => now);
    clock.update(false);
    expect(setClock).toHaveBeenLastCalledWith(1_000);
    now = 2_000;
    vi.advanceTimersByTime(OFFLINE_CLOCK_MS);
    expect(setClock).toHaveBeenLastCalledWith(2_000);
    expect(setClock).toHaveBeenCalledTimes(2);
    clock.stop();
  });

  it('con conexión no corre, y al volver la conexión se detiene', () => {
    const setClock = vi.fn();
    const clock = createOfflineClock(setClock, () => 0);
    clock.update(true);
    vi.advanceTimersByTime(OFFLINE_CLOCK_MS * 3);
    expect(setClock).not.toHaveBeenCalled();

    clock.update(false);
    clock.update(true);
    vi.advanceTimersByTime(OFFLINE_CLOCK_MS * 3);
    expect(setClock).toHaveBeenCalledTimes(1);
  });

  it('dos avisos seguidos sin conexión no crean dos relojes', () => {
    const setClock = vi.fn();
    const clock = createOfflineClock(setClock, () => 0);
    clock.update(false);
    clock.update(false);
    vi.advanceTimersByTime(OFFLINE_CLOCK_MS);
    expect(setClock).toHaveBeenCalledTimes(2);
    clock.stop();
  });
});
