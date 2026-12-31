import { randomBytes } from 'node:crypto';
import {
  CLOSE_POSITION_ROUTE,
  LOGIN_PATH,
  LEADERBOARD_PATH,
  LOGOUT_PATH,
  ORDERS_PATH,
  POSITIONS_PATH,
  POSITION_PROTECTION_ROUTE,
  SESSION_COOKIE_NAME,
  closePositionRequestSchema,
  idSchema,
  leaderboardQuerySchema,
  loginRequestSchema,
  ordersQuerySchema,
  placeOrderRequestSchema,
  positionProtectionRequestSchema,
  type LeaderboardResponse,
  type LoginResponse,
  type OrdersResponse,
  type Position,
  type PositionsResponse,
} from '@coin/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { dec } from '../engine/index.js';
import { invalidQuantity, unauthorized, validationError } from '../errors/app-error.js';
import { getAccountView } from './accounts/get-account.js';
import { hashEnrollmentCode } from './auth/enrollment-code.js';
import { Leaderboard } from './leaderboard/leaderboard.js';
import { readSession, tokenHash } from './auth/session.js';
import { signToken, verifyToken, type TokenClaims } from './auth/token.js';
import type { TradingDeps } from './deps.js';
import { toOrderDto } from './dto.js';
import { listOrders } from './orders/list-orders.js';
import { closePosition, placeOrder } from './orders/place-order.js';
import { setProtection } from './orders/set-protection.js';
import { fitsQuantityColumn, recordRefusedOrder } from './orders/quantity-column.js';

/** Cookie del dispositivo para el límite de login (D-13). Solo lleva un identificador aleatorio. */
export const DEVICE_COOKIE_NAME = 'coin_device';
/** Vida de `coin_device` (G-C, Gerente, 2026-11-25). */
const DEVICE_COOKIE_MAX_AGE_S = 90 * 24 * 60 * 60;
/** 128 bits en base64url. */
const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

/**
 * Lee la sesión de la cookie `coin_session` (D-04). La cabecera `Authorization` no se mira: con una
 * cookie válida decide la cookie, y un Bearer solo da 401. Un token revocado al cerrar sesión
 * también da 401.
 */
async function authenticate(request: FastifyRequest, deps: TradingDeps): Promise<TokenClaims> {
  const session = await readSession(request.cookies[SESSION_COOKIE_NAME], deps);
  if (!session) throw unauthorized();
  return session.claims;
}

/**
 * El dispositivo del navegador. Si no trae `coin_device` o la trae mal formada, se le pone una
 * nueva en esta respuesta, aunque el login falle: el fallo ya cuenta para ese dispositivo.
 */
function deviceIdOf(request: FastifyRequest, reply: FastifyReply, deps: TradingDeps): string {
  const current = request.cookies[DEVICE_COOKIE_NAME];
  if (current && DEVICE_ID_PATTERN.test(current)) return current;
  const deviceId = randomBytes(16).toString('base64url');
  reply.setCookie(DEVICE_COOKIE_NAME, deviceId, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: deps.secureCookies ?? false,
    maxAge: DEVICE_COOKIE_MAX_AGE_S,
  });
  return deviceId;
}

/** Rutas REST de trading: login, logout, órdenes, posiciones y cuenta. */
export function registerTradingRoutes(app: FastifyInstance, deps: TradingDeps): void {
  app.post(LOGIN_PATH, async (request, reply): Promise<LoginResponse> => {
    // D-13: el intento cuenta por dispositivo y por IP desde que entra; si sale bien, deja de
    // contar. Así solo quedan contados los fallidos. Ver `docs/engine-rules.md` §11.
    const deviceId = deviceIdOf(request, reply, deps);
    const attempt = await deps.rateLimits.startLogin(request.ip, deviceId);
    if (attempt.ipPassedHalfCeiling) {
      // G-B: una vez por IP y por ventana. El Arquitecto alerta sobre este log.
      request.log.warn({ ip: request.ip }, 'login: la IP pasó del 50 % de su techo de fallos');
    }

    const body = loginRequestSchema.safeParse(request.body);
    if (!body.success) throw validationError('Envía el código de inscripción en `code`.');

    const user = await deps.db.user.findUnique({
      where: { loginId: hashEnrollmentCode(body.data.code) },
      include: { account: true },
    });
    if (!user?.account) throw unauthorized('Código de inscripción inválido.');

    await attempt.succeeded(user.account.id);
    const expiresAt = deps.now() + deps.tokenTtlMs;
    const token = signToken(
      { userId: user.id, accountId: user.account.id, expiresAt },
      deps.tokenSecret,
    );
    reply.setCookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'strict',
      path: '/',
      secure: deps.secureCookies ?? false,
      maxAge: Math.floor(deps.tokenTtlMs / 1000),
    });
    return { accountId: user.account.id, expiresAt };
  });

  // Siempre 204: borra la cookie y, si la sesión era válida, revoca el token hasta que venza (G2).
  app.post(LOGOUT_PATH, async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE_NAME];
    const claims = token ? verifyToken(token, deps.tokenSecret, deps.now()) : null;
    if (token && claims) {
      const hash = tokenHash(token);
      await deps.rateLimits.revokeSession(hash, claims.expiresAt);
      // Los WS de cuenta abiertos con este token se cierran con 4401.
      deps.events?.revoke(hash);
    }
    reply.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'strict',
      path: '/',
      secure: deps.secureCookies ?? false,
    });
    return reply.code(204).send();
  });

  app.post(ORDERS_PATH, async (request, reply) => {
    const claims = await authenticate(request, deps);
    // D-13: cuenta toda petición autenticada, antes de tocar la base o la cola de la cuenta.
    await deps.rateLimits.consumeOrder(claims.accountId);
    const body = placeOrderRequestSchema.safeParse(request.body);
    if (!body.success) throw validationError(z.prettifyError(body.error));

    // DEF-003: una cantidad que no cabe en `orders.quantity` no se puede guardar ni como orden
    // rechazada. Se responde 422 sin orden y queda el intento en el log y en `audit_logs`. Va
    // fuera de la transacción de la orden: si no, el 422 revertiría también la auditoría. Un
    // `amountUsd` que no cabe en `orders.amount_usd` (la misma escala) se trata igual (A4).
    const { quantity, amountUsd } = body.data;
    const size = quantity ?? amountUsd;
    if (size !== undefined && !fitsQuantityColumn(dec(size))) {
      const field = quantity === undefined ? 'amountUsd' : 'quantity';
      request.log.warn(
        { accountId: claims.accountId, [field]: String(size) },
        `orden rechazada sin guardar: ${field} no cabe en su columna (DEF-003)`,
      );
      await recordRefusedOrder(deps.db, {
        accountId: claims.accountId,
        userId: claims.userId,
        request: body.data,
        now: deps.now(),
      });
      throw invalidQuantity(
        quantity === undefined
          ? 'El monto tiene más decimales o dígitos de los que se pueden registrar (máximo 8 decimales).'
          : 'La cantidad tiene más decimales o dígitos de los que se pueden registrar (máximo 8 decimales).',
      );
    }

    const { order, replayed } = await placeOrder(deps, claims.accountId, body.data, request.log);
    // 201 si la orden se creó ahora; 200 si es la repetición de un `clientOrderId` ya usado.
    return reply.code(replayed ? 200 : 201).send(toOrderDto(order));
  });

  // Tarea 8: cierra la posición completa. Mismo límite D-13 que `POST /orders`: también es una
  // orden.
  app.post(CLOSE_POSITION_ROUTE, async (request, reply) => {
    const claims = await authenticate(request, deps);
    await deps.rateLimits.consumeOrder(claims.accountId);
    const positionId = idSchema.safeParse((request.params as { id?: unknown }).id);
    if (!positionId.success) throw validationError('El id de la posición debe ser un UUID.');
    const body = closePositionRequestSchema.safeParse(request.body);
    if (!body.success) throw validationError(z.prettifyError(body.error));

    const { order, replayed } = await closePosition(
      deps,
      claims.accountId,
      { positionId: positionId.data, clientOrderId: body.data.clientOrderId },
      request.log,
    );
    return reply.code(replayed ? 200 : 201).send(toOrderDto(order));
  });

  // D-42: fija el stop loss y el take profit. No es una orden: tiene su propio límite.
  app.put(POSITION_PROTECTION_ROUTE, async (request): Promise<Position> => {
    const claims = await authenticate(request, deps);
    await deps.rateLimits.consumeProtection(claims.accountId);
    const positionId = idSchema.safeParse((request.params as { id?: unknown }).id);
    if (!positionId.success) throw validationError('El id de la posición debe ser un UUID.');
    const body = positionProtectionRequestSchema.safeParse(request.body);
    if (!body.success) throw validationError(z.prettifyError(body.error));
    return setProtection(
      deps,
      claims.accountId,
      { positionId: positionId.data, ...body.data },
      request.log,
    );
  });

  app.get('/account', async (request) => {
    const claims = await authenticate(request, deps);
    return getAccountView(deps, claims.accountId);
  });

  app.get(ORDERS_PATH, async (request): Promise<OrdersResponse> => {
    const claims = await authenticate(request, deps);
    const query = ordersQuerySchema.safeParse(request.query);
    if (!query.success) throw validationError(z.prettifyError(query.error));
    return listOrders(deps, claims.accountId, query.data);
  });

  // L1 (Gerente, 2026-12-05): la misma lectura que `GET /account`, para que las dos pantallas
  // coincidan al centavo.
  app.get(POSITIONS_PATH, async (request): Promise<PositionsResponse> => {
    const claims = await authenticate(request, deps);
    const { positions } = await getAccountView(deps, claims.accountId);
    return { positions };
  });

  // D-25: ranking en vivo (con caché) o la foto de un corte.
  const leaderboard = new Leaderboard(deps);
  app.get(LEADERBOARD_PATH, async (request): Promise<LeaderboardResponse> => {
    const claims = await authenticate(request, deps);
    const query = leaderboardQuerySchema.safeParse(request.query);
    if (!query.success) throw validationError(z.prettifyError(query.error));
    return leaderboard.get(claims.accountId, query.data.cutoff);
  });
}
