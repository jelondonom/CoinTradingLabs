import type { Tick } from '@coin/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { useMarketStore } from './market-store.js';

function tick(last: number, symbol: Tick['symbol'] = 'BTCUSD'): Tick {
  return { symbol, bid: last - 1, ask: last + 1, last, ts: 1 };
}

describe('market-store', () => {
  beforeEach(() => {
    useMarketStore.setState(useMarketStore.getInitialState(), true);
  });

  it('guarda el último tick de cada símbolo', () => {
    useMarketStore.getState().applyTicks([tick(100), tick(50, 'AAPL'), tick(101)]);
    const { ticks } = useMarketStore.getState();
    expect(ticks.BTCUSD?.last).toBe(101);
    expect(ticks.AAPL?.last).toBe(50);
  });

  it('registra el sentido del último movimiento', () => {
    const { applyTicks } = useMarketStore.getState();
    applyTicks([tick(100)]);
    expect(useMarketStore.getState().directions.BTCUSD).toBeUndefined();
    applyTicks([tick(99)]);
    expect(useMarketStore.getState().directions.BTCUSD).toBe(-1);
    applyTicks([tick(99)]);
    expect(useMarketStore.getState().directions.BTCUSD).toBe(-1);
    applyTicks([tick(105)]);
    expect(useMarketStore.getState().directions.BTCUSD).toBe(1);
  });

  it('marca y desmarca un símbolo sin datos recientes', () => {
    const { setStatus } = useMarketStore.getState();
    setStatus({ symbol: 'NVDA', stale: true, marketOpen: false });
    expect(useMarketStore.getState().stale.NVDA).toBe(true);
    setStatus({ symbol: 'NVDA', stale: false, marketOpen: true });
    expect(useMarketStore.getState().stale.NVDA).toBe(false);
  });

  it('guarda marketOpen de cada status (D-05)', () => {
    const { setStatus } = useMarketStore.getState();
    expect(useMarketStore.getState().marketOpen.AAPL).toBeUndefined();
    setStatus({ symbol: 'AAPL', stale: false, marketOpen: false });
    expect(useMarketStore.getState().marketOpen.AAPL).toBe(false);
    setStatus({ symbol: 'AAPL', stale: false, marketOpen: true });
    expect(useMarketStore.getState().marketOpen.AAPL).toBe(true);
  });

  it('guarda la hora de llegada de cada tick con el reloj del cliente, no el ts del servidor', () => {
    const { applyTicks } = useMarketStore.getState();
    applyTicks([tick(100)], 5_000);
    applyTicks([tick(50, 'AAPL')], 7_000);
    const { receivedAt } = useMarketStore.getState();
    expect(receivedAt.BTCUSD).toBe(5_000);
    expect(receivedAt.AAPL).toBe(7_000);
  });

  it('el reloj solo cambia cuando se le pide', () => {
    expect(useMarketStore.getState().clock).toBe(0);
    useMarketStore.getState().setClock(42);
    expect(useMarketStore.getState().clock).toBe(42);
  });
});
