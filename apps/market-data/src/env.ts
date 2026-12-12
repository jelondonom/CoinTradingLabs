import { z } from 'zod';

const booleanFlag = z.enum(['true', 'false']).default('false');
const webSocketUrl = z.string().regex(/^wss?:\/\/\S+$/, 'debe empezar por ws:// o wss://');
const httpUrl = z.string().regex(/^https?:\/\/\S+$/, 'debe empezar por http:// o https://');
const postgresUrl = z
  .string()
  .regex(/^postgres(ql)?:\/\/\S+$/, 'debe empezar por postgresql:// o postgres://');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  MARKET_DATA_HOST: z.string().min(1).default('0.0.0.0'),
  MARKET_DATA_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  FEED: z.enum(['mock', 'live', 'replay']).default('mock'),
  ALLOW_MOCK_FEED_IN_PRODUCTION: booleanFlag,
  MOCK_FEED_SEED: z.coerce.number().int().nonnegative().optional(),
  REPLAY_FILE: z.string().min(1).optional(),
  TICK_INTERVAL_MS: z.coerce.number().int().min(100).max(60_000).default(1000),
  BINANCE_SPOT_WS_URL: webSocketUrl.default('wss://stream.binance.com:9443'),
  BINANCE_FUTURES_WS_URL: webSocketUrl.default('wss://fstream.binance.com'),
  BINANCE_SPOT_REST_URL: httpUrl.default('https://api.binance.com'),
  BINANCE_FUTURES_REST_URL: httpUrl.default('https://fapi.binance.com'),
  MAX_TICKS_PER_SECOND: z.coerce.number().int().min(1).max(20).default(4),
  REDIS_URL: z.url().optional(),
  DATABASE_URL: postgresUrl.optional(),
});

const DEV_REDIS_URL = 'redis://localhost:6379';

export type FeedKind = 'mock' | 'live' | 'replay';

export type Env = {
  nodeEnv: 'development' | 'test' | 'production';
  logLevel: string;
  host: string;
  port: number;
  /**
   * `mock`: precios simulados. `live`: proveedor real. `replay`: mensajes reales grabados de
   * Binance, que no son precios actuales (paso 5).
   */
  feed: FeedKind;
  /** Grabación para `FEED=replay`. Sin valor, la incluida en `recordings/`. */
  replayFile?: string;
  /** Semilla opcional del feed simulado, para secuencias reproducibles. */
  mockFeedSeed?: number;
  tickIntervalMs: number;
  binanceSpotWsUrl: string;
  binanceFuturesWsUrl: string;
  /** APIs REST de Binance para el historial de velas (klines). */
  binanceSpotRestUrl: string;
  binanceFuturesRestUrl: string;
  /** Máximo de ticks por segundo y símbolo que se envían a los clientes. */
  maxTicksPerSecond: number;
  /** Redis donde se publica el último precio para el motor de trading. */
  redisUrl: string;
  /**
   * Postgres de la API: `instruments.tradable` (M3) y, desde el paso 4b, la tabla `candles`. Sin
   * ella (solo fuera de producción) todos los instrumentos se dan por operables.
   */
  databaseUrl?: string;
};

/** Valida las variables de entorno al arrancar. Lanza un error legible si algo falta. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Variables de entorno inválidas:\n${z.prettifyError(parsed.error)}`);
  }
  const env = parsed.data;
  // Ningún feed no real en producción sin orden del Gerente: el simulado y la repetición usan la
  // misma bandera (Gerente, P3 del paso 5).
  if (
    env.NODE_ENV === 'production' &&
    env.FEED !== 'live' &&
    env.ALLOW_MOCK_FEED_IN_PRODUCTION !== 'true'
  ) {
    throw new Error(
      'Variables de entorno inválidas:\n' +
        `FEED=${env.FEED} no se permite en producción. Usa FEED=live o, con orden explícita del ` +
        'Gerente, define ALLOW_MOCK_FEED_IN_PRODUCTION=true.',
    );
  }
  if (env.NODE_ENV === 'production' && !env.REDIS_URL) {
    throw new Error('Variables de entorno inválidas:\nEn producción REDIS_URL es obligatoria.');
  }
  if (env.NODE_ENV === 'production' && !env.DATABASE_URL) {
    throw new Error('Variables de entorno inválidas:\nEn producción DATABASE_URL es obligatoria.');
  }
  return {
    nodeEnv: env.NODE_ENV,
    logLevel: env.LOG_LEVEL,
    host: env.MARKET_DATA_HOST,
    port: env.MARKET_DATA_PORT,
    feed: env.FEED,
    ...(env.MOCK_FEED_SEED === undefined ? {} : { mockFeedSeed: env.MOCK_FEED_SEED }),
    ...(env.REPLAY_FILE === undefined ? {} : { replayFile: env.REPLAY_FILE }),
    tickIntervalMs: env.TICK_INTERVAL_MS,
    binanceSpotWsUrl: env.BINANCE_SPOT_WS_URL,
    binanceFuturesWsUrl: env.BINANCE_FUTURES_WS_URL,
    binanceSpotRestUrl: env.BINANCE_SPOT_REST_URL,
    binanceFuturesRestUrl: env.BINANCE_FUTURES_REST_URL,
    maxTicksPerSecond: env.MAX_TICKS_PER_SECOND,
    redisUrl: env.REDIS_URL ?? DEV_REDIS_URL,
    ...(env.DATABASE_URL === undefined ? {} : { databaseUrl: env.DATABASE_URL }),
  };
}
