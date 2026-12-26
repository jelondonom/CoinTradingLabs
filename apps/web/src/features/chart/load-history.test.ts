import { CANDLES_MAX_LIMIT, type Candle, type CandlesResponse } from '@coin/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiResult } from '../../lib/api/api-client.js';
import type { CandlesRequest } from '../../lib/api/coin-api.js';
import { RECONNECT_JITTER_MS, createHistoryLoader, isReconnect } from './load-history.js';

const CANDLE: Candle = {
  symbol: 'BTCUSD',
  interval: '5m',
  openTime: 300_000,
  open: 100,
  high: 110,
  low: 90,
  close: 105,
  volume: 1,
};

const ok = (data: CandlesResponse): ApiResult<CandlesResponse> => ({ ok: true, status: 200, data });

/** `getCandles` falso: cada pedido queda pendiente hasta que el test lo resuelve. */
function setup(random = () => 0.5) {
  const calls: {
    request: CandlesRequest;
    signal?: AbortSignal;
    resolve: (result: ApiResult<CandlesResponse>) => void;
  }[] = [];
  const onHistory = vi.fn();
  const loader = createHistoryLoader({
    symbol: 'BTCUSD',
    interval: '5m',
    getCandles: (request, signal) =>
      new Promise((resolve) => {
        calls.push({ request, signal, resolve });
      }),
    onHistory,
    random,
  });
  return { loader, calls, onHistory };
}

const flush = () => Promise.resolve();

describe('createHistoryLoader', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('pide todas las velas que da el servidor, del símbolo y la temporalidad, y las entrega', async () => {
    const { loader, calls, onHistory } = setup();
    loader.load();
    expect(calls[0]?.request).toEqual({
      symbol: 'BTCUSD',
      interval: '5m',
      limit: CANDLES_MAX_LIMIT,
    });
    calls[0]?.resolve(ok({ symbol: 'BTCUSD', interval: '5m', candles: [CANDLE] }));
    await flush();
    expect(onHistory).toHaveBeenCalledWith([CANDLE]);
  });

  it('si el pedido falla, no entrega nada: la gráfica sigue solo en vivo', async () => {
    const { loader, calls, onHistory } = setup();
    loader.load();
    calls[0]?.resolve({ ok: false, failure: { kind: 'network', reason: 'offline' } });
    await flush();
    expect(onHistory).not.toHaveBeenCalled();
  });

  it('ignora una respuesta de otro símbolo u otra temporalidad', async () => {
    const { loader, calls, onHistory } = setup();
    loader.load();
    calls[0]?.resolve(ok({ symbol: 'BTCUSD', interval: '1h', candles: [] }));
    await flush();
    expect(onHistory).not.toHaveBeenCalled();
  });

  it('stop cancela el pedido y una respuesta tardía se ignora', async () => {
    const { loader, calls, onHistory } = setup();
    loader.load();
    loader.stop();
    expect(calls[0]?.signal?.aborted).toBe(true);
    calls[0]?.resolve(ok({ symbol: 'BTCUSD', interval: '5m', candles: [CANDLE] }));
    await flush();
    expect(onHistory).not.toHaveBeenCalled();
  });

  it('un pedido nuevo cancela el anterior y solo cuenta el último', async () => {
    const { loader, calls, onHistory } = setup();
    loader.load();
    loader.load();
    expect(calls[0]?.signal?.aborted).toBe(true);
    calls[0]?.resolve(ok({ symbol: 'BTCUSD', interval: '5m', candles: [] }));
    calls[1]?.resolve(ok({ symbol: 'BTCUSD', interval: '5m', candles: [CANDLE] }));
    await flush();
    expect(onHistory).toHaveBeenCalledTimes(1);
    expect(onHistory).toHaveBeenCalledWith([CANDLE]);
  });

  it('al reconectar pide desde `from` después de un retraso aleatorio de 0 a 3 s', () => {
    const { loader, calls } = setup(() => 0.5);
    loader.reloadAfterReconnect(300_000);
    vi.advanceTimersByTime(RECONNECT_JITTER_MS / 2 - 1);
    expect(calls).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.request.from).toBe(300_000);
  });

  it('el retraso nunca pasa de 3 s y varias reconexiones seguidas hacen un solo pedido', () => {
    const { loader, calls } = setup(() => 0.999_999);
    loader.reloadAfterReconnect();
    loader.reloadAfterReconnect();
    vi.advanceTimersByTime(RECONNECT_JITTER_MS);
    expect(calls).toHaveLength(1);
  });

  it('stop cancela también el pedido programado', () => {
    const { loader, calls } = setup();
    loader.reloadAfterReconnect();
    loader.stop();
    vi.advanceTimersByTime(RECONNECT_JITTER_MS);
    loader.load();
    expect(calls).toHaveLength(0);
  });
});

describe('isReconnect', () => {
  it('solo cuenta la vuelta después de una caída, no la primera conexión', () => {
    expect(isReconnect('reconnecting', 'live')).toBe(true);
    expect(isReconnect('connecting', 'live')).toBe(false);
    expect(isReconnect('live', 'live')).toBe(false);
    expect(isReconnect('live', 'reconnecting')).toBe(false);
  });
});
