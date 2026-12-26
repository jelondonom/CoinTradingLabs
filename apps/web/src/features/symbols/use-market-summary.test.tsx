import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiModule from '../../lib/api/index.js';
import { MINUTE_MS, SPREAD_MS } from '../../lib/refresh-each-minute.js';
import { useMarketStore, type ConnectionStatus } from '../../stores/market-store.js';
import { useMarketSummaryStore } from '../../stores/market-summary-store.js';
import { mount } from '../../testing/fake-dom.js';
import { useMarketSummary } from './use-market-summary.js';

const getMarketSummary = vi.hoisted(() =>
  vi.fn(async () => ({ ok: true, status: 200, data: { ts: 1, symbols: [] } })),
);
vi.mock('../../lib/api/index.js', async (importActual) => ({
  ...(await importActual<typeof ApiModule>()),
  api: { getMarketSummary },
}));

function Probe() {
  useMarketSummary();
  return null;
}

let page: Awaited<ReturnType<typeof mount>>;
const pass = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
const connection = (next: ConnectionStatus) => useMarketStore.getState().setConnection(next);
const setVisibility = (visibilityState: 'visible' | 'hidden') =>
  act(async () => {
    Object.defineProperty(document, 'visibilityState', { value: visibilityState, writable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });

beforeEach(async () => {
  vi.useFakeTimers();
  getMarketSummary.mockClear();
  useMarketStore.setState(useMarketStore.getInitialState(), true);
  useMarketSummaryStore.setState(useMarketSummaryStore.getInitialState(), true);
  page = await mount(<Probe />);
});

afterEach(async () => {
  await page.unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useMarketSummary (ADR-0007)', () => {
  it('pide al entrar y cada minuto; la primera conexión no pide otra vez', async () => {
    expect(getMarketSummary).toHaveBeenCalledTimes(1);
    connection('live');
    await pass(MINUTE_MS - 1);
    expect(getMarketSummary).toHaveBeenCalledTimes(1);
    await pass(SPREAD_MS + 1);
    expect(getMarketSummary).toHaveBeenCalledTimes(2);
  });

  it('pide otra vez al reconectar, sin esperar el minuto', async () => {
    connection('live');
    connection('reconnecting');
    await pass(SPREAD_MS);
    expect(getMarketSummary).toHaveBeenCalledTimes(1);
    connection('live');
    await pass(SPREAD_MS);
    expect(getMarketSummary).toHaveBeenCalledTimes(2);
  });

  it('con la pestaña oculta no pide, y al volver pide si ya pasó un minuto', async () => {
    await setVisibility('hidden');
    connection('reconnecting');
    connection('live');
    await pass(10 * MINUTE_MS);
    expect(getMarketSummary).toHaveBeenCalledTimes(1);
    await setVisibility('visible');
    expect(getMarketSummary).toHaveBeenCalledTimes(2);
    await setVisibility('hidden');
    await setVisibility('visible');
    expect(getMarketSummary).toHaveBeenCalledTimes(2);
  });

  it('al salir de la página deja de pedir', async () => {
    await page.unmount();
    connection('reconnecting');
    connection('live');
    await pass(10 * MINUTE_MS);
    expect(getMarketSummary).toHaveBeenCalledTimes(1);
  });
});
