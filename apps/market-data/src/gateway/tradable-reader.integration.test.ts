import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, POOL_MAX_CONNECTIONS } from '../db/pool.js';
import { prepareTestDatabase } from '../testing/test-database.js';
import { TradableReader, pgTradableSource } from './tradable-reader.js';

/** `instruments.tradable` contra Postgres real con las migraciones del Backend. */
const databaseUrl = await prepareTestDatabase('coin_md_test_tradable');

// Mismo SQL que `apps/api/prisma/README.md` ("Tests de base de market-data"), más AAPL.
const INSERT_INSTRUMENTS = `
INSERT INTO instruments (symbol, name, asset_class, price_precision, quantity_precision, min_quantity)
VALUES ('BTCUSD', 'Bitcoin', 'crypto', 2, 5, 0.00001),
       ('AAPL', 'Apple', 'stock', 2, 4, 0.0001)
ON CONFLICT (symbol) DO NOTHING`;

describe.skipIf(!databaseUrl)('instruments.tradable (M3)', () => {
  let pool: pg.Pool;
  const errors: string[] = [];

  beforeAll(async () => {
    pool = createPool(databaseUrl as string, {
      error: (_details, message) => errors.push(message),
    });
    await pool.query(INSERT_INSTRUMENTS);
  });
  afterAll(async () => {
    await pool?.end();
  });

  it('el pool respeta el máximo de 5 conexiones', () => {
    expect(pool.options.max).toBe(POOL_MAX_CONNECTIONS);
    expect(POOL_MAX_CONNECTIONS).toBe(5);
  });

  it('lee las columnas del contrato con sus tipos', async () => {
    const rows = await pgTradableSource(pool)();
    expect(rows).toEqual(
      expect.arrayContaining([
        { symbol: 'BTCUSD', tradable: true },
        { symbol: 'AAPL', tradable: true },
      ]),
    );
  });

  it('un instrumento deshabilitado en la base llega como no operable y vuelve al habilitarlo', async () => {
    const changes: Array<[string, boolean]> = [];
    const reader = new TradableReader({
      read: pgTradableSource(pool),
      onChange: (symbol, enabled) => changes.push([symbol, enabled]),
      logger: { error: () => {}, info: () => {} },
    });
    await reader.refresh();
    expect(changes).toEqual([]);

    await pool.query(`UPDATE instruments SET tradable = false WHERE symbol = 'AAPL'`);
    await reader.refresh();
    expect(changes).toEqual([['AAPL', false]]);
    expect(reader.isEnabled('AAPL')).toBe(false);
    expect(reader.isEnabled('BTCUSD')).toBe(true);

    await pool.query(`UPDATE instruments SET tradable = true WHERE symbol = 'AAPL'`);
    await reader.refresh();
    expect(changes).toEqual([
      ['AAPL', false],
      ['AAPL', true],
    ]);
    expect(errors).toEqual([]);
  });

  it('con la base inalcanzable la lectura falla y el lector conserva la lista', async () => {
    const url = new URL(databaseUrl as string);
    url.port = '1';
    const deadPool = createPool(url.href, { error: () => {} });
    let source = pgTradableSource(pool);
    const logged: string[] = [];
    const reader = new TradableReader({
      read: () => source(),
      onChange: () => {},
      logger: { error: (_d, message) => logged.push(message), info: () => {} },
    });
    await pool.query(`UPDATE instruments SET tradable = false WHERE symbol = 'AAPL'`);
    try {
      await reader.refresh();
      expect(reader.isEnabled('AAPL')).toBe(false);
      expect(reader.healthy).toBe(true);

      source = pgTradableSource(deadPool);
      await reader.refresh();
      expect(logged).toHaveLength(1);
      expect(reader.healthy).toBe(false);
      expect(reader.isEnabled('AAPL')).toBe(false);
    } finally {
      await pool.query(`UPDATE instruments SET tradable = true WHERE symbol = 'AAPL'`);
      await deadPool.end();
    }
  });
});
