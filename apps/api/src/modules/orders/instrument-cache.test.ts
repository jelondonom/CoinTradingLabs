import { describe, expect, it, vi } from 'vitest';
import type { Db } from '../../db/prisma.js';
import { InstrumentCache } from './instrument-cache.js';

function fakeDb(rows: Array<{ symbol: string; tradable: boolean }>) {
  const findMany = vi.fn(async () => rows.map((row) => ({ ...row })));
  return { db: { instrument: { findMany } } as unknown as Db, findMany };
}

describe('InstrumentCache (DEF-006, P3)', () => {
  it('lee el catálogo una vez y lo recarga al pasar 30 s', async () => {
    let now = 0;
    const rows = [{ symbol: 'BTCUSD', tradable: true }];
    const { db, findMany } = fakeDb(rows);
    const cache = new InstrumentCache(db, () => now);

    expect(await cache.get('BTCUSD')).toMatchObject({ tradable: true });
    now = 29_999;
    rows[0] = { symbol: 'BTCUSD', tradable: false };
    expect(await cache.get('BTCUSD')).toMatchObject({ tradable: true });
    expect(findMany).toHaveBeenCalledTimes(1);

    now = 30_000;
    expect(await cache.get('BTCUSD')).toMatchObject({ tradable: false });
    expect(await cache.get('ETHUSD')).toBeUndefined();
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('varias órdenes a la vez provocan una sola lectura', async () => {
    const { db, findMany } = fakeDb([{ symbol: 'BTCUSD', tradable: true }]);
    const cache = new InstrumentCache(db, () => 0);
    await Promise.all(Array.from({ length: 10 }, () => cache.get('BTCUSD')));
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('si la lectura falla, la siguiente vuelve a intentar', async () => {
    const findMany = vi
      .fn()
      .mockRejectedValueOnce(new Error('sin base'))
      .mockResolvedValueOnce([{ symbol: 'BTCUSD', tradable: true }]);
    const cache = new InstrumentCache({ instrument: { findMany } } as unknown as Db, () => 0);
    await expect(cache.get('BTCUSD')).rejects.toThrow('sin base');
    expect(await cache.get('BTCUSD')).toMatchObject({ tradable: true });
  });
});
