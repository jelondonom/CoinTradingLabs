import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Order, Position } from '@coin/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  linesAround,
  readCodes,
  runProtectionLoad,
  stagingTarget,
  type LoadOptions,
  type LoadReport,
} from './protection-load.js';

describe('a dónde apunta y con qué', () => {
  it('solo acepta un dominio de staging', () => {
    expect(stagingTarget('coin-staging.example.org')).toEqual({
      apiUrl: 'https://coin-staging.example.org/api',
      wsUrl: 'wss://coin-staging.example.org/ws/account',
      origin: 'https://coin-staging.example.org',
    });
    for (const host of ['coin.example.org', 'localhost:3000', 'https://a-staging.example.org']) {
      expect(() => stagingTarget(host), host).toThrow('staging');
    }
  });

  it('lee los códigos por el nombre de la columna', () => {
    const csv = 'fullName,displayName,code\r\n"Uno, QA",Uno,AAAAA-11111\r\nDos,Dos,BBBBB-22222\r\n';
    expect(readCodes(csv)).toEqual(['AAAAA-11111', 'BBBBB-22222']);
    expect(() => readCodes('fullName\r\nUno\r\n')).toThrow('code');
    expect(() => readCodes('code\r\n')).toThrow('code');
  });

  it('pone una línea a cada lado, con los decimales del símbolo', () => {
    expect(linesAround(3000, 0.1, 2)).toEqual({ stopLoss: 2997, takeProfit: 3003 });
    expect(linesAround(1.23456, 0.1, 5)).toEqual({ stopLoss: 1.23332, takeProfit: 1.2358 });
  });
});

// Una API de mentira con las rutas del contrato: prueba el script, no el motor.
describe('la corrida completa contra una API de mentira', () => {
  const BUY = 3000.07;
  const QUANTITY = 0.3333;
  /** ceil(0,3333 × 3000,07) = 999,93 y floor(0,3333 × 2990,11) = 996,60. */
  const SELL = 2990.11;
  const FINAL = 99_996.67;

  type Faults = { sells?: number; balance?: number; crossWhilePlacing?: boolean; silent?: boolean };
  type Fake = {
    balance: number;
    position: Position | null;
    orders: Order[];
    send: (message: unknown) => void;
  };

  let app: FastifyInstance | null = null;
  afterEach(async () => {
    await app?.close();
    app = null;
  });

  async function run(faults: Faults = {}, overrides: Partial<LoadOptions> = {}) {
    const accounts = new Map<string, Fake>();
    const log: string[] = [];
    let placed = 0;
    app = Fastify();
    await app.register(websocket);
    const of = (headers: { cookie?: string }): Fake => accounts.get(headers.cookie ?? '') as Fake;

    const order = (side: 'buy' | 'sell', price: number, trigger: Order['trigger']): Order => ({
      id: randomUUID(),
      accountId: randomUUID(),
      clientOrderId: trigger ? null : randomUUID(),
      symbol: 'ETHUSD',
      side,
      type: 'market',
      quantity: QUANTITY,
      amountUsd: null,
      status: 'filled',
      filledPrice: price,
      rejectReason: null,
      trigger,
      triggerPrice: trigger ? 2997 : null,
      createdAt: Date.now(),
      filledAt: Date.now(),
    });
    const sell = (account: Fake, trigger: Order['trigger']): Order => {
      const closed = account.position as Position;
      const sold = order('sell', SELL, trigger);
      account.orders.unshift(sold);
      account.position = null;
      account.balance = faults.balance ?? FINAL;
      account.send({ type: 'position.closed', positionId: closed.id });
      return sold;
    };
    const cross = (): void => {
      [...accounts.values()].forEach((account, i) => {
        if ((faults.silent && i === 0) || !account.position) return;
        for (let n = 1; n < (faults.sells ?? 1); n += 1) {
          account.orders.unshift(order('sell', SELL, 'stop_loss'));
        }
        sell(account, 'stop_loss');
      });
    };

    app.post('/api/auth/login', (request, reply) => {
      const cookie = `coin_session=${(request.body as { code: string }).code}`;
      accounts.set(cookie, { balance: 100_000, position: null, orders: [], send: () => {} });
      void reply.header('set-cookie', ['coin_device=x; Path=/', `${cookie}; Path=/; HttpOnly`]);
      return { accountId: randomUUID(), expiresAt: Date.now() + 1000 };
    });
    app.get('/api/account', ({ headers }) => {
      const { balance, position } = of(headers);
      const account = {
        id: randomUUID(),
        currency: 'USD',
        initialBalance: 100_000,
        balance,
        equity: balance,
        leverage: 1,
        createdAt: 1,
        updatedAt: 1,
        realizedPnl: 0,
        unrealizedPnl: 0,
      };
      return { account, positions: position ? [position] : [] };
    });
    app.get('/api/orders', ({ headers }) => ({ orders: of(headers).orders, nextCursor: null }));
    app.post('/api/orders', ({ headers }, reply) => {
      const account = of(headers);
      const bought = order('buy', BUY, null);
      account.orders.unshift(bought);
      account.balance -= 999.93;
      account.position = {
        id: randomUUID(),
        accountId: randomUUID(),
        symbol: 'ETHUSD',
        side: 'long',
        quantity: QUANTITY,
        avgEntryPrice: BUY,
        marketPrice: 3000,
        unrealizedPnl: 0,
        realizedPnl: 0,
        stopLoss: null,
        takeProfit: null,
        openedAt: 1,
        updatedAt: 1,
      };
      void reply.status(201);
      return bought;
    });
    app.put('/api/positions/:id/protection', ({ headers, body }, reply) => {
      expect(body).toEqual({ stopLoss: 2997, takeProfit: 3003 });
      placed += 1;
      if (faults.crossWhilePlacing && placed === 2) {
        void reply.status(422);
        return { error: { code: 'invalid_protection', message: '' } };
      }
      if (placed === accounts.size) setTimeout(cross, 20);
      return of(headers).position;
    });
    app.post('/api/positions/:id/close', ({ headers }, reply) => {
      void reply.status(201);
      return sell(of(headers), null);
    });
    app.get('/ws/account', { websocket: true }, (socket, { headers }) => {
      const account = of(headers);
      account.send = (message) => socket.send(JSON.stringify(message));
      const view = { id: randomUUID(), currency: 'USD', leverage: 1, createdAt: 1, updatedAt: 1 };
      const money = { initialBalance: 1, balance: 1, equity: 1, realizedPnl: 0, unrealizedPnl: 0 };
      account.send({
        type: 'account.snapshot',
        account: { ...view, ...money },
        positions: [],
        orders: [],
      });
    });
    await app.listen({ host: '127.0.0.1', port: 0 });

    const host = `127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const result: Promise<LoadReport> = runProtectionLoad({
      target: {
        apiUrl: `http://${host}/api`,
        wsUrl: `ws://${host}/ws/account`,
        origin: `http://${host}`,
      },
      codes: Array.from({ length: 30 }, (_, i) => `codigo-${i}`),
      symbol: 'ETHUSD',
      distancePct: 0.1,
      waitMs: 5_000,
      settleMs: 10,
      log: (line) => log.push(line),
      ...overrides,
    });
    return { result, accounts, log };
  }

  const allClosed = (accounts: Map<string, Fake>): boolean =>
    accounts.size === 30 && [...accounts.values()].every(({ position }) => position === null);

  it('pasa con una venta por cuenta y el saldo exacto, sin mostrar códigos', async () => {
    const { result, log } = await run();
    const { ok, lines } = await result;
    expect(lines.at(-1)).toBe('Pasa.');
    expect(ok).toBe(true);
    expect(lines).toContain('Cuentas: 30');
    expect(lines).toContain(`Precios de venta: ${SELL} (30)`);
    expect([...log, ...lines].join()).not.toContain('codigo-');
  });

  it('no pasa si una cuenta vendió dos veces', async () => {
    const { ok, lines } = await (await run({ sells: 2 })).result;
    expect(ok).toBe(false);
    expect(lines).toContain('cuenta 1: 2 ventas, se esperaba 1');
  });

  it('no pasa si al saldo le sobra un centavo', async () => {
    const { ok, lines } = await (await run({ balance: 99_996.68 })).result;
    expect(ok).toBe(false);
    expect(lines).toContain('cuenta 1: saldo 99996.68, se esperaba 99996.67');
  });

  it('no pasa si una cuenta no se disparó, y cierra su posición', async () => {
    const { result, accounts } = await run({ silent: true }, { waitMs: 500 });
    const { ok, lines } = await result;
    expect(ok).toBe(false);
    expect(lines).toContain('1 cuentas no recibieron position.closed en su WS');
    expect(allClosed(accounts)).toBe(true);
  });

  it('si el precio llega mientras se ponen las líneas, se detiene y cierra todo', async () => {
    const { result, accounts } = await run({ crossWhilePlacing: true });
    await expect(result).rejects.toThrow('antes de tiempo');
    expect(allClosed(accounts)).toBe(true);
  });
});
