import { randomUUID } from 'node:crypto';
import {
  SESSION_COOKIE_NAME,
  apiErrorSchema,
  closePositionPath,
  positionProtectionPath,
  positionSchema,
  staleAfterMs,
  type AccountServerMessage,
} from '@coin/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { createDb, type Db } from '../../db/prisma.js';
import { seedInstruments } from '../../db/seed-instruments.js';
import { prepareTestDatabase } from '../../testing/test-database.js';
import { MemoryAccountEvents } from '../../ws/account-events.js';
import { createAccount } from '../accounts/create-account.js';
import { generateEnrollmentCode } from '../auth/enrollment-code.js';
import type { TradingDeps } from '../deps.js';
import { MemoryCounterStore } from '../rate-limit/counter-store.js';
import { RateLimiter, TradingRateLimits } from '../rate-limit/rate-limiter.js';
import { AccountQueue } from './account-queue.js';
import { setProtection } from './set-protection.js';
import { MemoryTickSource } from './tick-source.js';

const databaseUrl = await prepareTestDatabase('coin_api_test_protection');

const START = 1_800_000_000_000;
type Trader = { accountId: string; headers: { cookie: string } };
type Lines = { stopLoss: number | null; takeProfit: number | null };

describe.skipIf(!databaseUrl)('PUT /positions/:id/protection (D-42)', { timeout: 30_000 }, () => {
  let db: Db;
  let app: FastifyInstance;
  let competitionId: string;
  let now = START;
  const ticks = new MemoryTickSource();
  const events = new MemoryAccountEvents();

  beforeAll(async () => {
    db = createDb(databaseUrl as string);
    await seedInstruments(db);
    const competition = await db.competition.create({
      data: {
        name: 'Protección',
        startsAt: new Date(START - 1000),
        endsAt: new Date(START + 60 * 60 * 1000),
        initialBalance: '100000.00',
      },
    });
    competitionId = competition.id;
    const limiter = new RateLimiter(
      new MemoryCounterStore(),
      () => now,
      () => {},
    );
    app = await buildApp({
      checks: {},
      trading: {
        db,
        ticks,
        events,
        queue: new AccountQueue(),
        now: () => now,
        tokenSecret: 'secreto-de-prueba-secreto-de-prueba',
        tokenTtlMs: 60 * 60 * 1000,
        rateLimits: new TradingRateLimits(limiter, {
          loginFailuresPer15Min: 1000,
          loginFailuresPerDevicePer15Min: 1000,
          ordersPerMinute: 3,
          ordersPerDay: 1000,
          protectionsPerMinute: 10,
        }),
      },
    });
  });

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  beforeEach(() => {
    now += 1000;
    setBtc('60000.00', '60010.00');
  });

  function setBtc(bid: string, ask: string, ts = now): void {
    ticks.set('BTCUSD', { bid, ask, ts });
  }

  async function newTrader(): Promise<Trader> {
    const enrollmentCode = generateEnrollmentCode();
    const { accountId } = await createAccount(db, {
      competitionId,
      displayName: 'Trader',
      enrollmentCode,
      now: new Date(now),
    });
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { code: enrollmentCode },
    });
    const cookie = login.cookies.find((item) => item.name === SESSION_COOKIE_NAME);
    return { accountId, headers: { cookie: `${SESSION_COOKIE_NAME}=${cookie?.value}` } };
  }

  function trade(trader: Trader, side: 'buy' | 'sell', quantity: number) {
    return app.inject({
      method: 'POST',
      url: '/orders',
      headers: trader.headers,
      payload: { clientOrderId: randomUUID(), symbol: 'BTCUSD', side, type: 'market', quantity },
    });
  }

  /** Cuenta con 0,1 BTC abiertos. */
  async function newPosition(): Promise<{ trader: Trader; positionId: string }> {
    const trader = await newTrader();
    expect((await trade(trader, 'buy', 0.1)).json().status).toBe('filled');
    const position = await db.position.findFirstOrThrow({ where: { accountId: trader.accountId } });
    return { trader, positionId: position.id };
  }

  function put(trader: Trader, positionId: string, payload: Lines | Record<string, unknown>) {
    return app.inject({
      method: 'PUT',
      url: positionProtectionPath(positionId),
      headers: trader.headers,
      payload,
    });
  }

  async function savedLines(positionId: string): Promise<(string | null)[]> {
    const row = await db.position.findUniqueOrThrow({ where: { id: positionId } });
    return [row.stopLoss?.toFixed(2) ?? null, row.takeProfit?.toFixed(2) ?? null];
  }

  const audits = (positionId: string) =>
    db.auditLog.findMany({
      where: { action: 'position.protection_set', entityId: positionId },
      orderBy: { id: 'asc' },
    });

  it('pone, mueve y quita las líneas; cuenta, listas y auditoría las muestran; no mueve dinero', async () => {
    const { trader, positionId } = await newPosition();
    const first = await put(trader, positionId, { stopLoss: 58000.5, takeProfit: 65000 });
    expect(first.statusCode).toBe(200);
    const position = positionSchema.parse(first.json());
    expect(position).toMatchObject({ id: positionId, stopLoss: 58000.5, takeProfit: 65000 });
    for (const url of ['/account', '/positions']) {
      const read = await app.inject({ method: 'GET', url, headers: trader.headers });
      expect(read.json().positions, url).toEqual([position]);
    }

    now += 1000;
    setBtc('60100.00', '60110.00');
    expect(
      (await put(trader, positionId, { stopLoss: 59000, takeProfit: null })).json(),
    ).toMatchObject({ stopLoss: 59000, takeProfit: null, updatedAt: now });
    expect(await savedLines(positionId)).toEqual(['59000.00', null]);

    const rows = await audits(positionId);
    const account = await db.account.findUniqueOrThrow({ where: { id: trader.accountId } });
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      accountId: trader.accountId,
      actor: account.userId,
      entityType: 'position',
      payload: {
        symbol: 'BTCUSD',
        before: { stopLoss: '58000.5', takeProfit: '65000' },
        after: { stopLoss: '59000', takeProfit: null },
        tick: { bid: '60100', ask: '60110', ts: now },
      },
    });
    expect(account.balance.toFixed(2)).toBe('93999.00');
    expect(await db.order.count({ where: { accountId: trader.accountId } })).toBe(1);
    expect(await db.ledgerEntry.count({ where: { accountId: trader.accountId } })).toBe(2);
  });

  it('repetir las mismas líneas responde 200 sin escribir ni avisar', async () => {
    const { trader, positionId } = await newPosition();
    const received: AccountServerMessage[] = [];
    const stop = events.subscribe(trader.accountId, (message) => received.push(message));
    const lines = { stopLoss: 58000, takeProfit: 65000 };
    const first = await put(trader, positionId, lines);
    now += 1000;
    const again = await put(trader, positionId, lines);
    stop();
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(first.json());
    expect(await audits(positionId)).toHaveLength(1);
    expect(received).toEqual([{ type: 'position.update', data: first.json() }]);
  });

  it('422 invalid_protection: cruzada, al revés, con decimales de más o fuera de la columna', async () => {
    const { trader, positionId } = await newPosition();
    await put(trader, positionId, { stopLoss: 58000, takeProfit: null });
    const received: AccountServerMessage[] = [];
    const stop = events.subscribe(trader.accountId, (message) => received.push(message));
    for (const lines of [
      { stopLoss: 60000, takeProfit: null },
      { stopLoss: null, takeProfit: 60000 },
      { stopLoss: 58000, takeProfit: 57000 },
      { stopLoss: 58000.123, takeProfit: null },
      { stopLoss: null, takeProfit: 1e12 },
      { stopLoss: null, takeProfit: 1e300 },
    ]) {
      const response = await put(trader, positionId, lines);
      expect(response.statusCode, JSON.stringify(lines)).toBe(422);
      expect(apiErrorSchema.parse(response.json()).error.code).toBe('invalid_protection');
    }
    stop();
    expect(await savedLines(positionId)).toEqual(['58000.00', null]);
    expect(await audits(positionId)).toHaveLength(1);
    expect(received).toEqual([]);
  });

  it('sin precio vigente no se pone ni se mueve una línea, pero sí se quita', async () => {
    const { trader, positionId } = await newPosition();
    await put(trader, positionId, { stopLoss: 58000, takeProfit: 65000 });

    setBtc('60000.00', '60010.00', now - staleAfterMs('BTCUSD') - 1);
    const stale = await put(trader, positionId, { stopLoss: 58500, takeProfit: 65000 });
    expect([stale.statusCode, stale.json().error.code]).toEqual([422, 'stale_price']);
    ticks.set('BTCUSD', null);
    const missing = await put(trader, positionId, { stopLoss: 58500, takeProfit: 65000 });
    expect([missing.statusCode, missing.json().error.code]).toEqual([422, 'no_price']);

    expect((await put(trader, positionId, { stopLoss: 58000, takeProfit: null })).statusCode).toBe(
      200,
    );
    expect((await put(trader, positionId, { stopLoss: null, takeProfit: null })).statusCode).toBe(
      200,
    );
    expect(await savedLines(positionId)).toEqual([null, null]);
    expect((await audits(positionId)).at(-1)?.payload).toMatchObject({ tick: null });
  });

  it('posición ajena, cerrada o inexistente: el mismo 404 (D-27)', async () => {
    const owner = await newPosition();
    const other = await newPosition();
    const closed = await app.inject({
      method: 'POST',
      url: closePositionPath(other.positionId),
      headers: other.trader.headers,
      payload: { clientOrderId: randomUUID() },
    });
    expect(closed.statusCode).toBe(201);
    const lines = { stopLoss: 58000, takeProfit: null };
    const responses = [
      await put(other.trader, owner.positionId, lines),
      await put(other.trader, other.positionId, lines),
      await put(other.trader, randomUUID(), lines),
    ];
    for (const response of responses) {
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual(responses[0]?.json());
    }
    expect(await savedLines(owner.positionId)).toEqual([null, null]);
  });

  it('400 con un id o un cuerpo fuera de contrato; 401 sin sesión', async () => {
    const { trader, positionId } = await newPosition();
    const lines = { stopLoss: null, takeProfit: null };
    const bad = [
      await put(trader, 'abc', lines),
      await put(trader, positionId, {}),
      await put(trader, positionId, { stopLoss: 58000 }),
      await put(trader, positionId, { stopLoss: 0, takeProfit: null }),
      await put(trader, positionId, { stopLoss: '58000', takeProfit: null }),
    ];
    for (const response of bad) {
      expect(response.statusCode).toBe(400);
      expect(apiErrorSchema.parse(response.json()).error.code).toBe('validation_error');
    }
    const url = positionProtectionPath(positionId);
    expect((await app.inject({ method: 'PUT', url, payload: lines })).statusCode).toBe(401);
  });

  it('comprar más o vender una parte conserva las líneas; otra posición nace sin ellas', async () => {
    const { trader, positionId } = await newPosition();
    await put(trader, positionId, { stopLoss: 58000, takeProfit: 65000 });
    await trade(trader, 'buy', 0.1);
    const sold = await trade(trader, 'sell', 0.05);
    expect(sold.json()).toMatchObject({ status: 'filled', trigger: null, triggerPrice: null });
    expect(await savedLines(positionId)).toEqual(['58000.00', '65000.00']);

    now += 60_000;
    setBtc('60000.00', '60010.00');
    expect((await trade(trader, 'sell', 0.15)).json().status).toBe('filled');
    await trade(trader, 'buy', 0.1);
    const read = await app.inject({ method: 'GET', url: '/positions', headers: trader.headers });
    expect(read.json().positions).toMatchObject([{ stopLoss: null, takeProfit: null }]);
    expect(read.json().positions[0].id).not.toBe(positionId);
  });

  it('su límite es aparte: agotarlo no frena las órdenes ni al revés', async () => {
    const { trader, positionId } = await newPosition();
    // La compra gastó una de las 3 órdenes del minuto; 10 cambios de línea no gastan ninguna.
    for (let i = 0; i < 10; i += 1) {
      const response = await put(trader, positionId, { stopLoss: 58000 + i, takeProfit: null });
      expect(response.statusCode).toBe(200);
    }
    const blocked = await put(trader, positionId, { stopLoss: 59000, takeProfit: null });
    expect([blocked.statusCode, blocked.json().error.code]).toEqual([429, 'rate_limited']);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(await savedLines(positionId)).toEqual(['58009.00', null]);
    expect((await trade(trader, 'buy', 0.001)).statusCode).toBe(201);
    expect((await trade(trader, 'buy', 0.001)).statusCode).toBe(201);
    expect((await trade(trader, 'buy', 0.001)).statusCode).toBe(429);
  });

  it('si otro proceso está cerrando la posición, el cambio espera y da 404 sin guardar nada', async () => {
    const { trader, positionId } = await newPosition();
    // Otra cola, como si fuera otro proceso: aquí solo protege el bloqueo de la cuenta.
    const deps: Pick<TradingDeps, 'db' | 'ticks' | 'queue' | 'now'> = {
      db,
      ticks,
      queue: new AccountQueue(),
      now: () => now,
    };
    let change: Promise<unknown> = Promise.resolve();
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT 1 FROM "accounts" WHERE "id" = ${trader.accountId}::uuid FOR UPDATE`;
      change = setProtection(deps, trader.accountId, {
        positionId,
        stopLoss: 58000,
        takeProfit: null,
      }).catch((error: unknown) => error);
      // Tiempo de sobra para que el cambio lea la posición abierta y llegue al bloqueo.
      await new Promise((resolve) => setTimeout(resolve, 500));
      await tx.position.update({
        where: { id: positionId },
        data: { quantity: '0', costBasis: '0', closedAt: new Date(now) },
      });
    });
    expect(await change).toMatchObject({ code: 'not_found' });
    expect(await savedLines(positionId)).toEqual([null, null]);
    expect(await audits(positionId)).toEqual([]);
  });

  it('la base tampoco admite líneas al revés, en 0, ni un disparo incompleto', async () => {
    const { positionId, trader } = await newPosition();
    const lines = (stopLoss: string | null, takeProfit: string | null) =>
      db.position.update({ where: { id: positionId }, data: { stopLoss, takeProfit } });
    await expect(lines('65000', '58000')).rejects.toThrow(/positions_protection_valid/);
    await expect(lines('58000', '58000')).rejects.toThrow(/positions_protection_valid/);
    await expect(lines('0', null)).rejects.toThrow(/positions_protection_valid/);
    await expect(lines(null, '-1')).rejects.toThrow(/positions_protection_valid/);
    await expect(lines('58000', null)).resolves.toBeDefined();

    const insert = (data: { side: 'buy' | 'sell'; trigger?: 'stop_loss'; triggerPrice?: string }) =>
      db.order.create({
        data: { accountId: trader.accountId, symbol: 'BTCUSD', quantity: '0.1', ...data },
      });
    await expect(insert({ side: 'sell', trigger: 'stop_loss' })).rejects.toThrow(/orders_trigger/);
    await expect(insert({ side: 'sell', triggerPrice: '1' })).rejects.toThrow(/orders_trigger/);
    await expect(insert({ side: 'buy', trigger: 'stop_loss', triggerPrice: '1' })).rejects.toThrow(
      /orders_trigger/,
    );
    await expect(
      insert({ side: 'sell', trigger: 'stop_loss', triggerPrice: '58000' }),
    ).resolves.toMatchObject({ trigger: 'stop_loss' });
  });
});
