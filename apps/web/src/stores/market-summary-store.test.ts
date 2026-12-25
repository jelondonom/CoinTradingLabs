import type { InstrumentSymbol, MarketSummaryResponse, SymbolSummary } from '@coin/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiFailure, ApiResult } from '../lib/api/api-client.js';
import { useMarketSummaryStore, type FetchMarketSummary } from './market-summary-store.js';

const summary = (symbol: InstrumentSymbol, close = 100): SymbolSummary => ({
  symbol,
  open24h: close,
  high24h: close,
  low24h: close,
  volumeUsd24h: 0,
  closes: [close],
});
const ok = (ts: number, ...symbols: SymbolSummary[]): ApiResult<MarketSummaryResponse> => ({
  ok: true,
  status: 200,
  data: { ts, symbols },
});
const fail = (failure: ApiFailure): ApiResult<MarketSummaryResponse> => ({ ok: false, failure });
const OFFLINE: ApiFailure = { kind: 'network', reason: 'offline' };

const state = () => useMarketSummaryStore.getState();

describe('useMarketSummaryStore', () => {
  beforeEach(() => useMarketSummaryStore.setState(useMarketSummaryStore.getInitialState(), true));

  it('guarda el resumen por símbolo, con la hora del servidor y la del pedido', async () => {
    const btc = summary('BTCUSD', 60_000);
    const eth = summary('ETHUSD', 1_500);
    await state().load(async () => ok(5_000, btc, eth), 1_000);
    expect(state()).toMatchObject({ ts: 5_000, failure: null, loading: false, requestedAt: 1_000 });
    expect(state().summaries).toEqual({ BTCUSD: btc, ETHUSD: eth });
  });

  it('cada respuesta reemplaza a la anterior: un símbolo que ya no viene se quita', async () => {
    await state().load(async () => ok(1, summary('BTCUSD'), summary('ETHUSD')));
    await state().load(async () => ok(2, summary('ETHUSD', 200)));
    expect(state().summaries).toEqual({ ETHUSD: summary('ETHUSD', 200) });
    await state().load(async () => ok(3));
    expect(state()).toMatchObject({ summaries: {}, ts: 3 });
  });

  it('una falla conserva el último resumen y su hora; la siguiente respuesta buena la borra', async () => {
    await state().load(async () => ok(1, summary('BTCUSD')));
    await state().load(async () => fail(OFFLINE));
    expect(state()).toMatchObject({ ts: 1, failure: OFFLINE, loading: false });
    expect(state().summaries.BTCUSD).toEqual(summary('BTCUSD'));
    await state().load(async () => ok(2, summary('BTCUSD')));
    expect(state()).toMatchObject({ ts: 2, failure: null });
  });

  it('un pedido cancelado no es una falla', async () => {
    await state().load(async () => fail({ kind: 'aborted' }));
    expect(state()).toMatchObject({ ts: null, failure: null, loading: false });
  });

  it('no pide dos veces a la vez', async () => {
    let resolve: (result: ApiResult<MarketSummaryResponse>) => void = () => undefined;
    const fetchSummary = vi.fn<FetchMarketSummary>(() => new Promise((done) => (resolve = done)));
    const first = state().load(fetchSummary, 1_000);
    expect(state().loading).toBe(true);
    await state().load(fetchSummary, 2_000);
    expect(fetchSummary).toHaveBeenCalledTimes(1);
    expect(state().requestedAt).toBe(1_000);
    resolve(ok(1, summary('BTCUSD')));
    await first;
    expect(state().loading).toBe(false);
  });
});
