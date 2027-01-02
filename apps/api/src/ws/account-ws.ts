import {
  ORDERS_DEFAULT_LIMIT,
  SESSION_COOKIE_NAME,
  WS_ACCOUNT_PATH,
  WS_CLOSE_UNAUTHORIZED,
  accountClientMessageSchema,
  parseWsMessage,
  type AccountServerMessage,
} from '@coin/shared';
import type { FastifyInstance } from 'fastify';
import { DEV_ALLOWED_ORIGINS } from '../env.js';
import { getAccountView } from '../modules/accounts/get-account.js';
import { readSession, tokenHash } from '../modules/auth/session.js';
import type { TradingDeps } from '../modules/deps.js';
import { toOrderDto } from '../modules/dto.js';
import type { AccountEvents } from './account-events.js';
import { WS_PING_EVERY_MS, cutIfSilent } from './heartbeat.js';

/** Máximo de `setTimeout` en Node (unos 24,8 días). Una sesión puede durar hasta 31. */
const MAX_TIMER_MS = 2 ** 31 - 1;
/** Mensajes del cliente que esperan al snapshot; los demás se descartan. */
const MAX_PENDING_MESSAGES = 10;
/** Cierre por error del servidor (RFC 6455). */
const WS_CLOSE_INTERNAL = 1011;

export type AccountWsDeps = TradingDeps & { events: AccountEvents };

/**
 * WS privado de cuenta (`/ws/account`, contrato `ws-account`).
 *
 * - `Origin` fuera de `allowedOrigins`, o sin `Origin` (B3) → 403 antes de abrir el WS.
 * - Sin sesión válida (cookie `coin_session` que falta, venció o fue revocada) → abre y cierra con
 *   4401, sin mensaje `error` antes. Con el WS abierto también cierra con 4401 cuando la sesión
 *   vence o cuando se hace logout con ese token.
 * - Al conectar, `account.snapshot` con la vista de `GET /account` y las últimas
 *   `ORDERS_DEFAULT_LIMIT` órdenes (D-27). Después, los eventos de cada orden que publica
 *   `place-order.ts`.
 * - Cada `pingEveryMs`, un `ping` del protocolo; a quien no lo contesta se le corta la conexión.
 */
export function registerAccountWs(
  app: FastifyInstance,
  deps: AccountWsDeps,
  pingEveryMs: number = WS_PING_EVERY_MS,
): void {
  const allowedOrigins = new Set(deps.allowedOrigins ?? DEV_ALLOWED_ORIGINS);

  app.get(
    WS_ACCOUNT_PATH,
    {
      websocket: true,
      preValidation: async (request, reply) => {
        const { origin } = request.headers;
        if (origin && allowedOrigins.has(origin)) return;
        request.log.warn({ origin: origin ?? null }, 'ws de cuenta: Origin no permitido');
        await reply.code(403).send();
      },
    },
    (socket, request) => {
      const cleanups: Array<() => void> = [];
      /** `true` desde que el servidor decide cerrar o el cliente cierra: ya no se manda nada. */
      let closed = false;
      const runCleanups = (): void => {
        closed = true;
        for (const cleanup of cleanups.splice(0)) cleanup();
      };
      /** Registra una limpieza; si el socket ya se cerró, la corre en el acto (nada queda colgado). */
      const addCleanup = (cleanup: () => void): void => {
        if (closed) cleanup();
        else cleanups.push(cleanup);
      };

      const send = (message: AccountServerMessage): void => {
        if (!closed) socket.send(JSON.stringify(message));
      };
      /**
       * Cierra desde el servidor. Limpia en el acto, sin esperar el evento `close`, que solo llega
       * cuando el cliente responde al cierre y la conexión termina.
       */
      const close = (code: number, reason: string): void => {
        if (closed) return;
        runCleanups();
        socket.close(code, reason);
      };
      socket.on('close', runCleanups);
      addCleanup(cutIfSilent(socket, pingEveryMs));

      // Los mensajes que lleguen antes del snapshot esperan a que salga: el snapshot siempre es
      // lo primero que recibe el cliente.
      let markReady!: () => void;
      const ready = new Promise<void>((resolve) => {
        markReady = resolve;
      });
      // Antes del snapshot se guardan como máximo `MAX_PENDING_MESSAGES`; el resto se descarta,
      // para que un cliente no acumule memoria mientras espera la cola de la cuenta.
      let pending = 0;
      let isReady = false;
      socket.on('message', (raw) => {
        if (!isReady && ++pending > MAX_PENDING_MESSAGES) return;
        void ready.then(() => {
          const message = parseWsMessage(accountClientMessageSchema, raw.toString());
          if (!message) {
            send({ type: 'error', code: 'invalid_message', message: 'Mensaje fuera de contrato.' });
            return;
          }
          send({ type: 'pong', ts: deps.now() });
        });
      });

      void (async () => {
        const token = request.cookies[SESSION_COOKIE_NAME];
        // Se escucha el logout ANTES de validar la sesión: si llega mientras se consulta la lista
        // negra, el aviso no se pierde.
        if (token) {
          addCleanup(
            deps.events.onRevoke(tokenHash(token), () =>
              close(WS_CLOSE_UNAUTHORIZED, 'session revoked'),
            ),
          );
        }
        const session = await readSession(token, deps);
        if (!session) return close(WS_CLOSE_UNAUTHORIZED, 'unauthorized');
        const { accountId, expiresAt } = session.claims;

        // Vencimiento con el WS abierto. Un `setTimeout` de más de ~24,8 días se dispararía de
        // inmediato, así que se reprograma por tramos.
        let expiryTimer: NodeJS.Timeout | undefined;
        const scheduleExpiry = (): void => {
          const remaining = expiresAt - deps.now();
          if (remaining <= 0) return close(WS_CLOSE_UNAUTHORIZED, 'session expired');
          const delay = Math.min(remaining, MAX_TIMER_MS);
          expiryTimer = setTimeout(
            () =>
              delay < remaining
                ? scheduleExpiry()
                : close(WS_CLOSE_UNAUTHORIZED, 'session expired'),
            delay,
          );
        };
        scheduleExpiry();
        addCleanup(() => clearTimeout(expiryTimer));
        if (closed) return;

        // En la cola de la cuenta: ninguna orden de esta cuenta se ejecuta entre el snapshot y la
        // suscripción, así que no se pierde ni se repite ningún evento.
        await deps.queue.run(accountId, async () => {
          const [view, orders] = await Promise.all([
            getAccountView(deps, accountId),
            deps.db.order.findMany({
              where: { accountId },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: ORDERS_DEFAULT_LIMIT,
            }),
          ]);
          if (closed) return;
          send({
            type: 'account.snapshot',
            account: view.account,
            positions: view.positions,
            orders: orders.map(toOrderDto),
          });
          addCleanup(deps.events.subscribe(accountId, send));
        });
        isReady = true;
        markReady();
      })().catch((error: unknown) => {
        request.log.error({ err: error }, 'ws de cuenta: no se pudo armar el snapshot');
        send({ type: 'error', code: 'internal', message: 'Error interno del servidor.' });
        close(WS_CLOSE_INTERNAL, 'internal error');
      });
    },
  );
}
