/**
 * Paso 3 de QA: idempotencia y concurrencia de `POST /orders` con Postgres (R6, invariante 6 de
 * `docs/engine-rules.md`). Lo que el Backend ya prueba en `trading.integration.test.ts` (repetir en
 * serie, 5 en paralelo en una instancia, dos colas con `clientOrderId` distintos) no se repite.
 *
 * Dos instancias de la API (`buildApp`), cada una con su cola por cuenta y su propio cliente de
 * Prisma sobre la misma base: así se comportan dos procesos. La cola de una instancia no protege
 * de la otra; solo quedan el `FOR UPDATE` de la cuenta y el índice único
 * `(account_id, client_order_id)`.
 *
 * Base propia `coin_qa_concurrency`: no toca `coin_api_test` del Backend. En el CI siempre corre;
 * en local, sin `pnpm infra:up`, se omite.
 */
import { randomUUID } from 'node:crypto';
import { orderSchema, type Order } from '@coin/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../apps/api/src/db/prisma.js';
import { seedInstruments } from '../../apps/api/src/db/seed-instruments.js';
import { createAccount } from '../../apps/api/src/modules/accounts/create-account.js';
import { generateEnrollmentCode } from '../../apps/api/src/modules/auth/enrollment-code.js';
import { MemoryTickSource } from '../../apps/api/src/modules/orders/tick-source.js';
import { prepareTestDatabase } from '../../apps/api/src/testing/test-database.js';
import { NOW, sessionHeaders, startApi, type Api, type SessionHeaders } from './api-harness.js';

const databaseUrl = await prepareTestDatabase('coin_qa_concurrency');

/** Precio de BTCUSD en todos los casos, salvo que el caso lo cambie y lo devuelva. */
const BTC = { bid: '60000.00', ask: '60010.00', ts: NOW };

type Account = { accountId: string; session: SessionHeaders };
type OrderPayload = Record<string, unknown> & { clientOrderId?: string };
type Reply = { statusCode: number; order: Order };

describe.skipIf(!databaseUrl)('idempotencia y concurrencia de POST /orders contra Postgres', () => {
  let dbOne: Db;
  let dbTwo: Db;
  let apps: [Api, Api];
  let competitionId: string;
  const ticks = new MemoryTickSource();

  async function newAccount(name: string): Promise<Account> {
    const { accountId, userId } = await createAccount(dbOne, {
      competitionId,
      displayName: name,
      enrollmentCode: generateEnrollmentCode(),
      now: new Date(NOW),
    });
    return { accountId, session: sessionHeaders(accountId, userId) };
  }

  /** `POST /orders` en la instancia `which` (0 o 1). La respuesta se valida con el contrato. */
  async function send(which: number, account: Account, payload: OrderPayload): Promise<Reply> {
    const response = await apps[which % 2]!.inject({
      method: 'POST',
      url: '/orders',
      headers: { ...account.session, 'content-type': 'application/json' },
      payload: { type: 'market', clientOrderId: randomUUID(), ...payload },
    });
    expect(response.statusCode, response.body).toBeLessThan(300);
    return { statusCode: response.statusCode, order: orderSchema.parse(response.json()) };
  }

  /** `n` envíos a la vez, alternando las dos instancias. */
  function burst(n: number, account: Account, payload: (i: number) => OrderPayload) {
    return Promise.all(Array.from({ length: n }, (_, i) => send(i, account, payload(i))));
  }

  /** La suma de `ledger_entries` es el saldo de la cuenta; devuelve ese saldo. */
  async function ledgerMatchesBalance(accountId: string): Promise<string> {
    const account = await dbOne.account.findUniqueOrThrow({ where: { id: accountId } });
    const sum = await dbOne.ledgerEntry.aggregate({ where: { accountId }, _sum: { amount: true } });
    expect(sum._sum.amount?.toFixed(2)).toBe(account.balance.toFixed(2));
    return account.balance.toFixed(2);
  }

  async function counts(accountId: string) {
    const where = { accountId };
    const [orders, fills, ledger] = await Promise.all([
      dbOne.order.count({ where }),
      dbOne.fill.count({ where }),
      // Sin el depósito inicial: solo los asientos que vienen de un fill.
      dbOne.ledgerEntry.count({ where: { accountId, fillId: { not: null } } }),
    ]);
    return { orders, fills, ledger };
  }

  beforeAll(async () => {
    dbOne = createDb(databaseUrl as string);
    dbTwo = createDb(databaseUrl as string);
    await seedInstruments(dbOne);
    const competition = await dbOne.competition.create({
      data: {
        name: 'QA concurrencia',
        startsAt: new Date(NOW - 1000),
        endsAt: new Date(NOW + 60 * 60 * 1000),
        initialBalance: '100000.00',
      },
    });
    competitionId = competition.id;
    apps = [await startApi(dbOne, ticks), await startApi(dbTwo, ticks)];
  });

  beforeEach(() => ticks.set('BTCUSD', BTC));

  afterAll(async () => {
    await Promise.all(apps?.map((app) => app.close()) ?? []);
    await Promise.all([dbOne?.$disconnect(), dbTwo?.$disconnect()]);
  });

  it('C1: 20 envíos del mismo clientOrderId en dos instancias dejan 1 orden, 1 fill y 1 asiento', async () => {
    const trader = await newAccount('QA C1');
    const clientOrderId = randomUUID();
    const replies = await burst(20, trader, () => ({
      symbol: 'BTCUSD',
      side: 'buy',
      quantity: 0.5,
      clientOrderId,
    }));

    expect(replies.filter((reply) => reply.statusCode === 201)).toHaveLength(1);
    expect(replies.filter((reply) => reply.statusCode === 200)).toHaveLength(19);
    expect(new Set(replies.map((reply) => reply.order.id)).size).toBe(1);
    expect(replies[0]!.order).toMatchObject({ status: 'filled', clientOrderId });
    expect(await counts(trader.accountId)).toEqual({ orders: 1, fills: 1, ledger: 1 });
    // 0,5 × 60.010,00 = 30.005,00.
    expect(await ledgerMatchesBalance(trader.accountId)).toBe('69995.00');
  });

  it('C2: lo mismo con una orden por monto (D-09)', async () => {
    const trader = await newAccount('QA C2');
    const clientOrderId = randomUUID();
    const replies = await burst(20, trader, () => ({
      symbol: 'BTCUSD',
      side: 'buy',
      amountUsd: 1000,
      clientOrderId,
    }));

    expect(replies.filter((reply) => reply.statusCode === 201)).toHaveLength(1);
    expect(new Set(replies.map((reply) => reply.order.id)).size).toBe(1);
    expect(replies[0]!.order).toMatchObject({ status: 'filled', amountUsd: 1000 });
    expect(await counts(trader.accountId)).toEqual({ orders: 1, fills: 1, ledger: 1 });
    // floor(1000 / 60010, 5 decimales) = 0,01666 BTC; 0,01666 × 60.010 = 999,7666 → 999,77.
    expect(await ledgerMatchesBalance(trader.accountId)).toBe('99000.23');
  });

  it('C3: B usa el clientOrderId de A: B ejecuta su propia orden y nunca recibe la de A', async () => {
    const a = await newAccount('QA C3 A');
    const b = await newAccount('QA C3 B');
    const clientOrderId = randomUUID();
    const payload = { symbol: 'BTCUSD', side: 'buy', quantity: 0.1, clientOrderId };

    const replies = await Promise.all([burst(6, a, () => payload), burst(6, b, () => payload)]);
    const [fromA, fromB] = replies.map((list) => new Set(list.map((reply) => reply.order.id)));

    expect(fromA!.size).toBe(1);
    expect(fromB!.size).toBe(1);
    expect([...fromA!][0]).not.toBe([...fromB!][0]);
    for (const reply of replies[0]!) expect(reply.order.accountId).toBe(a.accountId);
    for (const reply of replies[1]!) expect(reply.order.accountId).toBe(b.accountId);
    for (const account of [a, b]) {
      expect(await counts(account.accountId)).toEqual({ orders: 1, fills: 1, ledger: 1 });
      // 0,1 × 60.010,00 = 6.001,00.
      expect(await ledgerMatchesBalance(account.accountId)).toBe('93999.00');
    }
  });

  it('C4: repetir una orden rechazada devuelve el rechazo aunque ahora sí cabría', async () => {
    const trader = await newAccount('QA C4');
    // 2 BTC a 60.010 = 120.020: no alcanza el saldo de 100.000.
    const payload = { symbol: 'BTCUSD', side: 'buy', quantity: 2, clientOrderId: randomUUID() };
    const first = await send(0, trader, payload);
    expect(first.statusCode).toBe(201);
    expect(first.order).toMatchObject({ status: 'rejected', rejectReason: 'insufficient_funds' });

    // A 40.010 sí cabría (80.020), pero el reintento devuelve el rechazo original.
    ticks.set('BTCUSD', { bid: '40000.00', ask: '40010.00', ts: NOW });
    const replies = await burst(6, trader, () => payload);

    for (const reply of replies) {
      expect(reply.statusCode).toBe(200);
      expect(reply.order).toEqual(first.order);
    }
    expect(await counts(trader.accountId)).toEqual({ orders: 1, fills: 0, ledger: 0 });
    expect(await ledgerMatchesBalance(trader.accountId)).toBe('100000.00');
  });

  it('C5: el mismo clientOrderId con otro cuerpo devuelve la orden original y no ejecuta nada', async () => {
    // Comportamiento documentado (`docs/engine-rules.md`, idempotencia). Riesgo bajo aceptado por
    // el Gerente (2026-12-10): la web genera un id nuevo por envío.
    const trader = await newAccount('QA C5');
    const clientOrderId = randomUUID();
    const first = await send(0, trader, {
      symbol: 'BTCUSD',
      side: 'buy',
      quantity: 0.1,
      clientOrderId,
    });
    expect(first.statusCode).toBe(201);

    const others: OrderPayload[] = [
      { symbol: 'BTCUSD', side: 'buy', quantity: 0.3, clientOrderId },
      { symbol: 'BTCUSD', side: 'sell', quantity: 0.1, clientOrderId },
      { symbol: 'BTCUSD', side: 'buy', amountUsd: 5000, clientOrderId },
      { symbol: 'ETHUSD', side: 'buy', quantity: 1, clientOrderId },
    ];
    for (const [i, payload] of others.entries()) {
      const reply = await send(i, trader, payload);
      expect(reply.statusCode).toBe(200);
      expect(reply.order).toEqual(first.order);
    }
    expect(await counts(trader.accountId)).toEqual({ orders: 1, fills: 1, ledger: 1 });
    expect(await ledgerMatchesBalance(trader.accountId)).toBe('93999.00');
  });

  it('C6: compras y ventas mezcladas en dos instancias nunca dejan saldo ni posición negativos', async () => {
    const trader = await newAccount('QA C6');
    // Cada compra de 0,3 cuesta 18.003,00; cada venta es de 0,2. Empieza con 0,5 BTC.
    expect(
      (await send(0, trader, { symbol: 'BTCUSD', side: 'buy', quantity: 0.5 })).order.status,
    ).toBe('filled');
    const replies = await burst(40, trader, (i) =>
      i % 3 === 0
        ? { symbol: 'BTCUSD', side: 'buy', quantity: 0.3 }
        : { symbol: 'BTCUSD', side: 'sell', quantity: 0.2 },
    );

    for (const { statusCode, order } of replies) {
      expect(statusCode).toBe(201);
      if (order.status === 'rejected') {
        expect(['insufficient_funds', 'insufficient_position']).toContain(order.rejectReason);
      }
    }
    const filledSells = replies.filter(
      ({ order }) => order.side === 'sell' && order.status === 'filled',
    );
    // Hubo ventas ejecutadas y ventas rechazadas: la ráfaga sí cruzó el borde de la posición.
    expect(filledSells.length).toBeGreaterThan(0);
    expect(replies.some(({ order }) => order.rejectReason === 'insufficient_position')).toBe(true);

    const balance = await ledgerMatchesBalance(trader.accountId);
    expect(Number(balance)).toBeGreaterThanOrEqual(0);
    const open = await dbOne.position.findMany({
      where: { accountId: trader.accountId, symbol: 'BTCUSD', closedAt: null },
    });
    expect(open.length).toBeLessThanOrEqual(1);
    // La cantidad abierta es lo comprado menos lo vendido según los fills.
    const fills = await dbOne.fill.findMany({ where: { accountId: trader.accountId } });
    const net = fills.reduce(
      (total, fill) =>
        total + (fill.side === 'buy' ? 1 : -1) * Math.round(Number(fill.quantity) * 10),
      0,
    );
    const openTenths = open.reduce((total, p) => total + Math.round(Number(p.quantity) * 10), 0);
    expect(net).toBeGreaterThanOrEqual(0);
    // Tampoco a mitad de la ráfaga: en el orden de los asientos, ni el saldo ni la posición
    // bajan de cero en ningún momento.
    const ledger = await dbOne.ledgerEntry.findMany({
      where: { accountId: trader.accountId },
      orderBy: { id: 'asc' },
    });
    const fillById = new Map(fills.map((fill) => [fill.id, fill]));
    let running = 0;
    for (const entry of ledger) {
      expect(entry.balanceAfter.isNegative()).toBe(false);
      const fill = entry.fillId ? fillById.get(entry.fillId) : undefined;
      if (!fill) continue;
      running += (fill.side === 'buy' ? 1 : -1) * Math.round(Number(fill.quantity) * 10);
      expect(running).toBeGreaterThanOrEqual(0);
    }
    expect(running).toBe(net);
    expect(openTenths).toBe(net);
    // Cada orden ejecutada tiene exactamente un fill.
    const filledOrders = await dbOne.order.count({
      where: { accountId: trader.accountId, status: 'filled' },
    });
    expect(fills).toHaveLength(filledOrders);
  });

  it('C7: dos cuentas en paralelo: cada saldo cuadra solo con sus propios asientos', async () => {
    const a = await newAccount('QA C7 A');
    const b = await newAccount('QA C7 B');
    // 0,25 BTC = 15.002,50: caben 6 de las 10 compras de cada cuenta.
    const payload = () => ({ symbol: 'BTCUSD', side: 'buy', quantity: 0.25 });
    const [fromA, fromB] = await Promise.all([burst(10, a, payload), burst(10, b, payload)]);

    for (const [account, replies] of [
      [a, fromA],
      [b, fromB],
    ] as const) {
      const filled = replies.filter(({ order }) => order.status === 'filled');
      expect(filled).toHaveLength(6);
      for (const { order } of replies) expect(order.accountId).toBe(account.accountId);
      expect(await counts(account.accountId)).toEqual({ orders: 10, fills: 6, ledger: 6 });
      // 100.000 − 6 × 15.002,50 = 9.985,00.
      expect(await ledgerMatchesBalance(account.accountId)).toBe('9985.00');
    }
  });
});
