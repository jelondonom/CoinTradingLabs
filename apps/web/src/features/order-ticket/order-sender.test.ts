import type { Order, PlaceOrderRequest } from '@coin/shared';
import { describe, expect, it, vi } from 'vitest';
import type { ApiFailure, ApiResult } from '../../lib/api/api-client.js';
import { createOrderSender, type OrderIntent } from './order-sender.js';

const BUY: OrderIntent = { symbol: 'BTCUSD', side: 'buy', amountUsd: 1000 };

function order(request: PlaceOrderRequest, overrides: Partial<Order> = {}): Order {
  return {
    id: '6f9c1d2e-0000-4000-8000-000000000001',
    accountId: '6f9c1d2e-0000-4000-8000-000000000002',
    clientOrderId: request.clientOrderId,
    symbol: request.symbol,
    side: request.side,
    type: 'market',
    quantity: 0.02334,
    amountUsd: request.amountUsd ?? null,
    status: 'filled',
    filledPrice: 42_828.1,
    rejectReason: null,
    trigger: null,
    triggerPrice: null,
    createdAt: 1,
    filledAt: 1,
    ...overrides,
  };
}

const fail = (failure: ApiFailure): ApiResult<Order> => ({ ok: false, failure });

function setup(responses: ((request: PlaceOrderRequest) => ApiResult<Order>)[]) {
  let n = 0;
  const placeOrder = vi.fn(async (request: PlaceOrderRequest) => {
    const next = responses.shift();
    if (!next) throw new Error('sin respuesta preparada');
    return next(request);
  });
  const sender = createOrderSender({ placeOrder, newId: () => `id-${++n}` });
  const ids = () => placeOrder.mock.calls.map(([request]) => request.clientOrderId);
  return { sender, placeOrder, ids };
}

const ok =
  (status = 201) =>
  (request: PlaceOrderRequest): ApiResult<Order> => ({
    ok: true,
    status,
    data: order(request),
  });

describe('createOrderSender', () => {
  it('envía una orden market por monto, sin quantity', async () => {
    const { sender, placeOrder } = setup([ok()]);
    const outcome = await sender.send(BUY);
    expect(placeOrder).toHaveBeenCalledWith({
      symbol: 'BTCUSD',
      side: 'buy',
      type: 'market',
      amountUsd: 1000,
      clientOrderId: 'id-1',
    });
    expect(outcome).toMatchObject({ kind: 'order', order: { status: 'filled' } });
  });

  it('tras un tiempo agotado, la misma orden reutiliza el clientOrderId (el servidor da 200)', async () => {
    const { sender, ids } = setup([() => fail({ kind: 'network', reason: 'timeout' }), ok(200)]);
    expect(await sender.send(BUY)).toMatchObject({ kind: 'failed', unsure: true });
    expect(sender.pendingId(BUY)).toBe('id-1');
    expect(await sender.send(BUY)).toMatchObject({ kind: 'order' });
    expect(ids()).toEqual(['id-1', 'id-1']);
    expect(sender.pendingId(BUY)).toBeNull();
  });

  it('un error sin el cuerpo del contrato, un 5xx o una respuesta inválida también guardan el id', async () => {
    const { sender, ids } = setup([
      () => fail({ kind: 'http', status: 502 }),
      () =>
        fail({ kind: 'api', status: 500, code: 'internal', knownCode: 'internal', message: '' }),
      () => fail({ kind: 'invalid_response', status: 201, url: '/api/orders' }),
      ok(200),
    ]);
    for (let i = 0; i < 4; i += 1) await sender.send(BUY);
    expect(ids()).toEqual(['id-1', 'id-1', 'id-1', 'id-1']);
  });

  it('otra orden (otro monto, lado o símbolo) lleva un id nuevo', async () => {
    const { sender, ids } = setup([() => fail({ kind: 'network', reason: 'offline' }), ok(), ok()]);
    await sender.send(BUY);
    await sender.send({ ...BUY, amountUsd: 1001 });
    await sender.send({ ...BUY, side: 'sell' });
    expect(ids()).toEqual(['id-1', 'id-2', 'id-3']);
  });

  it('después de una respuesta segura, repetir la misma orden es otra orden (P1)', async () => {
    const { sender, ids } = setup([
      ok(),
      (request) => ({
        ok: true,
        status: 201,
        data: order(request, { status: 'rejected', rejectReason: 'insufficient_funds' }),
      }),
      () =>
        fail({
          kind: 'api',
          status: 429,
          code: 'rate_limited',
          knownCode: 'rate_limited',
          message: '',
        }),
      ok(),
    ]);
    await sender.send(BUY);
    expect(await sender.send(BUY)).toMatchObject({ kind: 'order', order: { status: 'rejected' } });
    expect(await sender.send(BUY)).toMatchObject({ kind: 'failed', unsure: false });
    await sender.send(BUY);
    expect(ids()).toEqual(['id-1', 'id-2', 'id-3', 'id-4']);
  });

  it('mientras una orden va en camino no sale otra', async () => {
    let release: (value: ApiResult<Order>) => void = () => undefined;
    const placeOrder = vi.fn(
      (request: PlaceOrderRequest) =>
        new Promise<ApiResult<Order>>((resolve) => {
          release = () => resolve({ ok: true, status: 201, data: order(request) });
        }),
    );
    const sender = createOrderSender({ placeOrder, newId: () => 'id' });
    const first = sender.send(BUY);
    expect(await sender.send(BUY)).toBeNull();
    release({} as ApiResult<Order>);
    await first;
    expect(placeOrder).toHaveBeenCalledOnce();
  });
});
