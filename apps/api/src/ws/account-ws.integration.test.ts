import { randomUUID } from 'node:crypto';
import {
  ORDERS_DEFAULT_LIMIT,
  SESSION_COOKIE_NAME,
  WS_ACCOUNT_PATH,
  WS_CLOSE_UNAUTHORIZED,
  accountServerMessageSchema,
  closePositionPath,
  type AccountServerMessage,
} from '@coin/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { createDb, type Db } from '../db/prisma.js';
import { seedInstruments } from '../db/seed-instruments.js';
import { createAccount } from '../modules/accounts/create-account.js';
import { generateEnrollmentCode } from '../modules/auth/enrollment-code.js';
import { AccountQueue } from '../modules/orders/account-queue.js';
import { MemoryTickSource } from '../modules/orders/tick-source.js';
import { MemoryCounterStore } from '../modules/rate-limit/counter-store.js';
import { RateLimiter, TradingRateLimits } from '../modules/rate-limit/rate-limiter.js';
import { prepareTestDatabase } from '../testing/test-database.js';
import { MemoryAccountEvents } from './account-events.js';

/**
 * WS de cuenta contra Postgres real, en una base propia (`coin_api_test_ws`) que se recrea en
 * cada corrida. Usa `app.injectWS` de `@fastify/websocket`: no abre ningún puerto.
 */
const databaseUrl = await prepareTestDatabase('coin_api_test_ws');

const START = 1_800_000_000_000;
const SECRET = 'secreto-de-prueba-secreto-de-prueba';
const ORIGIN = 'https://coin.example';

/** Espera hasta que `probe` devuelva algo distinto de `undefined`. */
async function until<T>(probe: () => T | undefined, timeoutMs = 3000): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = probe();
    if (value !== undefined) return value;
    if (Date.now() - started > timeoutMs) throw new Error('Tiempo de espera agotado.');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

type Client = {
  ws: Awaited<ReturnType<FastifyInstance['injectWS']>>;
  /** Mensajes recibidos, ya validados contra `accountServerMessageSchema`. */
  messages: AccountServerMessage[];
  /** Código de cierre, cuando el servidor cierra. */
  closeCode: () => number | undefined;
};

describe.skipIf(!databaseUrl)('WS de cuenta contra Postgres', () => {
  let db: Db;
  let competitionId: string;
  let now = START;
  const ticks = new MemoryTickSource();
  const apps: FastifyInstance[] = [];
  /** Líneas de log de nivel `error` de todas las apps del archivo: ningún test debe dejar una. */
  const errorLogs: string[] = [];

  afterEach(() => {
    expect(errorLogs.splice(0)).toEqual([]);
  });

  /** App con su propio hub de eventos, para poder revisar que no quedan oyentes. */
  async function newApp(tokenTtlMs = 60 * 60 * 1000) {
    const events = new MemoryAccountEvents();
    const app = await buildApp({
      checks: {},
      logLevel: 'error',
      logStream: { write: (line) => void errorLogs.push(line) },
      trading: {
        db,
        ticks,
        queue: new AccountQueue(),
        now: () => now,
        tokenSecret: SECRET,
        tokenTtlMs,
        events,
        allowedOrigins: [ORIGIN],
        rateLimits: new TradingRateLimits(
          new RateLimiter(
            new MemoryCounterStore(),
            () => now,
            () => {},
          ),
          {
            loginFailuresPer15Min: 2000,
            loginFailuresPerDevicePer15Min: 10,
            ordersPerMinute: 1000,
            ordersPerDay: 10000,
            protectionsPerMinute: 60,
          },
        ),
      },
    });
    await app.ready();
    apps.push(app);
    return { app, events };
  }

  let main: Awaited<ReturnType<typeof newApp>>;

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
    main = await newApp();
  });

  afterAll(async () => {
    for (const app of apps) await app.close();
    await db?.$disconnect();
  });

  /** Cuenta nueva. Devuelve su código para poder entrar varias veces. */
  async function newAccount(): Promise<{ accountId: string; code: string }> {
    const code = generateEnrollmentCode();
    const { accountId } = await createAccount(db, {
      competitionId,
      displayName: 'Trader de prueba',
      enrollmentCode: code,
      now: new Date(now),
    });
    return { accountId, code };
  }

  /** Login: devuelve la cabecera `cookie` con `coin_session`. */
  async function login(app: FastifyInstance, code: string): Promise<string> {
    const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { code } });
    expect(response.statusCode).toBe(200);
    const raw = response.headers['set-cookie'];
    const lines = Array.isArray(raw) ? raw : [raw ?? ''];
    const line = lines.find((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`));
    return (line as string).split(';')[0] as string;
  }

  async function connect(app: FastifyInstance, headers: Record<string, string>): Promise<Client> {
    const messages: AccountServerMessage[] = [];
    let code: number | undefined;
    const ws = await app.injectWS(
      WS_ACCOUNT_PATH,
      { headers },
      {
        // Antes de abrir: así no se pierde ningún mensaje, tampoco el snapshot.
        onInit(socket) {
          socket.on('message', (raw) =>
            messages.push(accountServerMessageSchema.parse(JSON.parse(raw.toString()))),
          );
          socket.on('close', (closeCode) => {
            code = closeCode;
          });
        },
      },
    );
    return { ws, messages, closeCode: () => code };
  }

  /** Abre el WS con sesión y espera el snapshot. */
  async function connected(app: FastifyInstance, cookie: string): Promise<Client> {
    const client = await connect(app, { cookie, origin: ORIGIN });
    await until(() => client.messages[0]);
    expect(client.messages[0]?.type).toBe('account.snapshot');
    return client;
  }

  /**
   * Mensajes que llegan después de los `from` primeros, hasta el `pong` de un ping de control: el
   * servidor responde en orden, así que todo lo anterior al `pong` ya llegó.
   */
  async function drain(client: Client, from: number): Promise<AccountServerMessage[]> {
    client.ws.send(JSON.stringify({ type: 'ping' }));
    const pongAt = await until(() => {
      const index = client.messages.findIndex((message, i) => i >= from && message.type === 'pong');
      return index >= 0 ? index : undefined;
    });
    return client.messages.slice(from, pongAt);
  }

  function order(app: FastifyInstance, cookie: string, payload: Record<string, unknown>) {
    return app.inject({
      method: 'POST',
      url: '/orders',
      headers: { cookie },
      payload: { clientOrderId: randomUUID(), type: 'market', ...payload },
    });
  }

  it('Origin fuera de la lista o ausente → 403 antes de abrir, aunque la sesión sea válida', async () => {
    const { code } = await newAccount();
    const cookie = await login(main.app, code);
    await expect(connect(main.app, { cookie, origin: 'https://evil.example' })).rejects.toThrow(
      /403/,
    );
    await expect(connect(main.app, { cookie })).rejects.toThrow(/403/);
  });

  it('sin cookie, con cookie falsa, vencida o revocada → cierra con 4401 sin mensajes', async () => {
    const { code } = await newAccount();
    const noCookie = await connect(main.app, { origin: ORIGIN });
    const forged = await connect(main.app, {
      origin: ORIGIN,
      cookie: `${SESSION_COOKIE_NAME}=abc.def`,
    });

    const revokedCookie = await login(main.app, code);
    const logout = await main.app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: { cookie: revokedCookie },
    });
    expect(logout.statusCode).toBe(204);
    const revoked = await connect(main.app, { origin: ORIGIN, cookie: revokedCookie });

    const expiredCookie = await login(main.app, code);
    now += 60 * 60 * 1000;
    const expired = await connect(main.app, { origin: ORIGIN, cookie: expiredCookie }).finally(
      () => {
        // La sesión se revisa al conectar: después ya se puede volver a la hora del test.
        now -= 60 * 60 * 1000;
      },
    );

    for (const client of [noCookie, forged, revoked, expired]) {
      expect(await until(() => client.closeCode())).toBe(WS_CLOSE_UNAUTHORIZED);
      expect(client.messages).toEqual([]);
    }
  });

  it('el snapshot llega primero: vista de GET /account y las últimas 50 órdenes, de la más nueva', async () => {
    const { accountId, code } = await newAccount();
    const cookie = await login(main.app, code);
    ticks.set('BTCUSD', { bid: '60000.00', ask: '60010.00', ts: now });
    await order(main.app, cookie, { symbol: 'BTCUSD', side: 'buy', quantity: 0.5 });
    // 55 órdenes rechazadas más, una por milisegundo, para pasar del límite del snapshot.
    await db.order.createMany({
      data: Array.from({ length: 55 }, (_, i) => ({
        accountId,
        clientOrderId: randomUUID(),
        symbol: 'BTCUSD',
        side: 'buy' as const,
        type: 'market' as const,
        quantity: '0.1',
        status: 'rejected' as const,
        rejectReason: 'stale_price' as const,
        createdAt: new Date(now + 1 + i),
      })),
    });

    const client = await connected(main.app, cookie);
    const snapshot = client.messages[0];
    if (snapshot?.type !== 'account.snapshot') throw new Error('Falta el snapshot.');
    const account = await main.app.inject({ method: 'GET', url: '/account', headers: { cookie } });
    expect(snapshot.account).toEqual(account.json().account);
    expect(snapshot.positions).toEqual(account.json().positions);
    expect(snapshot.orders).toHaveLength(ORDERS_DEFAULT_LIMIT);
    const times = snapshot.orders.map((item) => item.createdAt);
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(times[0]).toBe(now + 55);
    client.ws.terminate();
  });

  it('compra, venta parcial y cierre: order.filled, posición y account.update, en orden', async () => {
    const { code } = await newAccount();
    const cookie = await login(main.app, code);
    const client = await connected(main.app, cookie);
    const other = await connected(main.app, await login(main.app, (await newAccount()).code));

    ticks.set('BTCUSD', { bid: '60000.00', ask: '60010.00', ts: now });
    const buy = await order(main.app, cookie, { symbol: 'BTCUSD', side: 'buy', quantity: 0.5 });
    expect(buy.statusCode).toBe(201);
    const afterBuy = await drain(client, 1);
    expect(afterBuy.map((message) => message.type)).toEqual([
      'order.filled',
      'position.update',
      'account.update',
    ]);
    const [filled, position, update] = afterBuy;
    if (filled?.type !== 'order.filled' || position?.type !== 'position.update') {
      throw new Error('Eventos fuera de orden.');
    }
    expect(filled.data.id).toBe(buy.json().id);
    expect(position.data).toMatchObject({ symbol: 'BTCUSD', quantity: 0.5, marketPrice: 60000 });
    expect(update).toMatchObject({ type: 'account.update', data: { balance: 69995 } });

    ticks.set('BTCUSD', { bid: '62000.00', ask: '62010.00', ts: now });
    // La marca va antes de la orden: los eventos llegan antes de que responda el POST.
    const beforePartial = client.messages.length;
    const partial = await order(main.app, cookie, {
      symbol: 'BTCUSD',
      side: 'sell',
      quantity: 0.2,
    });
    expect(partial.json().status).toBe('filled');
    const afterPartial = await drain(client, beforePartial);
    expect(afterPartial.map((message) => message.type)).toEqual([
      'order.filled',
      'position.update',
      'account.update',
    ]);
    expect(afterPartial[2]).toMatchObject({
      type: 'account.update',
      data: { balance: 82395, equity: 100995, realizedPnl: 398, unrealizedPnl: 597 },
    });

    const beforeClose = client.messages.length;
    const close = await order(main.app, cookie, { symbol: 'BTCUSD', side: 'sell', quantity: 0.3 });
    expect(close.json().status).toBe('filled');
    const afterClose = await drain(client, beforeClose);
    expect(afterClose.map((message) => message.type)).toEqual([
      'order.filled',
      'position.closed',
      'account.update',
    ]);
    expect(afterClose[1]).toEqual({ type: 'position.closed', positionId: position.data.id });
    expect(afterClose[2]).toMatchObject({ data: { unrealizedPnl: 0, realizedPnl: 995 } });

    // La otra cuenta no recibe nada de esta.
    expect(await drain(other, 1)).toEqual([]);
    client.ws.terminate();
    other.ws.terminate();
  });

  it('cerrar con POST /positions/:id/close: order.filled, position.closed y account.update (tarea 8)', async () => {
    const { code } = await newAccount();
    const cookie = await login(main.app, code);
    const client = await connected(main.app, cookie);
    ticks.set('BTCUSD', { bid: '60000.00', ask: '60010.00', ts: now });
    const buy = await order(main.app, cookie, { symbol: 'BTCUSD', side: 'buy', quantity: 0.5 });
    const afterBuy = await drain(client, 1);
    const position = afterBuy[1];
    if (position?.type !== 'position.update') throw new Error('Falta position.update.');
    expect(buy.statusCode).toBe(201);

    const beforeClose = client.messages.length;
    const close = await main.app.inject({
      method: 'POST',
      url: closePositionPath(position.data.id),
      headers: { cookie },
      payload: { clientOrderId: randomUUID() },
    });
    expect(close.statusCode).toBe(201);
    const afterClose = await drain(client, beforeClose);
    expect(afterClose.map((message) => message.type)).toEqual([
      'order.filled',
      'position.closed',
      'account.update',
    ]);
    expect(afterClose[0]).toMatchObject({ data: { id: close.json().id, side: 'sell' } });
    expect(afterClose[1]).toEqual({ type: 'position.closed', positionId: position.data.id });
    client.ws.terminate();
  });

  it('una orden rechazada solo produce order.rejected (B2), y una repetida no produce nada', async () => {
    const { code } = await newAccount();
    const cookie = await login(main.app, code);
    const client = await connected(main.app, cookie);

    ticks.set('BTCUSD', { bid: '60000.00', ask: '60010.00', ts: now - 60 * 60 * 1000 });
    const clientOrderId = randomUUID();
    const rejected = await order(main.app, cookie, {
      symbol: 'BTCUSD',
      side: 'buy',
      quantity: 0.5,
      clientOrderId,
    });
    expect(rejected.json().status).toBe('rejected');
    const events = await drain(client, 1);
    expect(events).toEqual([{ type: 'order.rejected', data: rejected.json() }]);

    const beforeReplay = client.messages.length;
    const replay = await order(main.app, cookie, {
      symbol: 'BTCUSD',
      side: 'buy',
      quantity: 0.5,
      clientOrderId,
    });
    expect(replay.statusCode).toBe(200);
    expect(await drain(client, beforeReplay)).toEqual([]);
    client.ws.terminate();
  });

  it('ping → pong; un mensaje fuera de contrato → error invalid_message, sin cerrar', async () => {
    const { code } = await newAccount();
    const client = await connected(main.app, await login(main.app, code));
    client.ws.send('esto no es JSON');
    client.ws.send(JSON.stringify({ type: 'subscribe' }));
    const replies = await drain(client, 1);
    expect(replies).toEqual([
      { type: 'error', code: 'invalid_message', message: 'Mensaje fuera de contrato.' },
      { type: 'error', code: 'invalid_message', message: 'Mensaje fuera de contrato.' },
    ]);
    expect(client.messages.at(-1)).toEqual({ type: 'pong', ts: now });
    expect(client.closeCode()).toBeUndefined();
    client.ws.terminate();
  });

  it('logout con el WS abierto cierra con 4401 solo los sockets de esa sesión', async () => {
    const { code } = await newAccount();
    const first = await login(main.app, code);
    // Un milisegundo después: con la misma hora, los dos tokens serían idénticos.
    now += 1;
    const second = await login(main.app, code);
    const a = await connected(main.app, first);
    const b = await connected(main.app, second);

    await main.app.inject({ method: 'POST', url: '/auth/logout', headers: { cookie: first } });

    expect(await until(() => a.closeCode())).toBe(WS_CLOSE_UNAUTHORIZED);
    expect(await drain(b, 1)).toEqual([]);
    expect(b.closeCode()).toBeUndefined();
    b.ws.terminate();
  });

  it('la sesión vence con el WS abierto → 4401, y no quedan oyentes colgados', async () => {
    const { app, events } = await newApp(300);
    const { code } = await newAccount();
    const client = await connected(app, await login(app, code));
    expect(events.listenerCount()).toBe(2); // eventos de la cuenta y logout de la sesión

    expect(await until(() => client.closeCode())).toBe(WS_CLOSE_UNAUTHORIZED);
    await until(() => (events.listenerCount() === 0 ? true : undefined));
  });
});
