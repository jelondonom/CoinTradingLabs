/**
 * Paso 2 de QA: sesión y cuenta ajena (R5 y R12), por REST y por el WS de cuenta.
 *
 * - Con la cookie de A, ninguna ruta lee ni mueve la cuenta B (`GET /account`, `GET /orders`, con
 *   o sin cursor de B, `GET /positions` y `POST /orders`). Una posición ajena en
 *   `PUT /positions/:id/protection` la prueba el Backend.
 * - Sin sesión, con un token vencido, firmado con otro secreto, con el contenido cambiado, revocado
 *   con logout o mandado solo como `Authorization: Bearer`: 401 en REST y cierre 4401 en el WS.
 * - El WS de cuenta responde 403 sin `Origin` o con uno que no está en la lista (B3), y el socket
 *   de A no recibe los eventos de B.
 *
 * Base propia `coin_qa_session`: no toca `coin_api_test` del Backend. En el CI siempre corre; en
 * local, sin `pnpm infra:up`, se omite.
 */
import { randomUUID } from 'node:crypto';
import {
  WS_ACCOUNT_PATH,
  WS_CLOSE_UNAUTHORIZED,
  accountResponseSchema,
  accountServerMessageSchema,
  apiErrorSchema,
  ordersResponseSchema,
  positionProtectionPath,
  positionsResponseSchema,
  type AccountServerMessage,
} from '@coin/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../apps/api/src/db/prisma.js';
import { seedInstruments } from '../../apps/api/src/db/seed-instruments.js';
import { createAccount } from '../../apps/api/src/modules/accounts/create-account.js';
import { generateEnrollmentCode } from '../../apps/api/src/modules/auth/enrollment-code.js';
import { MemoryTickSource } from '../../apps/api/src/modules/orders/tick-source.js';
import { prepareTestDatabase } from '../../apps/api/src/testing/test-database.js';
import {
  NOW,
  cookieFor,
  startApi,
  tokenFor,
  type Api,
  type SessionHeaders,
} from './api-harness.js';

const databaseUrl = await prepareTestDatabase('coin_qa_session');

const ORIGIN = 'https://coin-qa.example';
const OTHER_SECRET = 'otro-secreto-de-qa-que-la-api-no-conoce-1234';

type Account = { accountId: string; userId: string; token: string; session: SessionHeaders };

type Client = {
  /** Mensajes recibidos, ya validados contra `accountServerMessageSchema`. */
  messages: AccountServerMessage[];
  /** Código de cierre, cuando el servidor cierra. */
  closeCode: () => number | undefined;
  close: () => void;
};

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

describe.skipIf(!databaseUrl)('sesión y cuenta ajena contra Postgres', () => {
  let db: Db;
  let app: Api;
  let a: Account;
  let b: Account;
  let positionOfB: string;
  const clients: Client[] = [];

  async function newAccount(competitionId: string, name: string): Promise<Account> {
    const { accountId, userId } = await createAccount(db, {
      competitionId,
      displayName: name,
      enrollmentCode: generateEnrollmentCode(),
      now: new Date(NOW),
    });
    const token = tokenFor(accountId, userId);
    return { accountId, userId, token, session: cookieFor(token) };
  }

  function get(url: string, headers: Record<string, string> = {}) {
    return app.inject({ method: 'GET', url, headers });
  }

  function buy(headers: Record<string, string>) {
    return app.inject({
      method: 'POST',
      url: '/orders',
      headers: { ...headers, 'content-type': 'application/json' },
      payload: {
        symbol: 'BTCUSD',
        side: 'buy',
        type: 'market',
        quantity: 0.01,
        clientOrderId: randomUUID(),
      },
    });
  }

  /** Pone un stop loss en la posición de B. */
  function protectB(headers: Record<string, string>) {
    return app.inject({
      method: 'PUT',
      url: positionProtectionPath(positionOfB),
      headers: { ...headers, 'content-type': 'application/json' },
      payload: { stopLoss: 50_000, takeProfit: null },
    });
  }

  function logout(headers: Record<string, string>) {
    return app.inject({ method: 'POST', url: '/auth/logout', headers });
  }

  async function balanceOf(accountId: string): Promise<string> {
    const account = await db.account.findUniqueOrThrow({ where: { id: accountId } });
    return account.balance.toString();
  }

  async function connect(headers: Record<string, string>): Promise<Client> {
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
    const client = { messages, closeCode: () => code, close: () => ws.terminate() };
    clients.push(client);
    return client;
  }

  /** Abre el WS con sesión y `Origin` permitido, y espera el snapshot. */
  async function connected(session: SessionHeaders): Promise<Client> {
    const client = await connect({ ...session, origin: ORIGIN });
    await until(() => client.messages[0]);
    expect(client.messages[0]?.type).toBe('account.snapshot');
    return client;
  }

  /** 401 con el error del contrato. */
  function expectUnauthorized(response: { statusCode: number; json: () => unknown }) {
    expect(response.statusCode).toBe(401);
    expect(apiErrorSchema.parse(response.json()).error.code).toBe('unauthorized');
  }

  beforeAll(async () => {
    db = createDb(databaseUrl as string);
    await seedInstruments(db);
    const competition = await db.competition.create({
      data: {
        name: 'QA sesión',
        startsAt: new Date(NOW - 1000),
        endsAt: new Date(NOW + 60 * 60 * 1000),
        initialBalance: '100000.00',
      },
    });
    a = await newAccount(competition.id, 'QA cuenta A');
    b = await newAccount(competition.id, 'QA cuenta B');
    const ticks = new MemoryTickSource();
    ticks.set('BTCUSD', { bid: '60000.00', ask: '60010.00', ts: NOW });
    app = await startApi(db, ticks, { allowedOrigins: [ORIGIN] });

    // B tiene dos órdenes y una posición abierta; A empieza sin nada.
    for (let i = 0; i < 2; i++) expect((await buy(b.session)).statusCode).toBe(201);
    positionOfB = (await db.position.findFirstOrThrow({ where: { accountId: b.accountId } })).id;
  });

  afterAll(async () => {
    for (const client of clients) client.close();
    await app?.close();
    await db?.$disconnect();
  });

  describe('REST: cuenta ajena', () => {
    it('control: con la cookie de B, B ve sus 2 órdenes y su posición', async () => {
      const orders = ordersResponseSchema.parse((await get('/orders', b.session)).json());
      expect(orders.orders).toHaveLength(2);
      const positions = positionsResponseSchema.parse((await get('/positions', b.session)).json());
      expect(positions.positions.map((p) => p.accountId)).toEqual([b.accountId]);
    });

    it('GET /account con la cookie de A devuelve solo A', async () => {
      const response = await get('/account', a.session);
      expect(response.statusCode).toBe(200);
      const body = accountResponseSchema.parse(response.json());
      expect(body.account.id).toBe(a.accountId);
      expect(body.positions.every((p) => p.accountId === a.accountId)).toBe(true);
    });

    it('GET /orders y GET /positions con la cookie de A no muestran nada de B', async () => {
      const orders = ordersResponseSchema.parse((await get('/orders', a.session)).json());
      expect(orders.orders.every((o) => o.accountId === a.accountId)).toBe(true);
      const positions = positionsResponseSchema.parse((await get('/positions', a.session)).json());
      expect(positions.positions.every((p) => p.accountId === a.accountId)).toBe(true);
    });

    it('GET /orders con un cursor de B y la cookie de A no muestra órdenes de B', async () => {
      const page = ordersResponseSchema.parse((await get('/orders?limit=1', b.session)).json());
      expect(page.nextCursor).not.toBeNull();
      const cursor = encodeURIComponent(page.nextCursor as string);
      const response = await get(`/orders?cursor=${cursor}`, a.session);
      expect(response.statusCode).toBe(200);
      const body = ordersResponseSchema.parse(response.json());
      expect(body.orders.every((o) => o.accountId === a.accountId)).toBe(true);
    });

    it('POST /orders con la cookie de A mueve solo el saldo de A', async () => {
      const before = { a: await balanceOf(a.accountId), b: await balanceOf(b.accountId) };
      expect((await buy(a.session)).statusCode).toBe(201);
      expect(await balanceOf(b.accountId)).toBe(before.b);
      expect(await balanceOf(a.accountId)).not.toBe(before.a);
      const orders = ordersResponseSchema.parse((await get('/orders', a.session)).json());
      expect(orders.orders.map((o) => o.accountId)).toEqual([a.accountId]);
    });
  });

  describe('REST: sesión inválida → 401', () => {
    const routes = ['/account', '/orders', '/positions'];

    it('control: con la cookie válida de A, las tres rutas responden 200', async () => {
      for (const url of routes) expect((await get(url, a.session)).statusCode).toBe(200);
    });

    it('sin cookie: las tres rutas, POST /orders y PUT de las líneas → 401, sin cambios', async () => {
      for (const url of routes) expectUnauthorized(await get(url));
      const ordersBefore = await db.order.count();
      expectUnauthorized(await buy({}));
      expect(await db.order.count()).toBe(ordersBefore);
      expectUnauthorized(await protectB({}));
      expect(await db.position.count({ where: { stopLoss: { not: null } } })).toBe(0);
    });

    it('vencida: expiresAt igual a la hora del servidor → 401; un milisegundo después → 200', async () => {
      const expired = cookieFor(tokenFor(a.accountId, a.userId, { expiresAt: NOW }));
      for (const url of routes) expectUnauthorized(await get(url, expired));
      const alive = cookieFor(tokenFor(a.accountId, a.userId, { expiresAt: NOW + 1 }));
      expect((await get('/account', alive)).statusCode).toBe(200);
    });

    it('firmada con otro secreto → 401', async () => {
      const forged = cookieFor(tokenFor(a.accountId, a.userId, { secret: OTHER_SECRET }));
      for (const url of routes) expectUnauthorized(await get(url, forged));
    });

    it('contenido cambiado (los datos de B con la firma de A) → 401', async () => {
      const [, signatureOfA] = a.token.split('.');
      const [payloadOfB] = b.token.split('.');
      const tampered = cookieFor(`${payloadOfB}.${signatureOfA}`);
      for (const url of routes) expectUnauthorized(await get(url, tampered));
    });

    it('solo Authorization: Bearer con un token válido, sin cookie → 401', async () => {
      for (const url of routes) {
        expectUnauthorized(await get(url, { authorization: `Bearer ${a.token}` }));
      }
    });

    it('revocada con logout (204) → 401; otra sesión de A sigue sirviendo (D-24)', async () => {
      // Un token distinto del principal de A: revocarlo no debe tocar el otro.
      const second = cookieFor(tokenFor(a.accountId, a.userId, { expiresAt: NOW + 30 * 60_000 }));
      expect((await get('/account', second)).statusCode).toBe(200);
      expect((await logout(second)).statusCode).toBe(204);
      for (const url of routes) expectUnauthorized(await get(url, second));
      expectUnauthorized(await buy(second));
      expectUnauthorized(await protectB(second));
      expect((await get('/account', a.session)).statusCode).toBe(200);
    });
  });

  describe('WS de cuenta', () => {
    it('control: cookie válida y Origin permitido → account.snapshot de A', async () => {
      const client = await connected(a.session);
      const snapshot = client.messages[0];
      expect(snapshot?.type === 'account.snapshot' && snapshot.account.id).toBe(a.accountId);
    });

    it('sin Origin o con un Origin fuera de la lista → 403 antes de abrir, aunque la sesión sea válida', async () => {
      await expect(connect({ ...a.session })).rejects.toThrow(/403/);
      await expect(connect({ ...a.session, origin: 'https://otro.example' })).rejects.toThrow(
        /403/,
      );
    });

    it('sin cookie, vencida, de otro secreto, revocada o solo Bearer → cierra con 4401 sin mensajes', async () => {
      const revoked = cookieFor(tokenFor(a.accountId, a.userId, { expiresAt: NOW + 20 * 60_000 }));
      expect((await logout(revoked)).statusCode).toBe(204);
      const cases: Record<string, Record<string, string>> = {
        'sin cookie': {},
        vencida: cookieFor(tokenFor(a.accountId, a.userId, { expiresAt: NOW })),
        'otro secreto': cookieFor(tokenFor(a.accountId, a.userId, { secret: OTHER_SECRET })),
        revocada: revoked,
        'solo Bearer': { authorization: `Bearer ${a.token}` },
      };
      for (const [name, headers] of Object.entries(cases)) {
        const client = await connect({ ...headers, origin: ORIGIN });
        const code = await until(client.closeCode);
        expect({ name, code, messages: client.messages.length }).toEqual({
          name,
          code: WS_CLOSE_UNAUTHORIZED,
          messages: 0,
        });
      }
    });

    it('logout con el WS abierto cierra ese socket con 4401; el de otra sesión sigue abierto', async () => {
      const token = tokenFor(a.accountId, a.userId, { expiresAt: NOW + 10 * 60_000 });
      const closing = await connected(cookieFor(token));
      const staying = await connected(a.session);
      expect((await logout(cookieFor(token))).statusCode).toBe(204);
      expect(await until(closing.closeCode)).toBe(WS_CLOSE_UNAUTHORIZED);
      expect(staying.closeCode()).toBeUndefined();
    });

    it('el socket de A no recibe los eventos de una orden de B', async () => {
      const ofA = await connected(a.session);
      const ofB = await connected(b.session);
      expect((await buy(b.session)).statusCode).toBe(201);
      // Cuando B ya recibió su account.update, los eventos de esa orden ya salieron.
      await until(() => ofB.messages.find((m) => m.type === 'account.update'));
      expect(ofA.messages.map((m) => m.type)).toEqual(['account.snapshot']);
    });

    it('el socket de A no recibe un cambio de stop loss de B', async () => {
      const ofA = await connected(a.session);
      const ofB = await connected(b.session);
      expect((await protectB(b.session)).statusCode).toBe(200);
      await until(() => ofB.messages.find((m) => m.type === 'position.update'));
      expect(ofA.messages.map((m) => m.type)).toEqual(['account.snapshot']);
    });
  });
});
