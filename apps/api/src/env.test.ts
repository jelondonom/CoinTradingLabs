import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

describe('loadEnv', () => {
  it('usa valores por defecto en desarrollo', () => {
    const env = loadEnv({});
    expect(env.port).toBe(3000);
    expect(env.databaseUrl).toContain('localhost:5432');
    expect(env.redisUrl).toContain('localhost:6379');
  });

  it('DATABASE_POOL_MAX: 20 por defecto, entre 5 y 80 (DEF-006)', () => {
    expect(loadEnv({}).databasePoolMax).toBe(20);
    expect(loadEnv({ DATABASE_POOL_MAX: '30' }).databasePoolMax).toBe(30);
    for (const bad of ['4', '81', 'abc', '10.5']) {
      expect(() => loadEnv({ DATABASE_POOL_MAX: bad })).toThrow(/DATABASE_POOL_MAX/);
    }
  });

  it('rechaza un puerto inválido', () => {
    expect(() => loadEnv({ API_PORT: 'abc' })).toThrow(/API_PORT/);
  });

  it('exige DATABASE_URL y REDIS_URL en producción', () => {
    expect(() => loadEnv({ NODE_ENV: 'production' })).toThrow(/obligatorias/);
    const production = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://u:p@db:5432/coin',
      REDIS_URL: 'redis://redis:6379',
    };
    expect(() => loadEnv(production)).toThrow(/AUTH_TOKEN_SECRET/);
    const withSecret = { ...production, AUTH_TOKEN_SECRET: 'x'.repeat(32) };
    expect(() => loadEnv(withSecret)).toThrow(/API_ALLOWED_ORIGINS/);
    const env = loadEnv({ ...withSecret, API_ALLOWED_ORIGINS: 'https://coin.example' });
    expect(env.databaseUrl).toBe('postgresql://u:p@db:5432/coin');
    expect(env.authTokenSecret).toBe('x'.repeat(32));
    expect(env.allowedOrigins).toEqual(['https://coin.example']);
  });

  it('API_ALLOWED_ORIGINS: en desarrollo vale Vite (5173); acepta solo orígenes exactos', () => {
    expect(loadEnv({}).allowedOrigins).toEqual(['http://localhost:5173']);
    expect(loadEnv({ API_ALLOWED_ORIGINS: '' }).allowedOrigins).toEqual(['http://localhost:5173']);
    expect(
      loadEnv({ API_ALLOWED_ORIGINS: 'https://coin.example, https://staging.coin.example:8443' })
        .allowedOrigins,
    ).toEqual(['https://coin.example', 'https://staging.coin.example:8443']);
    for (const bad of ['coin.example', 'https://coin.example/', 'https://coin.example/app', '*']) {
      expect(() => loadEnv({ API_ALLOWED_ORIGINS: bad })).toThrow(/API_ALLOWED_ORIGINS/);
    }
  });

  it('rechaza un secreto corto y usa 7 días de sesión por defecto', () => {
    expect(() => loadEnv({ AUTH_TOKEN_SECRET: 'corto' })).toThrow(/AUTH_TOKEN_SECRET/);
    expect(loadEnv({}).authTokenTtlMs).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('un .env viejo con STALE_PRICE_AFTER_MS arranca igual: el umbral sale de shared (D-11)', () => {
    const env = loadEnv({ STALE_PRICE_AFTER_MS: '5000' });
    expect(env).not.toHaveProperty('stalePriceAfterMs');
  });

  it('límites de D-13: login 2.000 por IP y 10 por dispositivo cada 15 min; órdenes 30 por minuto y 1.000 por día; líneas 60 por minuto', () => {
    expect(loadEnv({}).rateLimits).toEqual({
      loginFailuresPer15Min: 2000,
      loginFailuresPerDevicePer15Min: 10,
      ordersPerMinute: 30,
      ordersPerDay: 1000,
      protectionsPerMinute: 60,
    });
    const tuned = loadEnv({
      RATE_LIMIT_LOGIN_FAILURES_PER_15_MIN: '3000',
      RATE_LIMIT_LOGIN_FAILURES_PER_DEVICE_PER_15_MIN: '5',
      RATE_LIMIT_ORDERS_PER_MINUTE: '20',
      RATE_LIMIT_ORDERS_PER_DAY: '500',
      RATE_LIMIT_PROTECTION_PER_MINUTE: '15',
    });
    expect(tuned.rateLimits).toEqual({
      loginFailuresPer15Min: 3000,
      loginFailuresPerDevicePer15Min: 5,
      ordersPerMinute: 20,
      ordersPerDay: 500,
      protectionsPerMinute: 15,
    });
    expect(() => loadEnv({ RATE_LIMIT_ORDERS_PER_MINUTE: '0' })).toThrow(
      /RATE_LIMIT_ORDERS_PER_MINUTE/,
    );
  });

  it('API_TRUST_PROXY: sin definir no confía en nadie; acepta solo IP o CIDR', () => {
    expect(loadEnv({}).trustProxy).toBe(false);
    expect(loadEnv({ API_TRUST_PROXY: '' }).trustProxy).toBe(false);
    expect(loadEnv({ API_TRUST_PROXY: '172.18.0.0/16, 10.0.0.5' }).trustProxy).toBe(
      '172.18.0.0/16,10.0.0.5',
    );
    expect(() => loadEnv({ API_TRUST_PROXY: 'true' })).toThrow(/API_TRUST_PROXY/);
  });
});
