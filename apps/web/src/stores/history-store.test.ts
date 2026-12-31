import type { OrdersResponse } from '@coin/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiResult } from '../lib/api/api-client.js';
import { anOrder } from '../features/positions/test-data.js';
import { useHistoryStore, type FetchOrdersPage } from './history-store.js';

const page = (data: OrdersResponse): ApiResult<OrdersResponse> => ({ ok: true, status: 200, data });

describe('useHistoryStore', () => {
  beforeEach(() => useHistoryStore.getState().reset());

  it('pide la primera página una sola vez y guarda el cursor', async () => {
    const first = anOrder({ createdAt: 10 });
    const fetchPage = vi.fn<FetchOrdersPage>(async () =>
      page({ orders: [first], nextCursor: 'c1' }),
    );
    await useHistoryStore.getState().loadFirst(fetchPage);
    await useHistoryStore.getState().loadFirst(fetchPage);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith(undefined);
    expect(useHistoryStore.getState()).toMatchObject({ status: 'ready', nextCursor: 'c1' });
  });

  it('"Ver más" manda el cursor tal cual y une sin repetir', async () => {
    const a = anOrder({ createdAt: 30 });
    const b = anOrder({ createdAt: 20 });
    const c = anOrder({ createdAt: 10 });
    const fetchPage = vi.fn<FetchOrdersPage>(async (cursor) =>
      cursor === undefined
        ? page({ orders: [a, b], nextCursor: 'c1' })
        : page({ orders: [b, c], nextCursor: null }),
    );
    await useHistoryStore.getState().loadFirst(fetchPage);
    await useHistoryStore.getState().loadMore(fetchPage);
    await useHistoryStore.getState().loadMore(fetchPage);
    expect(fetchPage.mock.calls).toEqual([[undefined], ['c1']]);
    const state = useHistoryStore.getState();
    expect(state.orders.map((order) => order.id)).toEqual([a.id, b.id, c.id]);
    expect(state.nextCursor).toBeNull();
  });

  it('si falla, queda en error y se puede reintentar', async () => {
    const fetchPage = vi
      .fn<FetchOrdersPage>()
      .mockResolvedValueOnce({ ok: false, failure: { kind: 'network', reason: 'offline' } })
      .mockResolvedValueOnce(page({ orders: [], nextCursor: null }));
    await useHistoryStore.getState().loadFirst(fetchPage);
    expect(useHistoryStore.getState().status).toBe('error');
    // Mientras reintenta, el aviso sigue: no se quita y se vuelve a poner.
    const retry = useHistoryStore.getState().loadFirst(fetchPage);
    expect(useHistoryStore.getState()).toMatchObject({
      status: 'loading',
      failure: { reason: 'offline' },
    });
    await retry;
    expect(useHistoryStore.getState()).toMatchObject({ status: 'ready', failure: null });
  });

  it('guarda las órdenes del WS aunque la página aún no llegue', () => {
    const order = anOrder();
    useHistoryStore.getState().absorb(order);
    useHistoryStore.getState().absorb(order);
    expect(useHistoryStore.getState().orders).toEqual([order]);
  });

  it('una respuesta que llega después de salir se descarta', async () => {
    let release: (value: ApiResult<OrdersResponse>) => void = () => undefined;
    const fetchPage: FetchOrdersPage = () => new Promise((resolve) => (release = resolve));
    const pending = useHistoryStore.getState().loadFirst(fetchPage);
    useHistoryStore.getState().reset();
    release(page({ orders: [anOrder()], nextCursor: 'c1' }));
    await pending;
    expect(useHistoryStore.getState()).toMatchObject({ orders: [], status: 'idle' });
  });
});
