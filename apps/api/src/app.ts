import { type ApiError, type HealthResponse } from '@coin/shared';
import cookie from '@fastify/cookie';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { AppError, internalError, notFound, validationError } from './errors/app-error.js';
import type { TradingDeps } from './modules/deps.js';
import { registerTradingRoutes } from './modules/routes.js';
import { DEFAULT_POOL_MAX } from './db/prisma.js';
import { InstrumentCache } from './modules/orders/instrument-cache.js';
import { OrderSlots, orderSlotsFor } from './modules/orders/order-slots.js';
import { MemoryAccountEvents } from './ws/account-events.js';
import { registerAccountWs } from './ws/account-ws.js';

/** Devuelve `true` si la dependencia responde. */
export type HealthCheck = () => Promise<boolean>;

export type AppOptions = {
  logLevel?: string;
  /**
   * Destino de los logs (por defecto, la salida estándar). Sirve para que un test lea lo que la
   * API escribe, por ejemplo el `warn` de G-B. Solo se usa con `logLevel`.
   */
  logStream?: { write(line: string): void };
  checks: Record<string, HealthCheck>;
  /** Tiempo máximo por chequeo de salud. */
  checkTimeoutMs?: number;
  /** Dependencias de trading. Sin ellas solo se sirve `/health`. */
  trading?: TradingDeps;
  /**
   * IP o CIDR del proxy en el que se confía, separadas por coma (`API_TRUST_PROXY`). Detrás de
   * Caddy hace falta para que `request.ip` sea la del cliente y no la del proxy.
   */
  trustProxy?: string | false;
};

/** Responde un error con la forma del contrato (`apiErrorSchema`). */
function sendError(reply: FastifyReply, error: AppError): FastifyReply {
  const body: ApiError = { error: { code: error.code, message: error.message } };
  return reply.code(error.statusCode).headers(error.headers).send(body);
}

/**
 * `true` si Fastify rechazó la petición al leer o validar el cuerpo, antes de la ruta: JSON
 * inválido, cuerpo demasiado grande, `Content-Type` sin parser o URL mal formada. Para el
 * contrato todos son `validation_error` (400). Cualquier otro error que no sea un `AppError` es un
 * 500: así un 4xx desconocido nunca se disfraza de error del cliente.
 */
function isRequestBodyError(error: unknown): boolean {
  const { code, statusCode, validation } = error as {
    code?: unknown;
    statusCode?: unknown;
    validation?: unknown;
  };
  if (validation !== undefined) return true;
  if (typeof code === 'string' && (code.startsWith('FST_ERR_CTP_') || code === 'FST_ERR_BAD_URL')) {
    return true;
  }
  // El JSON mal formado llega como un `SyntaxError` con estado 400 y sin código de Fastify.
  return statusCode === 400;
}

/**
 * DEF-007 (Gerente, 2026-12-13): ninguna respuesta de la API se guarda en un caché, ni del
 * navegador ni intermedio. Va en todas, también en errores, `/health` y rutas inexistentes, para que
 * una ruta nueva quede cubierta sin que nadie se acuerde. Una ruta que necesite caché se excluye a
 * propósito, con decisión del Gerente.
 */
export const API_CACHE_CONTROL = 'private, no-store';

async function runCheck(check: HealthCheck, timeoutMs: number): Promise<'up' | 'down'> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return (await Promise.race([check(), timeout])) ? 'up' : 'down';
  } catch {
    return 'down';
  } finally {
    clearTimeout(timer);
  }
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const { checks, checkTimeoutMs = 2000 } = options;
  const app = Fastify({
    logger: options.logLevel
      ? { level: options.logLevel, ...(options.logStream && { stream: options.logStream }) }
      : false,
    trustProxy: options.trustProxy ?? false,
  });

  // Primero que todo: cubre las rutas, los errores y el 404 de Fastify.
  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('cache-control', API_CACHE_CONTROL);
    return payload;
  });

  await app.register(cookie);
  await app.register(websocket);

  app.setErrorHandler((error, request, reply) => {
    // Los errores de la API conservan su código y su estado (401, 404, 422, 429…).
    if (error instanceof AppError) return sendError(reply, error);
    if (isRequestBodyError(error)) return sendError(reply, validationError('Petición inválida.'));
    request.log.error({ err: error }, 'error no controlado');
    return sendError(reply, internalError());
  });

  app.setNotFoundHandler((_request, reply) => sendError(reply, notFound('La ruta no existe.')));

  if (options.trading) {
    // Un solo hub de eventos para las rutas (órdenes y logout) y el WS de cuenta.
    const trading = {
      ...options.trading,
      events:
        options.trading.events ??
        new MemoryAccountEvents((error) =>
          app.log.error({ err: error }, 'ws de cuenta: un oyente falló'),
        ),
      // DEF-006: si quien arma las dependencias no trae fila ni catálogo, los del pool por defecto.
      orderSlots: options.trading.orderSlots ?? new OrderSlots(orderSlotsFor(DEFAULT_POOL_MAX)),
      instruments:
        options.trading.instruments ?? new InstrumentCache(options.trading.db, options.trading.now),
    };
    registerTradingRoutes(app, trading);
    registerAccountWs(app, trading);
  }

  app.get('/health', async (_request, reply) => {
    const entries = await Promise.all(
      Object.entries(checks).map(
        async ([name, check]) => [name, await runCheck(check, checkTimeoutMs)] as const,
      ),
    );
    const healthy = entries.every(([, status]) => status === 'up');
    const body: HealthResponse = {
      status: healthy ? 'ok' : 'degraded',
      service: 'api',
      uptimeSeconds: Math.round(process.uptime()),
      checks: Object.fromEntries(entries),
    };
    return reply.code(healthy ? 200 : 503).send(body);
  });

  return app;
}
