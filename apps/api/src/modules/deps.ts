import type { Db } from '../db/prisma.js';
import type { AccountEvents } from '../ws/account-events.js';
import type { AccountQueue } from './orders/account-queue.js';
import type { InstrumentCache } from './orders/instrument-cache.js';
import type { OrderSlots } from './orders/order-slots.js';
import type { ProtectionListener } from './orders/protection-watcher.js';
import type { TickSource } from './orders/tick-source.js';
import type { TradingRateLimits } from './rate-limit/rate-limiter.js';

/** Dependencias de los módulos de trading. Se inyectan para poder probarlos. */
export type TradingDeps = {
  db: Db;
  ticks: TickSource;
  queue: AccountQueue;
  /** Hora del servidor, en milisegundos desde epoch. */
  now: () => number;
  tokenSecret: string;
  /** Duración de la sesión. */
  tokenTtlMs: number;
  /**
   * `Secure` en las cookies `coin_session` y `coin_device`. Una sola condición para las dos, para
   * que nunca se separen: `NODE_ENV=production` (staging y producción, siempre con HTTPS). Sin
   * definir, `false`, como en desarrollo local por http.
   */
  secureCookies?: boolean;
  /** Límites de peticiones en login y órdenes (D-13). */
  rateLimits: TradingRateLimits;
  /**
   * Eventos del WS de cuenta. Opcional para quien arma las dependencias a mano (arnés de QA):
   * `buildApp` pone uno en memoria si falta.
   */
  events?: AccountEvents;
  /**
   * Orígenes que pueden abrir el WS de cuenta (`API_ALLOWED_ORIGINS`). Sin definir, el de
   * desarrollo (`DEV_ALLOWED_ORIGINS`, Vite en el puerto 5173).
   */
  allowedOrigins?: string[];
  /**
   * Fila de órdenes (DEF-006): cuántas transacciones de orden corren a la vez. `buildApp` pone una
   * para el pool por defecto si falta; sin ella (arnés armado a mano) no hay límite.
   */
  orderSlots?: OrderSlots;
  /** Catálogo de instrumentos en memoria (DEF-006, P3). Sin él se lee en cada orden. */
  instruments?: InstrumentCache;
  /** Vigilante de stop loss y take profit (D-42). Sin él las líneas se guardan y no se disparan. */
  protections?: ProtectionListener;
};
