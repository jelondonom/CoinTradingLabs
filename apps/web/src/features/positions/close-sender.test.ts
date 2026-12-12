import type { ClosePositionRequest, Order } from '@coin/shared';
import { describe, expect, it, vi } from 'vitest';
import type { ApiFailure, ApiResult } from '../../lib/api/api-client.js';
import { createCloseSender, type CloseIntent } from './close-sender.js';
import { anOrder } from './test-data.js';

const BTC: CloseIntent = { positionId: 'pos-btc', symbol: 'BTCUSD' };
const AAPL: CloseIntent = { positionId: 'pos-aapl', symbol: 'AAPL' };

const ok = (): ApiResult<Order> => ({
  ok: true,
  status: 201,
  data: anOrder({ side: 'sell', amountUsd: null }),
});
const fail = (failure: ApiFailure): ApiResult<Order> => ({ ok: false, failure });

function setup(responses: (() => ApiResult<Order>)[]) {
  let n = 0;
  const closePosition = vi.fn(async (_positionId: string, _body: ClosePositionRequest) => {
    const next = responses.shift();
    if (!next) throw new Error('sin respuesta preparada');
    return next();
  });
  const sender = createCloseSender({ closePosition, newId: () => `id-${++n}` });
  const calls = () => closePosition.mock.calls.map(([id, body]) => [id, body.clientOrderId]);
  return { sender, calls };
}

describe('createCloseSender', () => {
  it('manda el id de la posición y un clientOrderId nuevo', async () => {
    const { sender, calls } = setup([ok]);
    const outcome = await sender.send(BTC);
    expect(outcome?.kind).toBe('order');
    expect(calls()).toEqual([['pos-btc', 'id-1']]);
  });

  it('si no se supo si llegó, reintentar la misma posición usa el mismo clientOrderId', async () => {
    const { sender, calls } = setup([
      () => fail({ kind: 'network', reason: 'timeout' }),
      () => fail({ kind: 'http', status: 502 }),
      ok,
    ]);
    expect(await sender.send(BTC)).toMatchObject({ kind: 'failed', unsure: true });
    expect(sender.pendingId(BTC)).toBe('id-1');
    await sender.send(BTC);
    await sender.send(BTC);
    expect(calls()).toEqual([
      ['pos-btc', 'id-1'],
      ['pos-btc', 'id-1'],
      ['pos-btc', 'id-1'],
    ]);
    expect(sender.pendingId(BTC)).toBeNull();
  });

  it('otra posición, o una respuesta segura, lleva un id nuevo', async () => {
    const { sender, calls } = setup([
      () => fail({ kind: 'network', reason: 'offline' }),
      ok,
      () =>
        fail({
          kind: 'api',
          status: 404,
          code: 'not_found',
          knownCode: 'not_found',
          message: 'No existe.',
        }),
      ok,
    ]);
    await sender.send(BTC);
    await sender.send(AAPL);
    await sender.send(AAPL);
    await sender.send(AAPL);
    expect(calls().map(([, id]) => id)).toEqual(['id-1', 'id-2', 'id-3', 'id-4']);
  });

  it('nunca dos cierres a la vez', async () => {
    let release: (value: ApiResult<Order>) => void = () => undefined;
    const closePosition = vi.fn(
      () => new Promise<ApiResult<Order>>((resolve) => (release = resolve)),
    );
    const sender = createCloseSender({ closePosition, newId: () => 'id' });
    const first = sender.send(BTC);
    expect(await sender.send(AAPL)).toBeNull();
    release(ok());
    await first;
    expect(closePosition).toHaveBeenCalledTimes(1);
  });
});
