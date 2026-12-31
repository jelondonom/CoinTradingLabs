import { randomUUID } from 'node:crypto';
import { SESSION_COOKIE_NAME, apiErrorSchema, type PlaceOrderRequest } from '@coin/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { createDb, type Db } from '../../db/prisma.js';
import { seedInstruments } from '../../db/seed-instruments.js';
import { prepareTestDatabase } from '../../testing/test-database.js';
import { createAccount } from '../accounts/create-account.js';
import { generateEnrollmentCode } from '../auth/enrollment-code.js';
import { MemoryCounterStore } from '../rate-limit/counter-store.js';
import { RateLimiter, TradingRateLimits } from '../rate-limit/rate-limiter.js';
import { AccountQueue } from './account-queue.js';
import { InstrumentCache } from './instrument-cache.js';
import { OrderSlots } from './order-slots.js';
import { placeOrder } from './place-order.js';
import { MemoryTickSource } from './tick-source.js';

/**
 * DEF-006 (QA, 2026-12-12): bajo carga, órdenes que respondían 500 porque Prisma no iniciaba la
 * transacción a tiempo (P2028) con el pool agotado. Base propia: estos tests ocupan el pool a
 * propósito y no deben frenar a los demás archivos.
 */
const databaseUrl = await prepareTestDatabase('coin_api_test_load');

const START = 1_800_000_000_000;
const BUY: Omit<PlaceOrderRequest, 'clientOrderId'> = {
  symbol: 'BTCUSD',
  side: 'buy',
  type: 'market',
  quantity: 0.001,
};

describe.skipIf(!databaseUrl)('órdenes con el pool agotado (DEF-006)', () => {
  /** Pool de 2 conexiones: se agota con dos transacciones largas. */
  let db: Db;
  let competitionId: string;
  const now = START;
  const ticks = new MemoryTickSource();

  beforeAll(async () => {
    db = createDb(databaseUrl as string, 2);
    await seedInstruments(db);
    const competition = await db.competition.create({
      data: {
        name: 'Competencia de carga',
        startsAt: new Date(START - 1000),
        endsAt: new Date(START + 60 * 60 * 1000),
        initialBalance: '100000.00',
      },
    });
    competitionId = competition.id;
    ticks.set('BTCUSD', { bid: '60000.00', ask: '60010.00', ts: now });
  });

  afterAll(async () => {
    await db?.$disconnect();
  });

  async function newAccounts(count: number): Promise<Array<{ accountId: string; code: string }>> {
    const accounts = [];
    for (let i = 0; i < count; i += 1) {
      const code = generateEnrollmentCode();
      const { accountId } = await createAccount(db, {
        competitionId,
        displayName: `Carga ${i}`,
        enrollmentCode: code,
        now: new Date(now),
      });
      accounts.push({ accountId, code });
    }
    return accounts;
  }

  /**
   * Hace lenta cada transacción de orden: un trigger de esta base de pruebas espera 0,4 s en cada
   * `INSERT` de `orders`. Con 12 órdenes a la vez y 2 conexiones, la cola por conexión pasa los 2 s
   * que Prisma esperaba por defecto, como en la ráfaga de QA.
   */
  async function slowOrders(on: boolean): Promise<void> {
    if (on) {
      await db.$executeRawUnsafe(
        `CREATE OR REPLACE FUNCTION test_slow_order() RETURNS trigger AS $$
         BEGIN PERFORM pg_sleep(0.4); RETURN NEW; END $$ LANGUAGE plpgsql`,
      );
      await db.$executeRawUnsafe(
        'CREATE TRIGGER test_slow_order BEFORE INSERT ON orders FOR EACH ROW EXECUTE FUNCTION test_slow_order()',
      );
    } else {
      await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS test_slow_order ON orders');
    }
  }

  /** Libro contable igual al saldo en cada cuenta. */
  async function expectLedgerMatchesBalance(accountIds: string[]): Promise<void> {
    for (const accountId of accountIds) {
      const account = await db.account.findUniqueOrThrow({ where: { id: accountId } });
      const sum = await db.ledgerEntry.aggregate({ where: { accountId }, _sum: { amount: true } });
      expect(sum._sum.amount?.toFixed(2)).toBe(account.balance.toFixed(2));
    }
  }

  it('12 órdenes lentas a la vez con 2 conexiones: esperan en la fila y se guardan todas (antes: P2028 → 500)', async () => {
    const accounts = await newAccounts(12);
    const deps = {
      db,
      ticks,
      queue: new AccountQueue(),
      now: () => now,
      orderSlots: new OrderSlots(1),
      instruments: new InstrumentCache(db, () => now),
    };
    await slowOrders(true);
    let results: PromiseSettledResult<unknown>[];
    try {
      results = await Promise.allSettled(
        accounts.map(({ accountId }) =>
          placeOrder(deps, accountId, { ...BUY, clientOrderId: randomUUID() }),
        ),
      );
    } finally {
      await slowOrders(false);
    }

    const failures = results.filter((result) => result.status === 'rejected');
    expect(failures).toEqual([]);
    expect(await db.order.count({ where: { status: 'filled' } })).toBe(accounts.length);
    await expectLedgerMatchesBalance(accounts.map(({ accountId }) => accountId));
  }, 30_000);

  it('una orden que no consigue lugar en la fila a tiempo responde 500 sin guardar nada; el reintento entra', async () => {
    const [account] = await newAccounts(1);
    if (!account) throw new Error('Sin cuenta.');
    const orderSlots = new OrderSlots(1, 300);
    const app = await buildApp({
      checks: {},
      logLevel: 'fatal',
      trading: {
        db,
        ticks,
        queue: new AccountQueue(),
        now: () => now,
        tokenSecret: 'secreto-de-prueba-secreto-de-prueba',
        tokenTtlMs: 60 * 60 * 1000,
        rateLimits: new TradingRateLimits(
          new RateLimiter(
            new MemoryCounterStore(),
            () => now,
            () => {},
          ),
          {
            loginFailuresPer15Min: 100,
            loginFailuresPerDevicePer15Min: 100,
            ordersPerMinute: 100,
            ordersPerDay: 1000,
            protectionsPerMinute: 60,
          },
        ),
        orderSlots,
      },
    });
    try {
      const login = await app.inject({
        method: 'POST',
        url: '/auth/login',
        payload: { code: account.code },
      });
      const cookie = String(login.headers['set-cookie'])
        .split(/,(?=\s*\w+=)/)
        .find((line) => line.trim().startsWith(`${SESSION_COOKIE_NAME}=`))
        ?.split(';')[0]
        ?.trim();
      expect(cookie).toBeDefined();
      const payload = { ...BUY, clientOrderId: randomUUID() };

      // Otra transacción de orden ocupa el único lugar más que la espera máxima (300 ms).
      let release!: () => void;
      const busy = orderSlots.run(
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      );
      const timedOut = await app.inject({
        method: 'POST',
        url: '/orders',
        headers: { cookie: cookie as string },
        payload,
      });
      expect(timedOut.statusCode).toBe(500);
      expect(apiErrorSchema.parse(timedOut.json()).error.code).toBe('internal');
      expect(await db.order.count({ where: { accountId: account.accountId } })).toBe(0);

      release();
      await busy;
      const retried = await app.inject({
        method: 'POST',
        url: '/orders',
        headers: { cookie: cookie as string },
        payload,
      });
      expect(retried.statusCode).toBe(201);
      expect(retried.json()).toMatchObject({
        status: 'filled',
        clientOrderId: payload.clientOrderId,
      });
    } finally {
      await app.close();
    }
  });
});
