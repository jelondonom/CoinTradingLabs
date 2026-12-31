import { randomUUID } from 'node:crypto';
import {
  accountResponseSchema,
  accountSchema,
  apiErrorSchema,
  closePositionPath,
  orderSchema,
  ordersResponseSchema,
  positionSchema,
  positionsResponseSchema,
  SESSION_COOKIE_NAME,
  staleAfterMs,
} from '@coin/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_CACHE_CONTROL, buildApp } from '../app.js';
import { createDb, type Db } from '../db/prisma.js';
import { seedInstruments } from '../db/seed-instruments.js';
import { prepareTestDatabase } from '../testing/test-database.js';
import { createAccount } from './accounts/create-account.js';
import { generateEnrollmentCode } from './auth/enrollment-code.js';
import { AccountQueue } from './orders/account-queue.js';
import { MemoryTickSource } from './orders/tick-source.js';
import { MemoryCounterStore } from './rate-limit/counter-store.js';
import { RateLimiter, TradingRateLimits, type RateLimitConfig } from './rate-limit/rate-limiter.js';

/**
 * Tests de integración contra Postgres real, en una base propia (`coin_api_test`) que se recrea
 * en cada corrida: no tocan los datos de desarrollo. En el CI siempre corren (Postgres y Redis
 * en `ci.yml` desde el PR #14); en local hace falta `pnpm infra:up`.
 */
const databaseUrl = await prepareTestDatabase('coin_api_test');

/** 2027-01-15 08:00 UTC: inicio exacto de una ventana de un minuto y de una de 15 minutos. */
const START = 1_800_000_000_000;
const SECRET = 'secreto-de-prueba-secreto-de-prueba';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Límites con su propio almacén en memoria y el reloj del test. */
function rateLimits(now: () => number, config: RateLimitConfig): TradingRateLimits {
  return new TradingRateLimits(new RateLimiter(new MemoryCounterStore(), now, () => {}), config);
}

/** Cabecera de sesión: la cookie `coin_session` que puso el login (D-04). */
type Session = { cookie: string };

/** Valor de la cookie `name` en las cabeceras `Set-Cookie` de una respuesta, si viene. */
function setCookieOf(response: { headers: Record<string, unknown> }, name: string): string | null {
  const raw = response.headers['set-cookie'];
  const lines = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const line = lines.find((value: string) => value.startsWith(`${name}=`));
  return line ? (line as string) : null;
}

function sessionOf(response: { headers: Record<string, unknown> }): Session {
  const line = setCookieOf(response, SESSION_COOKIE_NAME);
  if (!line) throw new Error('El login no puso la cookie de sesión.');
  return { cookie: line.split(';')[0] as string };
}

describe.skipIf(!databaseUrl)('trading contra Postgres', () => {
  let db: Db;
  let app: FastifyInstance;
  let competitionId: string;
  let now = START;
  const ticks = new MemoryTickSource();

  beforeAll(async () => {
    db = createDb(databaseUrl as string);
    await seedInstruments(db);
    const competition = await db.competition.create({
      data: {
        name: 'Competencia de prueba',
        startsAt: new Date(START - 1000),
        endsAt: new Date(START + 60 * 60 * 1000),
        initialBalance: '100000.00',
      },
    });
    competitionId = competition.id;
    app = await buildApp({
      checks: {},
      trading: {
        db,
        ticks,
        queue: new AccountQueue(),
        now: () => now,
        tokenSecret: SECRET,
        tokenTtlMs: 60 * 60 * 1000,
        // Los números propuestos de D-13: los demás tests nunca deben toparse con ellos.
        rateLimits: rateLimits(() => now, {
          loginFailuresPer15Min: 2000,
          loginFailuresPerDevicePer15Min: 10,
          ordersPerMinute: 30,
          ordersPerDay: 1000,
          protectionsPerMinute: 60,
        }),
      },
    });
  });

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  /** Cuenta nueva con sesión iniciada. Cada test usa la suya. */
  async function newTrader(): Promise<{ accountId: string; headers: Session }> {
    const enrollmentCode = generateEnrollmentCode();
    const { accountId } = await createAccount(db, {
      competitionId,
      displayName: 'Trader de prueba',
      enrollmentCode,
      now: new Date(now),
    });
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { code: enrollmentCode.toLowerCase() },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json().accountId).toBe(accountId);
    return { accountId, headers: sessionOf(login) };
  }

  function setBtc(bid: string, ask: string, ts = now): void {
    ticks.set('BTCUSD', { bid, ask, ts });
  }

  /** Contrato v2: `clientOrderId` es obligatorio; si el caso no trae uno, se genera. */
  function order(headers: Session | { authorization: string }, payload: Record<string, unknown>) {
    return app.inject({
      method: 'POST',
      url: '/orders',
      headers,
      payload: { clientOrderId: randomUUID(), ...payload },
    });
  }

  /** Invariante 1: la suma del libro contable es el saldo de la cuenta. */
  async function expectLedgerMatchesBalance(accountId: string): Promise<string> {
    const account = await db.account.findUniqueOrThrow({ where: { id: accountId } });
    const sum = await db.ledgerEntry.aggregate({ where: { accountId }, _sum: { amount: true } });
    expect(sum._sum.amount?.toFixed(2)).toBe(account.balance.toFixed(2));
    return account.balance.toFixed(2);
  }

  it('login: rechaza un código desconocido y un cuerpo inválido', async () => {
    const wrong = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { code: 'ZZZZZ-ZZZZZ' },
    });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().error.code).toBe('unauthorized');

    const invalid = await app.inject({ method: 'POST', url: '/auth/login', payload: {} });
    expect(invalid.statusCode).toBe(400);
    expect(apiErrorSchema.parse(invalid.json()).error.code).toBe('validation_error');
  });

  it('DEF-004: el código se recorta antes de medirlo (loginRequestSchema del contrato)', async () => {
    const enrollmentCode = generateEnrollmentCode();
    await createAccount(db, {
      competitionId,
      displayName: 'Trader de prueba',
      enrollmentCode,
      now: new Date(now),
    });
    // 71 caracteres con los espacios: sin recortar pasaría el máximo de 64.
    const padded = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { code: `${' '.repeat(30)}${enrollmentCode}${' '.repeat(30)}` },
    });
    expect(padded.statusCode).toBe(200);
    // Recortado queda en 2 caracteres: no llega a la base.
    const short = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { code: '  ab  ' },
    });
    expect(short.statusCode).toBe(400);
    expect(apiErrorSchema.parse(short.json()).error.code).toBe('validation_error');
  });

  it('DEF-007: las rutas con cookie mandan private, no-store, bien, con 401 y con el 404 del ranking', async () => {
    const trader = await newTrader();
    setBtc('60000.00', '60010.00');
    const responses = {
      'GET /account': await app.inject({ method: 'GET', url: '/account', headers: trader.headers }),
      'GET /orders': await app.inject({ method: 'GET', url: '/orders', headers: trader.headers }),
      'POST /orders': await order(trader.headers, {
        symbol: 'BTCUSD',
        side: 'buy',
        type: 'market',
        amountUsd: 100,
      }),
      'GET /leaderboard live': await app.inject({
        method: 'GET',
        url: '/leaderboard?cutoff=live',
        headers: trader.headers,
      }),
      'GET /leaderboard two_day (404)': await app.inject({
        method: 'GET',
        url: '/leaderboard?cutoff=two_day',
        headers: trader.headers,
      }),
      'GET /account sin cookie (401)': await app.inject({ method: 'GET', url: '/account' }),
      'POST /auth/login inválido (401)': await app.inject({
        method: 'POST',
        url: '/auth/login',
        payload: { code: 'XXXXX-XXXXX' },
      }),
    };
    const statuses = Object.fromEntries(
      Object.entries(responses).map(([name, response]) => [name, response.statusCode]),
    );
    expect(statuses).toEqual({
      'GET /account': 200,
      'GET /orders': 200,
      'POST /orders': 201,
      'GET /leaderboard live': 200,
      'GET /leaderboard two_day (404)': 404,
      'GET /account sin cookie (401)': 401,
      'POST /auth/login inválido (401)': 401,
    });
    for (const [name, response] of Object.entries(responses)) {
      expect(response.headers['cache-control'], name).toBe(API_CACHE_CONTROL);
    }
  });

  it('exige sesión en /orders y /account', async () => {
    const payload = { symbol: 'BTCUSD', side: 'buy', type: 'market', quantity: 0.1 };
    expect((await app.inject({ method: 'POST', url: '/orders', payload })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/account' })).statusCode).toBe(401);
    const forged = { authorization: 'Bearer abc.def' };
    expect((await order(forged, payload)).statusCode).toBe(401);
    expect((await order({ cookie: `${SESSION_COOKIE_NAME}=abc.def` }, payload)).statusCode).toBe(
      401,
    );
  });

  it('sesión por cookie (D-04): atributos de coin_session y coin_device, sin token en el cuerpo', async () => {
    const enrollmentCode = generateEnrollmentCode();
    await createAccount(db, {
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
    expect(login.statusCode).toBe(200);
    expect(Object.keys(login.json()).sort()).toEqual(['accountId', 'expiresAt']);

    const session = setCookieOf(login, SESSION_COOKIE_NAME) ?? '';
    expect(session).toMatch(/HttpOnly/);
    expect(session).toMatch(/SameSite=Strict/);
    expect(session).toMatch(/Path=\//);
    expect(session).toMatch(/Max-Age=3600/);
    expect(session).not.toMatch(/Secure/); // sin secureCookies: desarrollo local por http

    const device = setCookieOf(login, 'coin_device') ?? '';
    expect(device).toMatch(/^coin_device=[A-Za-z0-9_-]{22};/);
    expect(device).toMatch(/HttpOnly/);
    expect(device).toMatch(/SameSite=Lax/);
    expect(device).toMatch(/Max-Age=7776000/); // 90 días (G-C)

    // Un login fallido sin cookie de dispositivo también la recibe.
    const failed = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { code: 'XXXXX-XXXXX' },
    });
    expect(failed.statusCode).toBe(401);
    expect(setCookieOf(failed, 'coin_device')).not.toBeNull();
  });

  it('C1: con cookie válida decide la cookie; un Bearer solo, aunque sea válido, da 401', async () => {
    const trader = await newTrader();
    const token = trader.headers.cookie.slice(`${SESSION_COOKIE_NAME}=`.length);
    const account = (headers: Record<string, string>) =>
      app.inject({ method: 'GET', url: '/account', headers });
    expect(
      (await account({ ...trader.headers, authorization: `Bearer ${token}` })).statusCode,
    ).toBe(200);
    expect((await account({ ...trader.headers, authorization: 'Bearer basura' })).statusCode).toBe(
      200,
    );
    expect((await account({ authorization: `Bearer ${token}` })).statusCode).toBe(401);
  });

  it('logout: 204, borra la cookie y la misma cookie da 401 después (G2)', async () => {
    const trader = await newTrader();
    const account = () => app.inject({ method: 'GET', url: '/account', headers: trader.headers });
    expect((await account()).statusCode).toBe(200);

    const logout = await app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: trader.headers,
    });
    expect(logout.statusCode).toBe(204);
    expect(setCookieOf(logout, SESSION_COOKIE_NAME)).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/);
    expect((await account()).statusCode).toBe(401);
    // Sin sesión también responde 204.
    expect((await app.inject({ method: 'POST', url: '/auth/logout' })).statusCode).toBe(204);
  });

  it('G-B en la ruta (D-27): un solo warn cuando la IP pasa del 50 % de su techo de fallos', async () => {
    const lines: string[] = [];
    const logged = await buildApp({
      checks: {},
      logLevel: 'warn',
      logStream: { write: (line) => void lines.push(line) },
      trading: {
        db,
        ticks,
        queue: new AccountQueue(),
        now: () => now,
        tokenSecret: SECRET,
        tokenTtlMs: 60 * 60 * 1000,
        // Techo de 4 fallos por IP: el 50 % se pasa en el tercero.
        rateLimits: rateLimits(() => now, {
          loginFailuresPer15Min: 4,
          loginFailuresPerDevicePer15Min: 10,
          ordersPerMinute: 30,
          ordersPerDay: 1000,
          protectionsPerMinute: 60,
        }),
      },
    });
    try {
      const warnings = () =>
        lines
          .map((line) => JSON.parse(line) as { level: number; msg: string; ip?: string })
          .filter((entry) => entry.msg.includes('50 % de su techo'));
      const fail = () =>
        logged.inject({ method: 'POST', url: '/auth/login', payload: { code: 'XXXXX-XXXXX' } });

      expect((await fail()).statusCode).toBe(401);
      expect((await fail()).statusCode).toBe(401);
      expect(warnings()).toEqual([]);
      expect((await fail()).statusCode).toBe(401);
      expect((await fail()).statusCode).toBe(401);
      expect(warnings()).toHaveLength(1);
      expect(warnings()[0]).toMatchObject({ level: 40, ip: '127.0.0.1' });
    } finally {
      await logged.close();
    }
  });

  it('con secureCookies, coin_session y coin_device llevan Secure (una sola condición)', async () => {
    const secure = await buildApp({
      checks: {},
      trading: {
        db,
        ticks,
        queue: new AccountQueue(),
        now: () => now,
        tokenSecret: SECRET,
        tokenTtlMs: 60 * 60 * 1000,
        secureCookies: true,
        rateLimits: rateLimits(() => now, {
          loginFailuresPer15Min: 2000,
          loginFailuresPerDevicePer15Min: 10,
          ordersPerMinute: 30,
          ordersPerDay: 1000,
          protectionsPerMinute: 60,
        }),
      },
    });
    try {
      const enrollmentCode = generateEnrollmentCode();
      await createAccount(db, {
        competitionId,
        displayName: 'Trader',
        enrollmentCode,
        now: new Date(now),
      });
      const login = await secure.inject({
        method: 'POST',
        url: '/auth/login',
        payload: { code: enrollmentCode },
      });
      expect(setCookieOf(login, SESSION_COOKIE_NAME)).toMatch(/Secure/);
      expect(setCookieOf(login, 'coin_device')).toMatch(/Secure/);
    } finally {
      await secure.close();
    }
  });

  it('una cuenta nueva nace con 100.000 USD desde el libro contable', async () => {
    const trader = await newTrader();
    expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('100000.00');

    const view = await app.inject({ method: 'GET', url: '/account', headers: trader.headers });
    const account = accountSchema.parse(view.json().account);
    expect(account.balance).toBe(100000);
    expect(account.equity).toBe(100000);
    expect(view.json().positions).toEqual([]);
  });

  it('ejemplo completo: compra al ask, venta parcial al bid, P&L y equity', async () => {
    const trader = await newTrader();
    setBtc('60000.00', '60010.00');

    const buy = await order(trader.headers, {
      symbol: 'BTCUSD',
      side: 'buy',
      type: 'market',
      quantity: 0.5,
      clientOrderId: randomUUID(),
      // El cliente no decide el precio: este campo se ignora.
      price: 1,
    });
    expect(buy.statusCode).toBe(201);
    const bought = orderSchema.parse(buy.json());
    expect(bought.status).toBe('filled');
    expect(bought.filledPrice).toBe(60010);
    expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('69995.00');

    setBtc('62000.00', '62010.00');
    const sell = await order(trader.headers, {
      symbol: 'BTCUSD',
      side: 'sell',
      type: 'market',
      quantity: 0.2,
      clientOrderId: randomUUID(),
    });
    expect(sell.statusCode).toBe(201);
    expect(orderSchema.parse(sell.json()).filledPrice).toBe(62000);
    expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('82395.00');

    const view = await app.inject({ method: 'GET', url: '/account', headers: trader.headers });
    const account = accountSchema.parse(view.json().account);
    const [position] = (view.json().positions as unknown[]).map((item) =>
      positionSchema.parse(item),
    );
    expect(account.balance).toBe(82395);
    expect(account.equity).toBe(100995);
    expect(position).toMatchObject({
      symbol: 'BTCUSD',
      side: 'long',
      quantity: 0.3,
      avgEntryPrice: 60010,
      marketPrice: 62000,
      unrealizedPnl: 597,
      realizedPnl: 398,
    });

    // La ejecución es auditable: guarda el tick usado y deja rastro en audit_log.
    const fills = await db.fill.findMany({
      where: { accountId: trader.accountId },
      orderBy: { createdAt: 'asc' },
    });
    expect(fills.map((fill) => fill.notional.toFixed(2))).toEqual(['30005.00', '12400.00']);
    expect(fills[1]?.realizedPnl.toFixed(2)).toBe('398.00');
    expect(fills[1]?.tickBid.toFixed(2)).toBe('62000.00');
    const audit = await db.auditLog.findMany({
      where: { accountId: trader.accountId },
      orderBy: { id: 'asc' },
    });
    expect(audit.map((row) => row.action)).toEqual([
      'account.created',
      'order.filled',
      'order.filled',
    ]);
  });

  it('venta total: cierra la posición y deja de aparecer en la cuenta', async () => {
    const trader = await newTrader();
    setBtc('60000.00', '60010.00');
    await order(trader.headers, { symbol: 'BTCUSD', side: 'buy', type: 'market', quantity: 0.5 });
    const sell = await order(trader.headers, {
      symbol: 'BTCUSD',
      side: 'sell',
      type: 'market',
      quantity: 0.5,
    });
    expect(sell.json().status).toBe('filled');

    // Compró a 60.010 y vendió a 60.000: pierde el spread, 5,00.
    expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('99995.00');
    const closed = await db.position.findFirstOrThrow({ where: { accountId: trader.accountId } });
    expect(closed.closedAt).not.toBeNull();
    expect(closed.quantity.toFixed(2)).toBe('0.00');
    expect(closed.costBasis.toFixed(2)).toBe('0.00');
    expect(closed.realizedPnl.toFixed(2)).toBe('-5.00');

    const view = await app.inject({ method: 'GET', url: '/account', headers: trader.headers });
    expect(view.json().positions).toEqual([]);

    // Puede volver a abrir una posición en el mismo símbolo.
    const again = await order(trader.headers, {
      symbol: 'BTCUSD',
      side: 'buy',
      type: 'market',
      quantity: 0.1,
    });
    expect(again.json().status).toBe('filled');
    expect(await db.position.count({ where: { accountId: trader.accountId } })).toBe(2);
  });

  /** `GET /account` validado con `accountResponseSchema` (contrato v2). */
  async function accountView(headers: Session) {
    const response = await app.inject({ method: 'GET', url: '/account', headers });
    expect(response.statusCode).toBe(200);
    return accountResponseSchema.parse(response.json());
  }

  /** Invariante 4, al centavo: `equity − initialBalance = realizedPnl + unrealizedPnl`. */
  function expectPnlInvariant(account: {
    equity: number;
    initialBalance: number;
    realizedPnl: number;
    unrealizedPnl: number;
  }): void {
    const cents = (value: number) => Math.round(value * 100);
    expect(cents(account.equity) - cents(account.initialBalance)).toBe(
      cents(account.realizedPnl) + cents(account.unrealizedPnl),
    );
  }

  it('GET /account v2: accountResponseSchema e invariante de P&L al centavo', async () => {
    const trader = await newTrader();
    const fresh = await accountView(trader.headers);
    expect(fresh.account).toMatchObject({ equity: 100000, realizedPnl: 0, unrealizedPnl: 0 });
    expectPnlInvariant(fresh.account);

    // Compra: 0,123 × 60.010,37 = 7.381,27551 → 7.381,28 (hacia arriba, D-01).
    setBtc('60005.55', '60010.37');
    await order(trader.headers, { symbol: 'BTCUSD', side: 'buy', type: 'market', quantity: 0.123 });
    const bought = await accountView(trader.headers);
    // Valor: 0,123 × 60.005,55 = 7.380,68265 → 7.380,68; no realizado −0,60.
    expect(bought.account).toMatchObject({
      balance: 92618.72,
      equity: 99999.4,
      realizedPnl: 0,
      unrealizedPnl: -0.6,
    });
    expectPnlInvariant(bought.account);

    // Venta parcial: 0,05 × 61.234,56 = 3.061,728 → 3.061,72 (hacia abajo). Costo liberado:
    // 7.381,28 × 0,05 / 0,123 = 3.000,5203 → 3.000,52. Realizado 61,20.
    setBtc('61234.56', '61240.00');
    await order(trader.headers, { symbol: 'BTCUSD', side: 'sell', type: 'market', quantity: 0.05 });
    const partial = await accountView(trader.headers);
    // Quedan 0,073 con costo 4.380,76. Valor: 0,073 × 61.234,56 = 4.470,12288 → 4.470,12.
    expect(partial.account).toMatchObject({
      balance: 95680.44,
      equity: 100150.56,
      realizedPnl: 61.2,
      unrealizedPnl: 89.36,
    });
    expect(partial.positions).toHaveLength(1);
    expectPnlInvariant(partial.account);

    // Cierre: 0,073 × 61.000,00 = 4.453,00; realizado de este fill 72,24. La posición cerrada
    // sigue contando en `realizedPnl`.
    setBtc('61000.00', '61005.00');
    await order(trader.headers, {
      symbol: 'BTCUSD',
      side: 'sell',
      type: 'market',
      quantity: 0.073,
    });
    const closed = await accountView(trader.headers);
    expect(closed.positions).toEqual([]);
    expect(closed.account).toMatchObject({
      balance: 100133.44,
      equity: 100133.44,
      realizedPnl: 133.44,
      unrealizedPnl: 0,
    });
    expectPnlInvariant(closed.account);
  });

  it('GET /account v2: una posición sin tick se valora a su precio de entrada', async () => {
    const trader = await newTrader();
    ticks.set('LTCUSD', { bid: '79.90', ask: '80.00', ts: now });
    await order(trader.headers, { symbol: 'LTCUSD', side: 'buy', type: 'market', quantity: 1 });
    ticks.set('LTCUSD', null);

    const view = await accountView(trader.headers);
    expect(view.positions[0]).toMatchObject({
      symbol: 'LTCUSD',
      marketPrice: 80,
      unrealizedPnl: 0,
    });
    expect(view.account).toMatchObject({ equity: 100000, unrealizedPnl: 0, realizedPnl: 0 });
    expectPnlInvariant(view.account);
  });

  it('rechazos: no mueven dinero y quedan guardados con su motivo', async () => {
    const trader = await newTrader();
    const base = { symbol: 'BTCUSD', type: 'market' };

    // Precio obsoleto: `stale_price` sale tal cual (contrato v2) y la base guarda lo mismo.
    setBtc('60000.00', '60010.00', now - staleAfterMs('BTCUSD') - 1);
    const stale = await order(trader.headers, { ...base, side: 'buy', quantity: 0.1 });
    expect(stale.statusCode).toBe(201);
    expect(orderSchema.parse(stale.json())).toMatchObject({
      status: 'rejected',
      rejectReason: 'stale_price',
      filledPrice: null,
    });
    const stored = await db.order.findUniqueOrThrow({ where: { id: stale.json().id } });
    expect(stored.rejectReason).toBe('stale_price');

    ticks.set('BTCUSD', null);
    const noPrice = await order(trader.headers, { ...base, side: 'buy', quantity: 0.1 });
    expect(noPrice.json().rejectReason).toBe('no_price');

    setBtc('60000.00', '60010.00');
    const tooBig = await order(trader.headers, { ...base, side: 'buy', quantity: 2 });
    expect(tooBig.json().rejectReason).toBe('insufficient_funds');
    const noPosition = await order(trader.headers, { ...base, side: 'sell', quantity: 0.1 });
    expect(noPosition.json().rejectReason).toBe('insufficient_position');
    const tooPrecise = await order(trader.headers, { ...base, side: 'buy', quantity: 0.000001 });
    expect(tooPrecise.json().rejectReason).toBe('invalid_quantity');

    // Fuera de la ventana de la competencia.
    const previous = now;
    now = START + 2 * 60 * 60 * 1000;
    const loginAgain = await newTrader();
    setBtc('60000.00', '60010.00');
    const closed = await order(loginAgain.headers, { ...base, side: 'buy', quantity: 0.1 });
    expect(closed.json().rejectReason).toBe('market_closed');
    now = previous;

    expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('100000.00');
    expect(await db.fill.count({ where: { accountId: trader.accountId } })).toBe(0);
    expect(
      await db.auditLog.count({ where: { accountId: trader.accountId, action: 'order.rejected' } }),
    ).toBe(5);
  });

  it('umbral obsoleto por símbolo desde @coin/shared (D-11)', async () => {
    const trader = await newTrader();
    // EURUSD recibe ticks con menos frecuencia que BTCUSD y por eso aguanta más sin precio nuevo.
    // Si los dos umbrales se igualan, este caso deja de probar algo.
    expect(staleAfterMs('EURUSD')).toBeGreaterThan(staleAfterMs('BTCUSD'));
    const setEur = (ts: number) => ticks.set('EURUSD', { bid: '1.0840', ask: '1.0850', ts });
    const storedReason = async (id: string) =>
      (await db.order.findUniqueOrThrow({ where: { id } })).rejectReason;
    const buy = (symbol: string, quantity: number) =>
      order(trader.headers, { symbol, side: 'buy', type: 'market', quantity });

    // El mismo tick, viejo para BTCUSD y vigente para EURUSD: así lo muestra market-data.
    const age = staleAfterMs('BTCUSD') + 1;
    setBtc('60000.00', '60010.00', now - age);
    setEur(now - age);
    expect(await storedReason((await buy('BTCUSD', 0.1)).json().id)).toBe('stale_price');
    expect((await buy('EURUSD', 100)).json().status).toBe('filled');

    // Pasado su propio umbral, EURUSD también es obsoleto.
    setEur(now - staleAfterMs('EURUSD') - 1);
    expect(await storedReason((await buy('EURUSD', 100)).json().id)).toBe('stale_price');

    // Solo la compra vigente movió dinero: 100 × 1,0850 = 108,50.
    expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('99891.50');
    setBtc('60000.00', '60010.00');
    ticks.set('EURUSD', null);
  });

  it('rechaza con 400 un cuerpo fuera de contrato', async () => {
    const trader = await newTrader();
    const cases = [
      { symbol: 'DOGEUSD', side: 'buy', type: 'market', quantity: 1 },
      { symbol: 'BTCUSD', side: 'buy', type: 'limit', quantity: 1 },
      { symbol: 'BTCUSD', side: 'buy', type: 'market', quantity: -1 },
      { symbol: 'BTCUSD', side: 'buy', type: 'market', quantity: '1' },
    ];
    for (const payload of cases) {
      const response = await order(trader.headers, payload);
      expect(response.statusCode).toBe(400);
      expect(apiErrorSchema.parse(response.json()).error.code).toBe('validation_error');
    }
    expect(await db.order.count({ where: { accountId: trader.accountId } })).toBe(0);
  });

  it('idempotencia: repetir el clientOrderId no ejecuta dos veces', async () => {
    const trader = await newTrader();
    setBtc('60000.00', '60010.00');
    const payload = {
      symbol: 'BTCUSD',
      side: 'buy',
      type: 'market',
      quantity: 0.5,
      clientOrderId: randomUUID(),
    };

    const first = await order(trader.headers, payload);
    // El precio cambia, pero el reintento devuelve la orden original.
    setBtc('70000.00', '70010.00');
    const second = await order(trader.headers, payload);
    const burst = await Promise.all(
      Array.from({ length: 5 }, () => order(trader.headers, payload)),
    );

    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual(first.json());
    for (const response of burst) expect(response.json().id).toBe(first.json().id);
    expect(await db.fill.count({ where: { accountId: trader.accountId } })).toBe(1);
    expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('69995.00');
  });

  it('concurrencia: órdenes simultáneas nunca dejan el saldo en negativo', async () => {
    const trader = await newTrader();
    setBtc('60000.00', '60010.00');
    // Cada compra cuesta 30.005,00: solo caben tres en 100.000,00.
    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        order(trader.headers, { symbol: 'BTCUSD', side: 'buy', type: 'market', quantity: 0.5 }),
      ),
    );
    const statuses = responses.map((response) => response.json().status as string);

    expect(statuses.filter((status) => status === 'filled')).toHaveLength(3);
    expect(statuses.filter((status) => status === 'rejected')).toHaveLength(7);
    expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('9985.00');
    const position = await db.position.findFirstOrThrow({ where: { accountId: trader.accountId } });
    expect(position.quantity.toFixed(1)).toBe('1.5');
    expect(position.costBasis.toFixed(2)).toBe('90015.00');
  });

  it('el bloqueo de la cuenta protege aunque haya dos procesos (dos colas)', async () => {
    const trader = await newTrader();
    setBtc('60000.00', '60010.00');
    const deps = () => ({
      db,
      ticks,
      queue: new AccountQueue(),
      now: () => now,
    });
    const { placeOrder } = await import('./orders/place-order.js');
    const request = { symbol: 'BTCUSD', side: 'buy', type: 'market', quantity: 0.9 } as const;

    // 0,9 BTC cuestan 54.009,00: solo cabe una.
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        placeOrder(deps(), trader.accountId, { ...request, clientOrderId: randomUUID() }),
      ),
    );

    expect(results.filter((result) => result.order.status === 'filled')).toHaveLength(1);
    expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('45991.00');
  });

  it('ledger_entries y audit_log no admiten UPDATE ni DELETE', async () => {
    const trader = await newTrader();
    await expect(
      db.ledgerEntry.updateMany({ where: { accountId: trader.accountId }, data: { amount: '1' } }),
    ).rejects.toThrow(/solo de inserción/);
    await expect(
      db.ledgerEntry.deleteMany({ where: { accountId: trader.accountId } }),
    ).rejects.toThrow(/solo de inserción/);
    await expect(
      db.auditLog.deleteMany({ where: { accountId: trader.accountId } }),
    ).rejects.toThrow(/solo de inserción/);
    await expect(db.$executeRawUnsafe('TRUNCATE "audit_log"')).rejects.toThrow(/solo de inserción/);
    expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('100000.00');
  });

  it('DEF-003: una cantidad que no cabe en la columna responde 422, sin orden, y queda auditada', async () => {
    const trader = await newTrader();
    setBtc('60000.00', '60010.00');
    // JSON escrito tal cual, para que la cantidad llegue con su notación (por ejemplo `1e-30`).
    const raw = (quantity: string) =>
      app.inject({
        method: 'POST',
        url: '/orders',
        headers: { ...trader.headers, 'content-type': 'application/json' },
        payload: `{"symbol":"BTCUSD","side":"buy","type":"market","quantity":${quantity},"clientOrderId":"${randomUUID()}"}`,
      });

    for (const quantity of ['1e-30', '4e-9', '1e20', '1e21']) {
      const response = await raw(quantity);
      expect(response.statusCode, quantity).toBe(422);
      expect(response.json().error.code).toBe('invalid_quantity');
    }
    expect(await db.order.count({ where: { accountId: trader.accountId } })).toBe(0);
    expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('100000.00');

    const refused = await db.auditLog.findMany({
      where: { accountId: trader.accountId, action: 'order.refused' },
      orderBy: { id: 'asc' },
    });
    expect(refused.every((entry) => entry.entityType === 'order_request')).toBe(true);
    expect(refused.map((entry) => (entry.payload as { quantity: string }).quantity)).toEqual([
      '1e-30',
      '4e-9',
      '100000000000000000000',
      '1e+21',
    ]);

    // 1e19 sí cabe: llega al motor, que la rechaza por saldo y la guarda como siempre.
    const fits = await raw('1e19');
    expect(fits.statusCode).toBe(201);
    expect(fits.json()).toMatchObject({ status: 'rejected', rejectReason: 'insufficient_funds' });
  });

  describe('orden por monto (D-09)', () => {
    async function rowOf(orderId: string) {
      return db.order.findUniqueOrThrow({ where: { id: orderId }, include: { fill: true } });
    }

    it('compra y venta por monto: cantidad con floor al ask y al bid, y amountUsd guardado', async () => {
      const trader = await newTrader();
      setBtc('60000.00', '60010.00');

      // 1.000 / 60.010 = 0,0166638… → 0,01666 (BTCUSD, 5 decimales). Paga 999,7666 → 999,77.
      const buy = await order(trader.headers, {
        symbol: 'BTCUSD',
        side: 'buy',
        type: 'market',
        amountUsd: 1000,
      });
      expect(buy.statusCode).toBe(201);
      expect(orderSchema.parse(buy.json())).toMatchObject({
        status: 'filled',
        quantity: 0.01666,
        amountUsd: 1000,
        filledPrice: 60010,
      });
      const bought = await rowOf(buy.json().id);
      expect(bought.amountUsd?.toFixed()).toBe('1000');
      expect(bought.fill?.notional.toFixed(2)).toBe('999.77');
      expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('99000.23');
      const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: buy.json().id } });
      expect(audit.payload).toMatchObject({ amountUsd: '1000', quantity: '0.01666' });

      // 500 / 60.000 = 0,0083333… → 0,00833. Recibe 499,80.
      const sell = await order(trader.headers, {
        symbol: 'BTCUSD',
        side: 'sell',
        type: 'market',
        amountUsd: 500,
      });
      expect(sell.statusCode).toBe(201);
      expect(sell.json()).toMatchObject({ status: 'filled', quantity: 0.00833, amountUsd: 500 });
      expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('99500.03');

      // Quedan 0,00833 BTC (~499,80 USD): vender 1.000 USD no se recorta (T2).
      const tooMuch = await order(trader.headers, {
        symbol: 'BTCUSD',
        side: 'sell',
        type: 'market',
        amountUsd: 1000,
      });
      expect(tooMuch.json()).toMatchObject({
        status: 'rejected',
        rejectReason: 'insufficient_position',
        quantity: 0.01666,
        amountUsd: 1000,
      });

      // La orden por cantidad sigue igual y guarda amountUsd null.
      const byQuantity = await order(trader.headers, {
        symbol: 'BTCUSD',
        side: 'buy',
        type: 'market',
        quantity: 0.001,
      });
      expect(byQuantity.json()).toMatchObject({ status: 'filled', amountUsd: null });
      expect((await rowOf(byQuantity.json().id)).amountUsd).toBeNull();
    });

    it('rechazos con cantidad 0 que cumplen el CHECK: sin precio (A3) y monto bajo una unidad', async () => {
      const trader = await newTrader();
      ticks.set('SOLUSD', null);
      const noPrice = await order(trader.headers, {
        symbol: 'SOLUSD',
        side: 'buy',
        type: 'market',
        amountUsd: 100,
      });
      expect(noPrice.statusCode).toBe(201);
      expect(orderSchema.parse(noPrice.json())).toMatchObject({
        status: 'rejected',
        rejectReason: 'no_price',
        quantity: 0,
        amountUsd: 100,
      });
      expect((await rowOf(noPrice.json().id)).quantity.toFixed()).toBe('0');

      // XRPUSD va en unidades enteras: 15 / 20 = 0,75 → 0, antes que below_minimum.
      ticks.set('XRPUSD', { bid: '19.99', ask: '20.00', ts: now });
      const belowUnit = await order(trader.headers, {
        symbol: 'XRPUSD',
        side: 'buy',
        type: 'market',
        amountUsd: 15,
      });
      expect(belowUnit.json()).toMatchObject({
        status: 'rejected',
        rejectReason: 'invalid_quantity',
        quantity: 0,
        amountUsd: 15,
      });

      // 30 USD sí alcanzan: 30 / 20 = 1,5 → 1 XRP por 20 USD, que pasa el mínimo y se ejecuta.
      const oneUnit = await order(trader.headers, {
        symbol: 'XRPUSD',
        side: 'buy',
        type: 'market',
        amountUsd: 30,
      });
      expect(oneUnit.json()).toMatchObject({ status: 'filled', quantity: 1, amountUsd: 30 });
      expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('99980.00');
    });

    it('la base solo admite cantidad 0 en una orden rechazada con amountUsd', async () => {
      const trader = await newTrader();
      const base = {
        accountId: trader.accountId,
        symbol: 'BTCUSD',
        side: 'buy' as const,
        quantity: '0',
      };
      await expect(
        db.order.create({ data: { ...base, status: 'rejected', rejectReason: 'no_price' } }),
      ).rejects.toThrow();
      await expect(
        db.order.create({ data: { ...base, status: 'filled', amountUsd: '100' } }),
      ).rejects.toThrow();
      await expect(
        db.order.create({
          data: { ...base, quantity: '1', status: 'rejected', amountUsd: '0' },
        }),
      ).rejects.toThrow();
      await expect(
        db.order.create({
          data: { ...base, status: 'rejected', rejectReason: 'no_price', amountUsd: '100' },
        }),
      ).resolves.toMatchObject({ amountUsd: expect.anything() });
    });

    it('repetir el clientOrderId de una orden por monto no ejecuta dos veces', async () => {
      const trader = await newTrader();
      setBtc('60000.00', '60010.00');
      const payload = {
        clientOrderId: randomUUID(),
        symbol: 'BTCUSD',
        side: 'buy',
        type: 'market',
        amountUsd: 1000,
      };
      const first = await order(trader.headers, payload);
      const again = await order(trader.headers, payload);
      expect(first.statusCode).toBe(201);
      expect(again.statusCode).toBe(200);
      expect(again.json()).toEqual(first.json());
      expect(await db.fill.count({ where: { accountId: trader.accountId } })).toBe(1);
      expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('99000.23');
    });

    it('A4: un monto que no cabe en la columna responde 422, sin orden, y queda auditado', async () => {
      const trader = await newTrader();
      setBtc('60000.00', '60010.00');
      for (const amountUsd of [1e20, 10.123456789]) {
        const clientOrderId = randomUUID();
        const response = await order(trader.headers, {
          clientOrderId,
          symbol: 'BTCUSD',
          side: 'buy',
          type: 'market',
          amountUsd,
        });
        expect(response.statusCode, String(amountUsd)).toBe(422);
        expect(apiErrorSchema.parse(response.json()).error.code).toBe('invalid_quantity');
        const audit = await db.auditLog.findFirstOrThrow({
          where: { entityId: clientOrderId, action: 'order.refused' },
        });
        expect(audit.payload).toMatchObject({ amountUsd: String(amountUsd) });
        expect(audit.payload).not.toHaveProperty('quantity');
      }
      expect(await db.order.count({ where: { accountId: trader.accountId } })).toBe(0);
    });

    it('una cantidad calculada que no cabe en orders.quantity se guarda como invalid_quantity con 0', async () => {
      const trader = await newTrader();
      // 9e19 / 0,285 ≈ 3,2e20 TRX: más de los 20 dígitos enteros de la columna.
      ticks.set('TRXUSD', { bid: '0.2849', ask: '0.2850', ts: now });
      const response = await order(trader.headers, {
        symbol: 'TRXUSD',
        side: 'buy',
        type: 'market',
        amountUsd: 9e19,
      });
      expect(response.statusCode).toBe(201);
      expect(response.json()).toMatchObject({
        status: 'rejected',
        rejectReason: 'invalid_quantity',
        quantity: 0,
        amountUsd: 9e19,
      });
    });
  });

  describe('POST /positions/:id/close (tarea 8)', () => {
    function close(headers: Session, positionId: string, clientOrderId: string = randomUUID()) {
      return app.inject({
        method: 'POST',
        url: closePositionPath(positionId),
        headers,
        payload: { clientOrderId },
      });
    }

    /** Compra y devuelve el id de la posición abierta del símbolo. */
    async function openPosition(trader: { accountId: string; headers: Session }, quantity = 0.1) {
      const buy = await order(trader.headers, {
        symbol: 'BTCUSD',
        side: 'buy',
        type: 'market',
        quantity,
      });
      expect(buy.json().status).toBe('filled');
      const position = await db.position.findFirstOrThrow({
        where: { accountId: trader.accountId, symbol: 'BTCUSD', closedAt: null },
      });
      return position.id;
    }

    it('cierra toda la posición al bid, el libro cuadra y la auditoría dice de dónde vino', async () => {
      const trader = await newTrader();
      setBtc('60000.00', '60010.00');
      // Compra 0,1 × 60.010 = 6.001,00. Cierre 0,1 × 61.000 = 6.100,00; realizado 99,00.
      const positionId = await openPosition(trader);
      setBtc('61000.00', '61005.00');

      const response = await close(trader.headers, positionId);
      expect(response.statusCode).toBe(201);
      expect(orderSchema.parse(response.json())).toMatchObject({
        status: 'filled',
        side: 'sell',
        symbol: 'BTCUSD',
        quantity: 0.1,
        filledPrice: 61000,
        amountUsd: null,
      });
      expect((await accountView(trader.headers)).positions).toEqual([]);
      const closed = await db.position.findUniqueOrThrow({ where: { id: positionId } });
      expect(closed.closedAt).not.toBeNull();
      expect(closed.realizedPnl.toFixed(2)).toBe('99.00');
      expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('100099.00');
      const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: response.json().id } });
      expect(audit.payload).toMatchObject({ source: 'close_position', positionId });
    });

    it('cierra una posición que vale menos de 10 USD (D-31)', async () => {
      const trader = await newTrader();
      setBtc('60000.00', '60010.00');
      // 0,0002 BTC: comprarlos cuesta 12,01; con el bid en 40.000 valen 8,00.
      const positionId = await openPosition(trader, 0.0002);
      setBtc('40000.00', '40010.00');
      const response = await close(trader.headers, positionId);
      expect(response.json()).toMatchObject({ status: 'filled', quantity: 0.0002 });
      expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('99995.99');
    });

    it('repetir el clientOrderId devuelve la orden original con 200, aunque la posición ya no exista (C1)', async () => {
      const trader = await newTrader();
      setBtc('60000.00', '60010.00');
      const positionId = await openPosition(trader);
      const clientOrderId = randomUUID();
      const first = await close(trader.headers, positionId, clientOrderId);
      const again = await close(trader.headers, positionId, clientOrderId);
      expect(first.statusCode).toBe(201);
      expect(again.statusCode).toBe(200);
      expect(again.json()).toEqual(first.json());
      expect(await db.fill.count({ where: { accountId: trader.accountId } })).toBe(2);

      // Un clientOrderId que usó una orden de POST /orders devuelve esa orden (C1).
      const used = randomUUID();
      const buy = await order(trader.headers, {
        clientOrderId: used,
        symbol: 'BTCUSD',
        side: 'buy',
        type: 'market',
        quantity: 0.1,
      });
      const reused = await close(trader.headers, randomUUID(), used);
      expect(reused.statusCode).toBe(200);
      expect(reused.json()).toEqual(buy.json());
    });

    it('posición ajena, ya cerrada o inexistente: el mismo 404, sin revelar cuál es (D-27)', async () => {
      const owner = await newTrader();
      const other = await newTrader();
      setBtc('60000.00', '60010.00');
      const openId = await openPosition(owner);
      const closedId = await openPosition(other);
      expect((await close(other.headers, closedId)).statusCode).toBe(201);

      const responses = [
        await close(other.headers, openId),
        await close(other.headers, closedId),
        await close(other.headers, randomUUID()),
      ];
      for (const response of responses) {
        expect(response.statusCode).toBe(404);
        expect(response.json()).toEqual(responses[0]?.json());
        expect(apiErrorSchema.parse(response.json()).error.code).toBe('not_found');
      }
      // La posición del dueño sigue abierta y sin órdenes de la otra cuenta.
      expect((await accountView(owner.headers)).positions).toHaveLength(1);
    });

    it('id que no es UUID o cuerpo fuera de contrato → 400; sin sesión → 401', async () => {
      const trader = await newTrader();
      const notUuid = await app.inject({
        method: 'POST',
        url: '/positions/abc/close',
        headers: trader.headers,
        payload: { clientOrderId: randomUUID() },
      });
      expect(notUuid.statusCode).toBe(400);
      expect(apiErrorSchema.parse(notUuid.json()).error.code).toBe('validation_error');
      for (const payload of [{}, { clientOrderId: 'abc' }]) {
        const response = await app.inject({
          method: 'POST',
          url: closePositionPath(randomUUID()),
          headers: trader.headers,
          payload,
        });
        expect(response.statusCode).toBe(400);
      }
      const anonymous = await app.inject({
        method: 'POST',
        url: closePositionPath(randomUUID()),
        payload: { clientOrderId: randomUUID() },
      });
      expect(anonymous.statusCode).toBe(401);
    });

    it('con el tick obsoleto queda una orden rechazada y la posición sigue abierta', async () => {
      const trader = await newTrader();
      setBtc('60000.00', '60010.00');
      const positionId = await openPosition(trader);
      setBtc('61000.00', '61005.00', now - staleAfterMs('BTCUSD') - 1);
      const response = await close(trader.headers, positionId);
      expect(response.statusCode).toBe(201);
      expect(response.json()).toMatchObject({
        status: 'rejected',
        rejectReason: 'stale_price',
        quantity: 0.1,
      });
      expect((await accountView(trader.headers)).positions.map((item) => item.id)).toEqual([
        positionId,
      ]);
      const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: response.json().id } });
      expect(audit.payload).toMatchObject({ source: 'close_position', positionId });
    });

    it('dos cierres a la vez: uno se ejecuta y el otro da 404, también con dos procesos', async () => {
      const trader = await newTrader();
      setBtc('60000.00', '60010.00');
      const positionId = await openPosition(trader);
      const both = await Promise.all([
        close(trader.headers, positionId),
        close(trader.headers, positionId),
      ]);
      expect(both.map((response) => response.statusCode).sort()).toEqual([201, 404]);

      // Dos colas: las dos leen la posición abierta; el bloqueo de la cuenta deja pasar solo una.
      const second = await openPosition(trader);
      const { closePosition } = await import('./orders/place-order.js');
      const deps = () => ({ db, ticks, queue: new AccountQueue(), now: () => now });
      const results = await Promise.allSettled(
        Array.from({ length: 3 }, () =>
          closePosition(deps(), trader.accountId, {
            positionId: second,
            clientOrderId: randomUUID(),
          }),
        ),
      );
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      for (const result of results) {
        if (result.status === 'rejected') {
          expect(result.reason).toMatchObject({ code: 'not_found' });
        }
      }
      expect(await db.fill.count({ where: { accountId: trader.accountId, side: 'sell' } })).toBe(2);
      expect(await expectLedgerMatchesBalance(trader.accountId)).toBe('99998.00');
    });
  });

  describe('listas: GET /orders y GET /positions (contrato 2.1)', () => {
    type Seeded = { id: string; createdAt: Date };

    /**
     * Órdenes rechazadas escritas directo en la base, con fechas elegidas: así se arman páginas
     * grandes y empates de `createdAt` sin pasar por el límite de órdenes por minuto. De a tres
     * comparten el mismo milisegundo, para que el empate lo resuelva el `id`.
     */
    async function seedOrders(accountId: string, count: number, base: number): Promise<Seeded[]> {
      const rows = Array.from({ length: count }, (_, index) => ({
        id: randomUUID(),
        accountId,
        clientOrderId: randomUUID(),
        symbol: 'BTCUSD',
        side: 'buy' as const,
        quantity: '0.001',
        status: 'rejected' as const,
        rejectReason: 'no_price' as const,
        createdAt: new Date(base + Math.floor(index / 3) * 1000),
      }));
      await db.order.createMany({ data: rows });
      return rows.map(({ id, createdAt }) => ({ id, createdAt }));
    }

    /** Orden esperada: `createdAt DESC, id DESC` (el UUID en minúsculas ordena igual que Postgres). */
    function newestFirst(rows: Seeded[]): string[] {
      return [...rows]
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
        .map((row) => row.id);
    }

    async function listOrders(headers: Session, query = '') {
      const response = await app.inject({ method: 'GET', url: `/orders${query}`, headers });
      expect(response.statusCode).toBe(200);
      return ordersResponseSchema.parse(response.json());
    }

    async function listPositions(headers: Session) {
      const response = await app.inject({ method: 'GET', url: '/positions', headers });
      expect(response.statusCode).toBe(200);
      return positionsResponseSchema.parse(response.json());
    }

    it('exigen sesión', async () => {
      for (const url of ['/orders', '/positions']) {
        expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
        const forged = { cookie: `${SESSION_COOKIE_NAME}=abc.def` };
        expect((await app.inject({ method: 'GET', url, headers: forged })).statusCode).toBe(401);
      }
    });

    it('GET /orders: 120 órdenes en páginas de 50, 50 y 20, sin huecos ni repetidas', async () => {
      const trader = await newTrader();
      const seeded = await seedOrders(trader.accountId, 120, START - DAY_MS);

      const first = await listOrders(trader.headers);
      expect(first.orders).toHaveLength(50);
      expect(first.nextCursor).not.toBeNull();
      const second = await listOrders(trader.headers, `?cursor=${first.nextCursor}`);
      expect(second.orders).toHaveLength(50);
      const third = await listOrders(trader.headers, `?limit=50&cursor=${second.nextCursor}`);
      expect(third.orders).toHaveLength(20);
      expect(third.nextCursor).toBeNull();

      const ids = [...first.orders, ...second.orders, ...third.orders].map((item) => item.id);
      expect(ids).toEqual(newestFirst(seeded));
      expect(first.orders.every((item) => item.accountId === trader.accountId)).toBe(true);
    });

    it('GET /orders: una orden nueva no corre las páginas y una página exacta cierra con null', async () => {
      const trader = await newTrader();
      const seeded = await seedOrders(trader.accountId, 4, START - DAY_MS);
      const expected = newestFirst(seeded);

      const first = await listOrders(trader.headers, '?limit=2');
      expect(first.orders.map((item) => item.id)).toEqual(expected.slice(0, 2));
      // Llega una orden más nueva entre una página y la siguiente.
      setBtc('60000.00', '60010.00');
      const placed = await order(trader.headers, {
        symbol: 'BTCUSD',
        side: 'buy',
        type: 'market',
        quantity: 0.001,
      });
      expect(placed.statusCode).toBe(201);

      const second = await listOrders(trader.headers, `?limit=2&cursor=${first.nextCursor}`);
      expect(second.orders.map((item) => item.id)).toEqual(expected.slice(2, 4));
      // Quedan justo 2: la página llena no sabe si hay más hasta pedir una de más.
      expect(second.nextCursor).toBeNull();

      const fresh = await listOrders(trader.headers, '?limit=1');
      expect(fresh.orders[0]?.id).toBe(placed.json().id);
    });

    it('GET /orders: cada cuenta ve solo las suyas, aunque use el cursor de otra', async () => {
      const owner = await newTrader();
      const other = await newTrader();
      await seedOrders(owner.accountId, 3, START - DAY_MS);

      expect(await listOrders(other.headers)).toEqual({ orders: [], nextCursor: null });
      const page = await listOrders(owner.headers, '?limit=1');
      expect(await listOrders(other.headers, `?cursor=${page.nextCursor}`)).toEqual({
        orders: [],
        nextCursor: null,
      });
    });

    it('GET /orders: limit vacío vale 50; cursor o limit fuera de contrato dan 400 (L2)', async () => {
      const trader = await newTrader();
      await seedOrders(trader.accountId, 2, START - DAY_MS);
      expect((await listOrders(trader.headers, '?limit=&cursor=')).orders).toHaveLength(2);

      const notUuid = Buffer.from('1765000000123:abc').toString('base64url');
      const bad = [
        '?limit=0',
        '?limit=101',
        '?limit=1.5',
        '?limit=abc',
        '?cursor=***',
        `?cursor=${notUuid}`,
        `?cursor=${'a'.repeat(257)}`,
      ];
      for (const query of bad) {
        const response = await app.inject({
          method: 'GET',
          url: `/orders${query}`,
          headers: trader.headers,
        });
        expect(response.statusCode, query).toBe(400);
        expect(apiErrorSchema.parse(response.json()).error.code, query).toBe('validation_error');
      }
    });

    it('GET /positions: las mismas posiciones de GET /account, al centavo (L1)', async () => {
      const trader = await newTrader();
      expect(await listPositions(trader.headers)).toEqual({ positions: [] });

      setBtc('60005.55', '60010.37');
      await order(trader.headers, {
        symbol: 'BTCUSD',
        side: 'buy',
        type: 'market',
        quantity: 0.123,
      });
      ticks.set('ETHUSD', { bid: '3000.00', ask: '3001.00', ts: now });
      await order(trader.headers, { symbol: 'ETHUSD', side: 'buy', type: 'market', quantity: 1 });
      setBtc('61234.56', '61240.00');
      const bought = await listPositions(trader.headers);
      expect(bought.positions).toHaveLength(2);
      expect(bought.positions).toEqual((await accountView(trader.headers)).positions);

      await order(trader.headers, {
        symbol: 'BTCUSD',
        side: 'sell',
        type: 'market',
        quantity: 0.05,
      });
      const partial = await listPositions(trader.headers);
      expect(partial.positions.find((item) => item.symbol === 'BTCUSD')).toMatchObject({
        quantity: 0.073,
        marketPrice: 61234.56,
        unrealizedPnl: 89.36,
        realizedPnl: 61.2,
      });
      expect(partial.positions).toEqual((await accountView(trader.headers)).positions);

      await order(trader.headers, {
        symbol: 'BTCUSD',
        side: 'sell',
        type: 'market',
        quantity: 0.073,
      });
      const closed = await listPositions(trader.headers);
      expect(closed.positions.map((item) => item.symbol)).toEqual(['ETHUSD']);
      expect(closed.positions).toEqual((await accountView(trader.headers)).positions);

      // Otra cuenta no ve estas posiciones.
      const other = await newTrader();
      expect(await listPositions(other.headers)).toEqual({ positions: [] });
    });
  });

  describe('límites de peticiones (D-13)', () => {
    // App aparte, con límites chicos, su propio reloj y su propio almacén: no afecta a los
    // demás tests. Cada caso usa IP y cuenta propias.
    let limited: FastifyInstance;
    let clock = START;

    beforeAll(async () => {
      limited = await buildApp({
        checks: {},
        trading: {
          db,
          ticks,
          queue: new AccountQueue(),
          now: () => clock,
          tokenSecret: SECRET,
          tokenTtlMs: 7 * DAY_MS,
          rateLimits: rateLimits(() => clock, {
            loginFailuresPer15Min: 3,
            loginFailuresPerDevicePer15Min: 100,
            ordersPerMinute: 2,
            ordersPerDay: 3,
            protectionsPerMinute: 2,
          }),
        },
      });
    });

    afterAll(async () => {
      await limited?.close();
    });

    async function enroll(): Promise<string> {
      const enrollmentCode = generateEnrollmentCode();
      await createAccount(db, {
        competitionId,
        displayName: 'Trader con límites',
        enrollmentCode,
        now: new Date(clock),
      });
      return enrollmentCode;
    }

    function login(payload: Record<string, unknown>, remoteAddress: string) {
      return limited.inject({ method: 'POST', url: '/auth/login', remoteAddress, payload });
    }

    it('login: tras 3 fallos la IP agota su techo; un dispositivo nuevo recibe 429 aun con un código válido, hasta que pasa la ventana', async () => {
      const code = await enroll();
      const ip = '203.0.113.7';
      // Los logins exitosos no cuentan.
      for (let i = 0; i < 5; i += 1) expect((await login({ code }, ip)).statusCode).toBe(200);
      expect((await login({}, ip)).statusCode).toBe(400);
      expect((await login({ code: 'XXXXX-XXXX1' }, ip)).statusCode).toBe(401);
      expect((await login({ code: 'XXXXX-XXXX2' }, ip)).statusCode).toBe(401);

      const blocked = await login({ code }, ip);
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json().error.code).toBe('rate_limited');
      expect(blocked.headers['retry-after']).toBe('900');
      // Otra IP no se ve afectada.
      expect((await login({ code }, '203.0.113.8')).statusCode).toBe(200);

      clock += 15 * 60 * 1000;
      expect((await login({ code }, ip)).statusCode).toBe(200);
    });

    it('órdenes: 429 por minuto y luego por día; las peticiones sin sesión no cuentan', async () => {
      const session = await login({ code: await enroll() }, '203.0.113.9');
      const headers = sessionOf(session);
      const placeOrderAs = (auth?: Session) =>
        limited.inject({
          method: 'POST',
          url: '/orders',
          headers: auth,
          payload: {
            clientOrderId: randomUUID(),
            symbol: 'BTCUSD',
            side: 'buy',
            type: 'market',
            quantity: 0.001,
          },
        });

      for (let i = 0; i < 3; i += 1) expect((await placeOrderAs()).statusCode).toBe(401);

      // 201 aunque el motor la rechace: el límite cuenta peticiones, no ejecuciones.
      expect((await placeOrderAs(headers)).statusCode).toBe(201);
      expect((await placeOrderAs(headers)).statusCode).toBe(201);
      const perMinute = await placeOrderAs(headers);
      expect(perMinute.statusCode).toBe(429);
      expect(perMinute.json().error.code).toBe('rate_limited');
      expect(perMinute.headers['retry-after']).toBe('60');

      clock += 60 * 1000;
      expect((await placeOrderAs(headers)).statusCode).toBe(201);
      const perDay = await placeOrderAs(headers);
      expect(perDay.statusCode).toBe(429);
      const nextMidnight = Math.ceil(clock / DAY_MS) * DAY_MS;
      expect(perDay.headers['retry-after']).toBe(String((nextMidnight - clock) / 1000));

      clock = nextMidnight;
      expect((await placeOrderAs(headers)).statusCode).toBe(201);
    });
  });
});
