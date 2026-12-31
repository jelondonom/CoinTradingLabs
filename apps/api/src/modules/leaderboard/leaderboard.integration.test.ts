import { randomUUID } from 'node:crypto';
import {
  LEADERBOARD_TOP_N,
  SESSION_COOKIE_NAME,
  apiErrorSchema,
  leaderboardResponseSchema,
} from '@coin/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { createDb, type Db } from '../../db/prisma.js';
import { seedInstruments } from '../../db/seed-instruments.js';
import { prepareTestDatabase } from '../../testing/test-database.js';
import { createAccount } from '../accounts/create-account.js';
import { generateEnrollmentCode } from '../auth/enrollment-code.js';
import { AccountQueue } from '../orders/account-queue.js';
import { MemoryTickSource } from '../orders/tick-source.js';
import { MemoryCounterStore } from '../rate-limit/counter-store.js';
import { RateLimiter, TradingRateLimits } from '../rate-limit/rate-limiter.js';
import { LIVE_CACHE_MS } from './leaderboard.js';
import { SNAPSHOT_EXPIRED_MESSAGE, SnapshotScheduler } from './snapshot-scheduler.js';

/** Base propia: las fotos son de solo inserción y no deben mezclarse con otros archivos. */
const databaseUrl = await prepareTestDatabase('coin_api_test_leaderboard');

const START = 1_800_000_000_000;
const MINUTE = 60_000;

const silentLog = { info: () => {}, warn: () => {}, error: () => {} };

describe.skipIf(!databaseUrl)('GET /leaderboard (D-25)', () => {
  let db: Db;
  let app: FastifyInstance;
  let now = START;
  const ticks = new MemoryTickSource();

  beforeAll(async () => {
    db = createDb(databaseUrl as string);
    await seedInstruments(db);
    app = await buildApp({
      checks: {},
      trading: {
        db,
        ticks,
        queue: new AccountQueue(),
        now: () => now,
        tokenSecret: 'secreto-de-prueba-secreto-de-prueba',
        tokenTtlMs: 24 * 60 * MINUTE,
        rateLimits: new TradingRateLimits(
          new RateLimiter(
            new MemoryCounterStore(),
            () => now,
            () => {},
          ),
          {
            loginFailuresPer15Min: 2000,
            loginFailuresPerDevicePer15Min: 100,
            ordersPerMinute: 1000,
            ordersPerDay: 10_000,
            protectionsPerMinute: 60,
          },
        ),
      },
    });
  });

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  /** Cada test arma su propia competencia: el ranking es por competencia. */
  async function newCompetition(
    window: { startsAt: number; endsAt: number; twoDayCutoffAt?: number } = {
      startsAt: START - 1000,
      endsAt: START + 60 * MINUTE,
    },
  ): Promise<string> {
    const competition = await db.competition.create({
      data: {
        name: 'Competencia de ranking',
        startsAt: new Date(window.startsAt),
        endsAt: new Date(window.endsAt),
        twoDayCutoffAt: window.twoDayCutoffAt ? new Date(window.twoDayCutoffAt) : null,
        initialBalance: '100000.00',
      },
    });
    return competition.id;
  }

  async function newTrader(
    competitionId: string,
    displayName: string,
    createdAt = now,
  ): Promise<{ accountId: string; cookie: string }> {
    const code = generateEnrollmentCode();
    const { accountId } = await createAccount(db, {
      competitionId,
      displayName,
      enrollmentCode: code,
      now: new Date(createdAt),
    });
    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { code } });
    expect(login.statusCode).toBe(200);
    const raw = login.headers['set-cookie'];
    const lines = Array.isArray(raw) ? raw : [String(raw)];
    const line = lines.find((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`));
    return { accountId, cookie: (line as string).split(';')[0] as string };
  }

  async function trade(
    trader: { cookie: string },
    side: 'buy' | 'sell',
    quantity: number,
  ): Promise<void> {
    const response = await app.inject({
      method: 'POST',
      url: '/orders',
      headers: { cookie: trader.cookie },
      payload: { clientOrderId: randomUUID(), symbol: 'BTCUSD', side, type: 'market', quantity },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json().status).toBe('filled');
  }

  async function leaderboard(trader: { cookie: string }, cutoff?: string) {
    const response = await app.inject({
      method: 'GET',
      url: cutoff === undefined ? '/leaderboard' : `/leaderboard?cutoff=${cutoff}`,
      headers: { cookie: trader.cookie },
    });
    return response;
  }

  function setBtc(bid: string, ask: string): void {
    ticks.set('BTCUSD', { bid, ask, ts: now });
  }

  it('exige sesión; un corte inválido es 400; sin foto, 404', async () => {
    const competitionId = await newCompetition();
    const trader = await newTrader(competitionId, 'Ana');
    const anonymous = await app.inject({ method: 'GET', url: '/leaderboard' });
    expect(anonymous.statusCode).toBe(401);
    expect(apiErrorSchema.parse(anonymous.json()).error.code).toBe('unauthorized');

    const invalid = await leaderboard(trader, 'weekly');
    expect(invalid.statusCode).toBe(400);
    expect(apiErrorSchema.parse(invalid.json()).error.code).toBe('validation_error');

    for (const cutoff of ['two_day', 'thirty_day']) {
      const missing = await leaderboard(trader, cutoff);
      expect(missing.statusCode).toBe(404);
      expect(apiErrorSchema.parse(missing.json()).error.code).toBe('not_found');
    }
  });

  it('live: retorno, equity al bid y desempate de D-25; cumple el contrato', async () => {
    now = START + MINUTE;
    setBtc('60000.00', '60010.00');
    const competitionId = await newCompetition();
    const winner = await newTrader(competitionId, 'Gana');
    const idle = await newTrader(competitionId, 'Quieto');
    const loser = await newTrader(competitionId, 'Pierde');
    await trade(winner, 'buy', 0.1);
    await trade(loser, 'buy', 0.1);
    await trade(loser, 'sell', 0.1);
    setBtc('70000.00', '70010.00');
    now += LIVE_CACHE_MS;

    const response = await leaderboard(winner);
    expect(response.statusCode).toBe(200);
    const body = leaderboardResponseSchema.parse(response.json());
    expect(body.cutoff).toBe('live');
    expect(body.asOf).toBe(now);
    // Gana: 100000 − 6001.00 + 0.1 × 70000 = 100999.00 → 0,999 %.
    expect(body.rows).toEqual([
      { rank: 1, displayName: 'Gana', returnPct: 0.999, equity: 100999, isMe: true },
      { rank: 2, displayName: 'Quieto', returnPct: 0, equity: 100000, isMe: false },
      // Pierde: compra a 60010, vende a 60000 → −1,00 USD → −0,001 %.
      { rank: 3, displayName: 'Pierde', returnPct: -0.001, equity: 99999, isMe: false },
    ]);
    expect(body.me).toEqual(body.rows[0]);

    const other = leaderboardResponseSchema.parse((await leaderboard(idle, '')).json());
    expect(other.me).toMatchObject({ rank: 2, isMe: true });
    expect(loser.accountId).toBeDefined();
  });

  it('live: se guarda 5 s por competencia', async () => {
    now = START + 2 * MINUTE;
    setBtc('60000.00', '60010.00');
    const competitionId = await newCompetition();
    const trader = await newTrader(competitionId, 'Caché');
    const first = leaderboardResponseSchema.parse((await leaderboard(trader)).json());
    expect(first.me?.returnPct).toBe(0);

    await trade(trader, 'buy', 0.1);
    now += LIVE_CACHE_MS - 1;
    const cached = leaderboardResponseSchema.parse((await leaderboard(trader)).json());
    expect(cached).toEqual(first);

    now += 1;
    const fresh = leaderboardResponseSchema.parse((await leaderboard(trader)).json());
    expect(fresh.asOf).toBe(now);
    // Compró a 60010 y vale al bid 60000: −1,00 USD.
    expect(fresh.me).toMatchObject({ equity: 99999, returnPct: -0.001 });
  });

  it(`live: top ${LEADERBOARD_TOP_N} y la fila propia aunque quede fuera`, async () => {
    now = START + 3 * MINUTE;
    const competitionId = await newCompetition();
    // Todas sin órdenes: empatan en retorno y fills; gana la creada primero (R3).
    const traders = [];
    for (let i = 0; i < LEADERBOARD_TOP_N + 2; i += 1) {
      traders.push(await newTrader(competitionId, `T${i}`, now + i));
    }
    const last = traders.at(-1) as { cookie: string };
    const body = leaderboardResponseSchema.parse((await leaderboard(last)).json());
    expect(body.rows).toHaveLength(LEADERBOARD_TOP_N);
    expect(body.rows.map((row) => row.displayName)).toEqual(
      Array.from({ length: LEADERBOARD_TOP_N }, (_, i) => `T${i}`),
    );
    expect(body.rows.some((row) => row.isMe)).toBe(false);
    expect(body.me).toMatchObject({
      rank: LEADERBOARD_TOP_N + 2,
      displayName: `T${LEADERBOARD_TOP_N + 1}`,
      isMe: true,
    });
    // 52 cuentas con ingreso: con las demás suites en paralelo puede pasar de 5 s.
  }, 30_000);

  it('two_day: foto a la hora del corte, sin lo ejecutado después; no cambia nunca', async () => {
    now = START + 4 * MINUTE;
    setBtc('60000.00', '60010.00');
    const cutoffAt = START + 10 * MINUTE;
    const competitionId = await newCompetition({
      startsAt: START - 1000,
      endsAt: START + 60 * MINUTE,
      twoDayCutoffAt: cutoffAt,
    });
    const early = await newTrader(competitionId, 'Temprano');
    const late = await newTrader(competitionId, 'Tarde');
    await trade(early, 'buy', 0.1);

    // Después del corte: Tarde compra, Temprano vende todo y aparece una cuenta nueva.
    now = cutoffAt + MINUTE;
    setBtc('70000.00', '70010.00');
    await trade(late, 'buy', 0.1);
    await trade(early, 'sell', 0.1);
    const newcomer = await newTrader(competitionId, 'Nueva');

    // El precio que lee la foto (como si fuera el del instante del corte).
    ticks.set('BTCUSD', { bid: '65000.00', ask: '65010.00', ts: cutoffAt });
    let clock = cutoffAt + 1;
    const scheduler = new SnapshotScheduler(
      { db, ticks, now: () => clock, log: silentLog },
      { settleMs: 0 },
    );
    await scheduler.check();
    await scheduler.whenIdle();

    const response = await leaderboard(early, 'two_day');
    expect(response.statusCode).toBe(200);
    const body = leaderboardResponseSchema.parse(response.json());
    expect(body.asOf).toBe(cutoffAt);
    // Temprano a la hora del corte: 100000 − 6001.00 + 0.1 × 65000 = 100499.00.
    expect(body.rows).toEqual([
      { rank: 1, displayName: 'Temprano', returnPct: 0.499, equity: 100499, isMe: true },
      { rank: 2, displayName: 'Tarde', returnPct: 0, equity: 100000, isMe: false },
    ]);
    const newcomerView = leaderboardResponseSchema.parse(
      (await leaderboard(newcomer, 'two_day')).json(),
    );
    expect(newcomerView.me).toBeNull();
    expect(newcomerView.rows).toHaveLength(2);

    const audit = await db.auditLog.findFirstOrThrow({
      where: { action: 'leaderboard.snapshot', entityId: `${competitionId}:two_day` },
    });
    expect(audit.payload).toMatchObject({
      cutoff: 'two_day',
      cutoffAt,
      source: 'backup',
      driftMs: 1,
      accounts: 2,
    });

    // Otra revisión, u otro proceso al arrancar, no toma una segunda foto.
    clock += 10 * MINUTE;
    await scheduler.check();
    const restarted = new SnapshotScheduler(
      { db, ticks, now: () => clock, log: silentLog },
      { settleMs: 0 },
    );
    await restarted.check();
    await restarted.whenIdle();
    expect(await db.leaderboardSnapshot.count({ where: { competitionId } })).toBe(2);
    expect(
      await db.auditLog.count({
        where: { action: 'leaderboard.snapshot', entityId: `${competitionId}:two_day` },
      }),
    ).toBe(1);
    await scheduler.stop();
    await restarted.stop();

    // Solo inserción: ni UPDATE, ni DELETE, ni TRUNCATE.
    await expect(
      db.$executeRaw`UPDATE "leaderboard_snapshots" SET "rank" = 9 WHERE "competition_id" = ${competitionId}::uuid`,
    ).rejects.toThrow(/solo de inserción/);
    await expect(
      db.$executeRaw`DELETE FROM "leaderboard_snapshots" WHERE "competition_id" = ${competitionId}::uuid`,
    ).rejects.toThrow(/solo de inserción/);
    await expect(db.$executeRaw`TRUNCATE "leaderboard_snapshots" CASCADE`).rejects.toThrow(
      /solo de inserción/,
    );
  });

  it('el temporizador dispara en el instante del corte y lee los ticks con menos de 1 s de desfase', async () => {
    const realNow = Date.now();
    // Margen para que la revisión termine antes del corte aun en un CI lento.
    const cutoffAt = realNow + 2000;
    const competitionId = await newCompetition({
      startsAt: realNow - 60 * MINUTE,
      endsAt: realNow + 60 * MINUTE,
      twoDayCutoffAt: cutoffAt,
    });
    await newTrader(competitionId, 'Reloj', realNow - MINUTE);
    ticks.set('BTCUSD', { bid: '60000.00', ask: '60010.00', ts: realNow });
    const scheduler = new SnapshotScheduler(
      { db, ticks, now: () => Date.now(), log: silentLog },
      { settleMs: 0 },
    );
    try {
      await scheduler.check();
      expect(scheduler.armedCount).toBe(1);
      await expect
        .poll(() => db.leaderboardSnapshot.count({ where: { competitionId } }), {
          timeout: 15_000,
          interval: 50,
        })
        .toBe(1);
      const audit = await db.auditLog.findFirstOrThrow({
        where: { action: 'leaderboard.snapshot', entityId: `${competitionId}:two_day` },
      });
      const payload = audit.payload as { source: string; driftMs: number; ticksReadAt: number };
      expect(payload.source).toBe('timer');
      expect(payload.driftMs).toBeGreaterThanOrEqual(0);
      expect(payload.driftMs).toBeLessThan(1000);
      expect(payload.ticksReadAt).toBeGreaterThanOrEqual(cutoffAt);
    } finally {
      await scheduler.stop();
    }
  }, 30_000);

  it('si la fecha del corte cambia con el temporizador armado, se vuelve a programar', async () => {
    const realNow = Date.now();
    const competitionId = await newCompetition({
      startsAt: realNow - 60 * MINUTE,
      endsAt: realNow + 60 * MINUTE,
      twoDayCutoffAt: realNow + 2000,
    });
    await newTrader(competitionId, 'Movido', realNow - MINUTE);
    ticks.set('BTCUSD', { bid: '60000.00', ask: '60010.00', ts: realNow });
    const scheduler = new SnapshotScheduler(
      { db, ticks, now: () => Date.now(), log: silentLog },
      { settleMs: 0 },
    );
    try {
      await scheduler.check();
      expect(scheduler.armedCount).toBe(1);
      const moved = new Date(realNow + 4000);
      await db.competition.update({
        where: { id: competitionId },
        data: { twoDayCutoffAt: moved },
      });
      await scheduler.check();
      expect(scheduler.armedCount).toBe(1);
      await expect
        .poll(() => db.leaderboardSnapshot.count({ where: { competitionId } }), {
          timeout: 15_000,
          interval: 50,
        })
        .toBe(1);
      const snapshot = await db.leaderboardSnapshot.findFirstOrThrow({ where: { competitionId } });
      expect(snapshot.takenAt).toEqual(moved);
    } finally {
      await scheduler.stop();
    }
  }, 30_000);

  it('el respaldo no toma una foto vencida hace más de 15 min: deja el error y decide el Gerente', async () => {
    const realNow = Date.now();
    const competitionId = await newCompetition({
      startsAt: realNow - 120 * MINUTE,
      endsAt: realNow + 60 * MINUTE,
      twoDayCutoffAt: realNow - 16 * MINUTE,
    });
    await newTrader(competitionId, 'Vencida', realNow - 119 * MINUTE);
    const errors: { details: object; message: string }[] = [];
    const log = {
      ...silentLog,
      error: (details: object, message: string) => errors.push({ details, message }),
    };
    const scheduler = new SnapshotScheduler(
      { db, ticks, now: () => realNow, log },
      { settleMs: 0 },
    );
    await scheduler.check();
    await scheduler.check();
    await scheduler.whenIdle();
    await scheduler.stop();

    expect(await db.leaderboardSnapshot.count({ where: { competitionId } })).toBe(0);
    const expired = errors.filter((entry) => entry.message === SNAPSHOT_EXPIRED_MESSAGE);
    // Una vez por arranque, aunque la revisión se repita.
    expect(expired).toEqual([
      {
        message: 'ranking: foto de corte vencida, no se toma sin orden del Gerente',
        details: {
          alert: 'leaderboard_snapshot_expired',
          competitionId,
          cutoff: 'two_day',
          cutoffAt: new Date(realNow - 16 * MINUTE).toISOString(),
          lateMinutes: 16,
        },
      },
    ]);

    // A los 14 min todavía la toma.
    const inTime = await newCompetition({
      startsAt: realNow - 120 * MINUTE,
      endsAt: realNow + 60 * MINUTE,
      twoDayCutoffAt: realNow - 14 * MINUTE,
    });
    await newTrader(inTime, 'A tiempo', realNow - 119 * MINUTE);
    const late = new SnapshotScheduler(
      { db, ticks, now: () => realNow, log: silentLog },
      { settleMs: 0 },
    );
    await late.check();
    await late.whenIdle();
    await late.stop();
    expect(await db.leaderboardSnapshot.count({ where: { competitionId: inTime } })).toBe(1);
  }, 30_000);

  it('al detenerse a mitad de la espera no guarda nada: la foto queda para el respaldo', async () => {
    const realNow = Date.now();
    const cutoffAt = realNow - 1000;
    const competitionId = await newCompetition({
      startsAt: realNow - 60 * MINUTE,
      endsAt: realNow + 60 * MINUTE,
      twoDayCutoffAt: cutoffAt,
    });
    await newTrader(competitionId, 'Pausa', realNow - MINUTE);
    const scheduler = new SnapshotScheduler(
      { db, ticks, now: () => Date.now(), log: silentLog },
      { settleMs: 60_000 },
    );
    await scheduler.check();
    await scheduler.stop();
    expect(await db.leaderboardSnapshot.count({ where: { competitionId } })).toBe(0);
  });
});
