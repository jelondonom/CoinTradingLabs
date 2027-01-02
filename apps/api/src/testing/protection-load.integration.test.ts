import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WS_ACCOUNT_PATH } from '@coin/shared';
import { buildApp } from '../app.js';
import { createDb, type Db } from '../db/prisma.js';
import { seedInstruments } from '../db/seed-instruments.js';
import { createAccount } from '../modules/accounts/create-account.js';
import { generateEnrollmentCode } from '../modules/auth/enrollment-code.js';
import { AccountQueue } from '../modules/orders/account-queue.js';
import { InstrumentCache } from '../modules/orders/instrument-cache.js';
import { OrderSlots, orderSlotsFor } from '../modules/orders/order-slots.js';
import { ProtectionWatcher } from '../modules/orders/protection-watcher.js';
import { MemoryTickSource } from '../modules/orders/tick-source.js';
import { MemoryCounterStore } from '../modules/rate-limit/counter-store.js';
import { RateLimiter, TradingRateLimits } from '../modules/rate-limit/rate-limiter.js';
import { MemoryAccountEvents } from '../ws/account-events.js';
import { runProtectionLoad, type LoadOptions } from './protection-load.js';
import { prepareTestDatabase } from './test-database.js';

const databaseUrl = await prepareTestDatabase('coin_api_test_load');

const ACCOUNTS = 5;
const POOL_MAX = 10;
const ORIGIN = 'https://coin-staging.example.org';

/**
 * El script de la carga contra la API de verdad, con su WS, su vigilante y Postgres, y pocas cuentas
 * (Gerente, 2027-01-02): que funcione aquí y no por primera vez en staging. No mide tiempos.
 *
 * Los precios van en memoria: los canales de Redis son los mismos para todas sus bases, y un precio de
 * otra suite que corra a la vez dispararía estas líneas.
 */
describe.skipIf(!databaseUrl)('carga de SL/TP contra la API real', { timeout: 60_000 }, () => {
  let db: Db;
  let app: FastifyInstance;
  let watcher: ProtectionWatcher;
  let feed: NodeJS.Timeout;
  let bid = 3000;
  const ticks = new MemoryTickSource();
  const errors: unknown[] = [];
  const codes = Array.from({ length: ACCOUNTS }, () => generateEnrollmentCode());

  /** Un precio nuevo, como lo hace market-data: queda de último y llega el aviso. */
  function publish(): void {
    const tick = { bid, ask: bid + 0.5, ts: Date.now() };
    ticks.set('ETHUSD', tick);
    watcher.onTick('ETHUSD', tick);
  }

  beforeAll(async () => {
    db = createDb(databaseUrl as string, POOL_MAX);
    await seedInstruments(db);
    const competition = await db.competition.create({
      data: {
        name: 'Carga de SL/TP',
        startsAt: new Date(Date.now() - 60_000),
        endsAt: new Date(Date.now() + 60 * 60 * 1000),
        initialBalance: '100000.00',
      },
    });
    for (const [i, enrollmentCode] of codes.entries()) {
      await createAccount(db, {
        competitionId: competition.id,
        displayName: `Carga ${i + 1}`,
        enrollmentCode,
        now: new Date(),
      });
    }

    // Lo mismo que arma `index.ts`, sin Redis.
    const shared = {
      db,
      ticks,
      queue: new AccountQueue(),
      now: Date.now,
      events: new MemoryAccountEvents(),
      orderSlots: new OrderSlots(orderSlotsFor(POOL_MAX)),
      instruments: new InstrumentCache(db, Date.now),
    };
    watcher = new ProtectionWatcher({
      ...shared,
      log: { error: (details, message) => errors.push({ details, message }) },
    });
    const limiter = new RateLimiter(new MemoryCounterStore(), Date.now, () => {});
    app = await buildApp({
      checks: {},
      trading: {
        ...shared,
        protections: watcher,
        tokenSecret: 'secreto-de-prueba-secreto-de-prueba',
        tokenTtlMs: 60 * 60 * 1000,
        allowedOrigins: [ORIGIN],
        rateLimits: new TradingRateLimits(limiter, {
          loginFailuresPer15Min: 2000,
          loginFailuresPerDevicePer15Min: 10,
          ordersPerMinute: 30,
          ordersPerDay: 1000,
          protectionsPerMinute: 60,
        }),
      },
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    watcher.start();
    publish();
    feed = setInterval(publish, 200);
  }, 60_000);

  afterAll(async () => {
    clearInterval(feed);
    await watcher?.stop();
    await app?.close();
    await db?.$disconnect();
  });

  /** Corre el script; con las líneas de todas puestas, el precio salta a `jumpTo`. */
  function run(jumpTo: number | null, overrides: Partial<LoadOptions> = {}) {
    const { port } = app.server.address() as AddressInfo;
    return runProtectionLoad({
      target: {
        apiUrl: `http://127.0.0.1:${port}`,
        wsUrl: `ws://127.0.0.1:${port}${WS_ACCOUNT_PATH}`,
        origin: ORIGIN,
      },
      codes,
      symbol: 'ETHUSD',
      distancePct: 0.1,
      waitMs: 20_000,
      // Más que un repaso del vigilante: si vendiera dos veces, se vería.
      settleMs: 1_500,
      log: (line) => {
        if (jumpTo === null || !line.startsWith('Listas')) return;
        bid = jumpTo;
        publish();
      },
      ...overrides,
    });
  }

  const openPositions = () => db.position.count({ where: { closedAt: null } });
  const automatic = (trigger: 'stop_loss' | 'take_profit') =>
    db.order.count({ where: { trigger } });

  it('pasa dos veces seguidas, una con cada línea, sin limpiar nada en medio', async () => {
    const down = await run(2990.11);
    expect(down.lines).toContain('Pasa.');
    expect(down.lines).toContain(`Precios de venta: 2990.11 (${ACCOUNTS})`);
    expect(down.ok).toBe(true);

    const up = await run(3010.07);
    expect(up.lines).toContain('Pasa.');
    expect(up.lines).toContain(`Precios de venta: 3010.07 (${ACCOUNTS})`);
    expect(up.ok).toBe(true);

    expect(await automatic('stop_loss')).toBe(ACCOUNTS);
    expect(await automatic('take_profit')).toBe(ACCOUNTS);
    expect(await openPositions()).toBe(0);
    expect(errors).toEqual([]);
  });

  it('si el precio no llega a ninguna línea, lo dice y cierra lo que abrió', async () => {
    await expect(run(null, { waitMs: 300 })).rejects.toThrow('no cruzó ninguna línea');
    expect(await openPositions()).toBe(0);
  });
});
