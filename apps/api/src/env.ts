import { z } from 'zod';
import type { RateLimitConfig } from './modules/rate-limit/rate-limiter.js';

const DEV_DATABASE_URL = 'postgresql://coin:coin@localhost:5432/coin';
const DEV_REDIS_URL = 'redis://localhost:6379';
/** Solo para desarrollo local. En producción el secreto es obligatorio. */
const DEV_AUTH_TOKEN_SECRET = 'solo-desarrollo-local-no-usar-en-produccion';
/** Una entrada de `API_TRUST_PROXY`: la IP o la subred del proxy (Caddy). */
const trustedProxyEntry = z.union([z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()]);
/** Origen del frontend en desarrollo: Vite en el puerto 5173 hace de proxy del WS de cuenta. */
export const DEV_ALLOWED_ORIGINS = ['http://localhost:5173'];

/** `true` si el texto es un origen exacto (`https://dominio[:puerto]`), sin ruta ni barra final. */
function isOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value;
  } catch {
    return false;
  }
}

/** Lista separada por coma, sin espacios ni entradas vacías. */
function splitList(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  API_HOST: z.string().min(1).default('0.0.0.0'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.url().optional(),
  // DEF-006: conexiones del pool de Prisma de la API. Las órdenes usan como máximo 4 menos.
  DATABASE_POOL_MAX: z.coerce.number().int().min(5).max(80).default(20),
  REDIS_URL: z.url().optional(),
  AUTH_TOKEN_SECRET: z.string().min(32).optional(),
  AUTH_TOKEN_TTL_HOURS: z.coerce
    .number()
    .positive()
    .max(24 * 31)
    .default(24 * 7),
  API_TRUST_PROXY: z
    .string()
    .trim()
    .optional()
    .refine(
      (value) =>
        !value ||
        value.split(',').every((entry) => trustedProxyEntry.safeParse(entry.trim()).success),
      'API_TRUST_PROXY debe ser una lista de IP o CIDR separadas por coma.',
    ),
  API_ALLOWED_ORIGINS: z
    .string()
    .optional()
    .refine(
      (value) => splitList(value).every(isOrigin),
      'API_ALLOWED_ORIGINS debe ser una lista de orígenes (https://dominio) separados por coma.',
    ),
  RATE_LIMIT_LOGIN_FAILURES_PER_15_MIN: z.coerce.number().int().positive().default(2000),
  RATE_LIMIT_LOGIN_FAILURES_PER_DEVICE_PER_15_MIN: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_ORDERS_PER_MINUTE: z.coerce.number().int().positive().default(30),
  RATE_LIMIT_ORDERS_PER_DAY: z.coerce.number().int().positive().default(1000),
  RATE_LIMIT_PROTECTION_PER_MINUTE: z.coerce.number().int().positive().default(60),
});

export type Env = {
  nodeEnv: 'development' | 'test' | 'production';
  logLevel: string;
  host: string;
  port: number;
  databaseUrl: string;
  /** Conexiones del pool de Prisma (DEF-006). */
  databasePoolMax: number;
  redisUrl: string;
  /** Secreto con el que se firman los tokens de sesión. */
  authTokenSecret: string;
  authTokenTtlMs: number;
  /** IP o CIDR del proxy en el que se confía, o `false` si no hay proxy. */
  trustProxy: string | false;
  /** Orígenes que pueden abrir el WS de cuenta (cabecera `Origin`). */
  allowedOrigins: string[];
  /** Límites de peticiones en login y órdenes (D-13). */
  rateLimits: RateLimitConfig;
};

/** Valida las variables de entorno al arrancar. Lanza un error legible si algo falta. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Variables de entorno inválidas:\n${z.prettifyError(parsed.error)}`);
  }
  const env = parsed.data;

  // Los valores por defecto solo sirven para el Compose local.
  if (env.NODE_ENV === 'production' && (!env.DATABASE_URL || !env.REDIS_URL)) {
    throw new Error('En producción DATABASE_URL y REDIS_URL son obligatorias.');
  }
  if (env.NODE_ENV === 'production' && !env.AUTH_TOKEN_SECRET) {
    throw new Error('En producción AUTH_TOKEN_SECRET es obligatoria.');
  }
  const allowedOrigins = splitList(env.API_ALLOWED_ORIGINS);
  if (env.NODE_ENV === 'production' && allowedOrigins.length === 0) {
    throw new Error('En producción API_ALLOWED_ORIGINS es obligatoria (https://<dominio>).');
  }

  return {
    nodeEnv: env.NODE_ENV,
    logLevel: env.LOG_LEVEL,
    host: env.API_HOST,
    port: env.API_PORT,
    databaseUrl: env.DATABASE_URL ?? DEV_DATABASE_URL,
    databasePoolMax: env.DATABASE_POOL_MAX,
    redisUrl: env.REDIS_URL ?? DEV_REDIS_URL,
    authTokenSecret: env.AUTH_TOKEN_SECRET ?? DEV_AUTH_TOKEN_SECRET,
    authTokenTtlMs: env.AUTH_TOKEN_TTL_HOURS * 60 * 60 * 1000,
    trustProxy: env.API_TRUST_PROXY
      ? env.API_TRUST_PROXY.split(',')
          .map((entry) => entry.trim())
          .join(',')
      : false,
    allowedOrigins: allowedOrigins.length > 0 ? allowedOrigins : DEV_ALLOWED_ORIGINS,
    rateLimits: {
      loginFailuresPer15Min: env.RATE_LIMIT_LOGIN_FAILURES_PER_15_MIN,
      loginFailuresPerDevicePer15Min: env.RATE_LIMIT_LOGIN_FAILURES_PER_DEVICE_PER_15_MIN,
      ordersPerMinute: env.RATE_LIMIT_ORDERS_PER_MINUTE,
      ordersPerDay: env.RATE_LIMIT_ORDERS_PER_DAY,
      protectionsPerMinute: env.RATE_LIMIT_PROTECTION_PER_MINUTE,
    },
  };
}
