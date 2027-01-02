import type { ClosePositionRequest, Order, PlaceOrderRequest } from '@coin/shared';
import { describe, expect, it, vi } from 'vitest';
import type { ApiFailure, ApiResult } from '../../lib/api/api-client.js';
import type { PricedSale } from './close-part.js';
import { createCloseSender, type CloseIntent } from './close-sender.js';
import { anOrder } from './test-data.js';

const sale = (quantity: number, amountUsd: number): PricedSale => ({
  quantity,
  proceeds: amountUsd - 0.01,
  amountUsd,
  belowMinimum: false,
});
const BTC: CloseIntent = {
  positionId: 'pos-btc',
  symbol: 'BTCUSD',
  part: 100,
  sale: sale(0.02334, 1012.29),
};
const AAPL: CloseIntent = { ...BTC, positionId: 'pos-aapl', symbol: 'AAPL' };
const HALF: CloseIntent = { ...BTC, part: 50, held: 0.02334, sale: sale(0.01167, 506.15) };

const ok = (): ApiResult<Order> => ({
  ok: true,
  status: 201,
  data: anOrder({ side: 'sell', amountUsd: null }),
});
const fail = (failure: ApiFailure): ApiResult<Order> => ({ ok: false, failure });

function setup(responses: (() => ApiResult<Order>)[]) {
  let n = 0;
  const respond = () => {
    const next = responses.shift();
    if (!next) throw new Error('sin respuesta preparada');
    return next();
  };
  const closePosition = vi.fn(async (_id: string, _body: ClosePositionRequest) => respond());
  const placeOrder = vi.fn(async (_order: PlaceOrderRequest) => respond());
  const sender = createCloseSender({ closePosition, placeOrder, newId: () => `id-${++n}` });
  const calls = () => closePosition.mock.calls.map(([id, body]) => [id, body.clientOrderId]);
  const orders = () => placeOrder.mock.calls.map(([order]) => order);
  return { sender, calls, orders };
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

  it('una parte es una venta por monto, y no cierra la posición', async () => {
    const { sender, calls, orders } = setup([ok]);
    await sender.send(HALF);
    expect(calls()).toEqual([]);
    expect(orders()).toEqual([
      { symbol: 'BTCUSD', side: 'sell', type: 'market', amountUsd: 506.15, clientOrderId: 'id-1' },
    ]);
  });

  it('si no se supo si llegó, la misma parte a otro precio no se vende dos veces', async () => {
    const timeout = () => fail({ kind: 'network', reason: 'timeout' });
    const { sender, orders } = setup([timeout, timeout, ok]);
    await sender.send(HALF);
    await sender.send({ ...HALF, sale: sale(0.01167, 507.02) });
    // La primera sí llegó y la posición ya es la mitad: su 50 % es otra venta.
    await sender.send({ ...HALF, held: 0.01167, sale: sale(0.00583, 253.1) });
    expect(orders().map((order) => order.clientOrderId)).toEqual(['id-1', 'id-1', 'id-2']);
  });

  it('si la posición ya cambió, la misma cantidad es otra venta', async () => {
    const { sender, orders } = setup([() => fail({ kind: 'network', reason: 'timeout' }), ok]);
    // El 25 % de 0,04 y, cuando ya se vendió, el 50 % de los 0,03 que quedan.
    await sender.send({ ...HALF, symbol: 'XAUUSD', part: 25, held: 0.04, sale: sale(0.01, 43.1) });
    await sender.send({ ...HALF, symbol: 'XAUUSD', held: 0.03, sale: sale(0.01, 43.1) });
    expect(orders().map((order) => order.clientOrderId)).toEqual(['id-1', 'id-2']);
  });

  it('nunca dos cierres a la vez', async () => {
    let release: (value: ApiResult<Order>) => void = () => undefined;
    const closePosition = vi.fn(
      () => new Promise<ApiResult<Order>>((resolve) => (release = resolve)),
    );
    const sender = createCloseSender({
      closePosition,
      placeOrder: closePosition,
      newId: () => 'id',
    });
    const first = sender.send(BTC);
    expect(await sender.send(AAPL)).toBeNull();
    release(ok());
    await first;
    expect(closePosition).toHaveBeenCalledTimes(1);
  });
});
