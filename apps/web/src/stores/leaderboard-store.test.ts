import type { LeaderboardResponse } from '@coin/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { aBoard } from '../features/leaderboard/test-data.js';
import type { ApiResult } from '../lib/api/api-client.js';
import { useLeaderboardStore, type FetchLeaderboard } from './leaderboard-store.js';

const ok = (data: LeaderboardResponse): ApiResult<LeaderboardResponse> => ({
  ok: true,
  status: 200,
  data,
});
const notFound: ApiResult<LeaderboardResponse> = {
  ok: false,
  failure: { kind: 'api', status: 404, code: 'not_found', knownCode: 'not_found', message: '' },
};
const offline: ApiResult<LeaderboardResponse> = {
  ok: false,
  failure: { kind: 'network', reason: 'offline' },
};

const entry = (cutoff: 'live' | 'two_day' | 'thirty_day') =>
  useLeaderboardStore.getState().entries[cutoff];

describe('useLeaderboardStore', () => {
  beforeEach(() => useLeaderboardStore.getState().reset());

  it('guarda la respuesta del corte pedido y la hora del pedido', async () => {
    const board = aBoard([1, 2], 2);
    const fetchCutoff = vi.fn<FetchLeaderboard>(async () => ok(board));
    await useLeaderboardStore.getState().load('live', fetchCutoff, 1_000);
    expect(fetchCutoff).toHaveBeenCalledWith('live');
    expect(entry('live')).toEqual({
      data: board,
      notTaken: false,
      failure: null,
      loading: false,
      requestedAt: 1_000,
    });
    expect(entry('two_day').data).toBeNull();
  });

  it('un 404 es "el corte aún no se ha tomado", no un error', async () => {
    await useLeaderboardStore.getState().load('two_day', async () => notFound);
    expect(entry('two_day')).toMatchObject({ data: null, notTaken: true, failure: null });
  });

  it('una falla conserva lo que ya se tenía, con su hora', async () => {
    const board = aBoard([1], 1);
    await useLeaderboardStore.getState().load('live', async () => ok(board));
    await useLeaderboardStore.getState().load('live', async () => offline);
    expect(entry('live')).toMatchObject({
      data: board,
      notTaken: false,
      failure: { kind: 'network', reason: 'offline' },
    });
  });

  it('una respuesta buena borra la falla anterior', async () => {
    await useLeaderboardStore.getState().load('live', async () => offline);
    await useLeaderboardStore.getState().load('live', async () => ok(aBoard([1], null)));
    expect(entry('live').failure).toBeNull();
  });

  it('marca el pedido en camino y no repite el mismo corte a la vez', async () => {
    let resolve: (result: ApiResult<LeaderboardResponse>) => void = () => undefined;
    const fetchCutoff = vi.fn<FetchLeaderboard>(() => new Promise((done) => (resolve = done)));
    const first = useLeaderboardStore.getState().load('live', fetchCutoff);
    expect(entry('live').loading).toBe(true);
    await useLeaderboardStore.getState().load('live', fetchCutoff);
    expect(fetchCutoff).toHaveBeenCalledTimes(1);
    resolve(ok(aBoard([1], 1)));
    await first;
    expect(entry('live').loading).toBe(false);
  });

  it('una respuesta que llega después de salir se descarta', async () => {
    let resolve: (result: ApiResult<LeaderboardResponse>) => void = () => undefined;
    const pending = useLeaderboardStore
      .getState()
      .load('live', () => new Promise((done) => (resolve = done)));
    useLeaderboardStore.getState().reset();
    resolve(ok(aBoard([1], 1)));
    await pending;
    expect(entry('live')).toMatchObject({ data: null, loading: false, requestedAt: null });
  });

  it('el corte elegido vuelve a "En vivo" al salir', () => {
    useLeaderboardStore.getState().select('thirty_day');
    expect(useLeaderboardStore.getState().selected).toBe('thirty_day');
    useLeaderboardStore.getState().reset();
    expect(useLeaderboardStore.getState().selected).toBe('live');
  });
});
