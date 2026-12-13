import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

describe('loadEnv', () => {
  it('usa el feed simulado por defecto en desarrollo', () => {
    const env = loadEnv({});
    expect(env.feed).toBe('mock');
    expect(env.mockFeedSeed).toBeUndefined();
    expect(env.tickIntervalMs).toBe(1000);
  });

  it('lee FEED y MOCK_FEED_SEED', () => {
    expect(loadEnv({ FEED: 'live' }).feed).toBe('live');
    expect(loadEnv({ MOCK_FEED_SEED: '42' }).mockFeedSeed).toBe(42);
  });

  it('lee FEED=replay y REPLAY_FILE (paso 5)', () => {
    const env = loadEnv({ FEED: 'replay', REPLAY_FILE: 'grabacion.jsonl.gz' });
    expect(env.feed).toBe('replay');
    expect(env.replayFile).toBe('grabacion.jsonl.gz');
    expect(loadEnv({ FEED: 'replay' }).replayFile).toBeUndefined();
  });

  it('FEED=replay no arranca en producción sin la orden del Gerente (P3)', () => {
    const prod = {
      NODE_ENV: 'production',
      FEED: 'replay',
      REDIS_URL: 'redis://redis:6379',
      DATABASE_URL: 'postgresql://coin:clave@postgres:5432/coin',
    };
    expect(() => loadEnv(prod)).toThrow('FEED=replay no se permite en producción');
    expect(loadEnv({ ...prod, ALLOW_MOCK_FEED_IN_PRODUCTION: 'true' }).feed).toBe('replay');
  });

  it('rechaza un FEED desconocido', () => {
    expect(() => loadEnv({ FEED: 'yahoo' })).toThrow('Variables de entorno inválidas');
  });

  it('no arranca con feed simulado en producción', () => {
    expect(() => loadEnv({ NODE_ENV: 'production' })).toThrow('FEED=mock no se permite');
    expect(() => loadEnv({ NODE_ENV: 'production', FEED: 'mock' })).toThrow(
      'FEED=mock no se permite',
    );
  });

  it('permite el feed simulado en producción solo con autorización explícita', () => {
    const env = loadEnv({
      NODE_ENV: 'production',
      ALLOW_MOCK_FEED_IN_PRODUCTION: 'true',
      REDIS_URL: 'redis://redis:6379',
      DATABASE_URL: 'postgresql://coin:clave@postgres:5432/coin',
    });
    expect(env.feed).toBe('mock');
  });

  it('acepta FEED=live en producción', () => {
    const env = loadEnv({
      NODE_ENV: 'production',
      FEED: 'live',
      REDIS_URL: 'redis://redis:6379',
      DATABASE_URL: 'postgresql://coin:clave@postgres:5432/coin',
    });
    expect(env.feed).toBe('live');
    expect(env.redisUrl).toBe('redis://redis:6379');
    expect(env.databaseUrl).toBe('postgresql://coin:clave@postgres:5432/coin');
  });

  it('usa las APIs REST públicas de Binance por defecto y valida las URL', () => {
    const env = loadEnv({});
    expect(env.binanceSpotRestUrl).toBe('https://api.binance.com');
    expect(env.binanceFuturesRestUrl).toBe('https://fapi.binance.com');
    expect(loadEnv({ BINANCE_SPOT_REST_URL: 'http://127.0.0.1:9999' }).binanceSpotRestUrl).toBe(
      'http://127.0.0.1:9999',
    );
    expect(() => loadEnv({ BINANCE_FUTURES_REST_URL: 'wss://fstream.binance.com' })).toThrow(
      'Variables de entorno inválidas',
    );
  });

  it('en desarrollo usa el Redis local por defecto', () => {
    expect(loadEnv({}).redisUrl).toBe('redis://localhost:6379');
  });

  it('en producción exige REDIS_URL', () => {
    expect(() => loadEnv({ NODE_ENV: 'production', FEED: 'live' })).toThrow(
      'REDIS_URL es obligatoria',
    );
    expect(() => loadEnv({ REDIS_URL: 'no-es-una-url' })).toThrow('Variables de entorno inválidas');
  });

  it('en producción exige DATABASE_URL (M3 y velas en Postgres)', () => {
    expect(() =>
      loadEnv({ NODE_ENV: 'production', FEED: 'live', REDIS_URL: 'redis://redis:6379' }),
    ).toThrow('DATABASE_URL es obligatoria');
    expect(() => loadEnv({ DATABASE_URL: 'mysql://x' })).toThrow('Variables de entorno inválidas');
  });

  it('en desarrollo DATABASE_URL es opcional', () => {
    expect(loadEnv({}).databaseUrl).toBeUndefined();
    expect(loadEnv({ DATABASE_URL: 'postgres://coin:coin@localhost:5432/coin' }).databaseUrl).toBe(
      'postgres://coin:coin@localhost:5432/coin',
    );
  });
});
