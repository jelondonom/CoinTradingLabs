import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { connect, type AddressInfo, type Socket } from 'node:net';
import cookie from '@fastify/cookie';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import { SESSION_COOKIE_NAME, WS_ACCOUNT_PATH } from '@coin/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/prisma.js';
import { signToken } from '../modules/auth/token.js';
import { AccountQueue } from '../modules/orders/account-queue.js';
import { MemoryTickSource } from '../modules/orders/tick-source.js';
import { MemoryCounterStore } from '../modules/rate-limit/counter-store.js';
import { RateLimiter, TradingRateLimits } from '../modules/rate-limit/rate-limiter.js';
import { MemoryAccountEvents } from './account-events.js';
import { registerAccountWs } from './account-ws.js';
import { WS_PING_EVERY_MS, cutIfSilent } from './heartbeat.js';

describe('ping y corte, con el reloj en la mano', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function fakeSocket() {
    let pong = (): void => {};
    const socket = {
      on: (_event: 'pong', listener: () => void) => (pong = listener),
      ping: vi.fn(),
      terminate: vi.fn(),
    };
    return { socket, pong: () => pong() };
  }

  it('manda un ping cada 30 s y no corta a quien contesta', () => {
    const { socket, pong } = fakeSocket();
    cutIfSilent(socket);
    vi.advanceTimersByTime(WS_PING_EVERY_MS - 1);
    expect(socket.ping).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    for (let sent = 1; sent <= 10; sent += 1) {
      expect(socket.ping).toHaveBeenCalledTimes(sent);
      pong();
      vi.advanceTimersByTime(30_000);
    }
    expect(socket.terminate).not.toHaveBeenCalled();
  });

  it('corta una sola vez a quien deja de contestar, 30 s después del ping', () => {
    const { socket, pong } = fakeSocket();
    cutIfSilent(socket);
    vi.advanceTimersByTime(30_000);
    pong();
    vi.advanceTimersByTime(30_000 + 29_999);
    expect(socket.terminate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(socket.terminate).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(300_000);
    expect(socket.terminate).toHaveBeenCalledTimes(1);
    expect(socket.ping).toHaveBeenCalledTimes(2);
  });

  it('al detenerlo no manda ni corta nada más', () => {
    const { socket } = fakeSocket();
    cutIfSilent(socket)();
    vi.advanceTimersByTime(300_000);
    expect(socket.ping).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

// Sin base de datos: la consulta del snapshot no termina nunca y el WS queda abierto, esperándola.
describe('WS de cuenta con conexiones de verdad', () => {
  const SECRET = 'secreto-de-prueba-secreto-de-prueba';
  const ORIGIN = 'https://coin.example';
  const PING_MS = 100;
  let app: FastifyInstance;
  let events: MemoryAccountEvents;

  beforeEach(async () => {
    app = Fastify();
    await app.register(cookie);
    await app.register(websocket);
    events = new MemoryAccountEvents();
    const table = new Proxy({}, { get: () => () => new Promise(() => {}) });
    const db = {
      $transaction: () => new Promise(() => {}),
      order: table,
      position: table,
      account: table,
      $queryRaw: () => new Promise(() => {}),
      $executeRaw: () => new Promise(() => {}),
    } as unknown as Db;
    const limits = {
      loginFailuresPer15Min: 1,
      loginFailuresPerDevicePer15Min: 1,
      ordersPerMinute: 1,
      ordersPerDay: 1,
      protectionsPerMinute: 1,
    };
    const limiter = new RateLimiter(new MemoryCounterStore(), Date.now, () => {});
    registerAccountWs(
      app,
      {
        db,
        ticks: new MemoryTickSource(),
        queue: new AccountQueue(),
        now: Date.now,
        tokenSecret: SECRET,
        tokenTtlMs: 60_000,
        rateLimits: new TradingRateLimits(limiter, limits),
        events,
        allowedOrigins: [ORIGIN],
      },
      PING_MS,
    );
    await app.listen({ host: '127.0.0.1', port: 0 });
  });

  afterEach(async () => {
    await app.close();
  });

  function headers(): Record<string, string> {
    const id = '00000000-0000-4000-8000-000000000001';
    const claims = { accountId: id, userId: id, expiresAt: Date.now() + 60_000 };
    return { origin: ORIGIN, cookie: `${SESSION_COOKIE_NAME}=${signToken(claims, SECRET)}` };
  }

  const port = () => (app.server.address() as AddressInfo).port;

  /** Abre el WS a mano y después no contesta nada, como quien perdió la red. */
  async function silentClient(): Promise<Socket> {
    const socket = connect(port(), '127.0.0.1');
    socket.on('error', () => {});
    const lines = [
      `GET ${WS_ACCOUNT_PATH} HTTP/1.1`,
      'Host: 127.0.0.1',
      'Upgrade: websocket',
      'Connection: Upgrade',
      'Sec-WebSocket-Version: 13',
      `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}`,
      ...Object.entries(headers()).map(([name, value]) => `${name}: ${value}`),
    ];
    socket.write(`${lines.join('\r\n')}\r\n\r\n`);
    const [reply] = (await once(socket, 'data')) as [Buffer];
    expect(reply.toString()).toContain('101 Switching Protocols');
    return socket;
  }

  it('corta al que no contesta y suelta lo suyo; al que contesta solo, no', async () => {
    const alive = new WebSocket(`ws://127.0.0.1:${port()}${WS_ACCOUNT_PATH}`, {
      headers: headers(),
    } as unknown as string[]);
    await once(alive, 'open');
    const silent = await silentClient();
    await expect.poll(() => events.listenerCount()).toBe(2);

    await once(silent, 'close');
    await expect.poll(() => events.listenerCount()).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, PING_MS * 5));
    expect(alive.readyState).toBe(WebSocket.OPEN);
    alive.close();
    await expect.poll(() => events.listenerCount()).toBe(0);
  });
});
