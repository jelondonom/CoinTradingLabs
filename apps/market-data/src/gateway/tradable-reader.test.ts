import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SELECT_TRADABLE,
  TradableReader,
  pgTradableSource,
  type TradableRow,
} from './tradable-reader.js';

function setup(read: () => Promise<readonly TradableRow[]>) {
  const changes: Array<[string, boolean]> = [];
  const errors: string[] = [];
  const infos: string[] = [];
  const reader = new TradableReader({
    read,
    onChange: (symbol, enabled) => changes.push([symbol, enabled]),
    logger: {
      error: (_details, message) => errors.push(message),
      info: (_details, message) => infos.push(message),
    },
    intervalMs: 30_000,
  });
  return { reader, changes, errors, infos };
}

describe('TradableReader (M3)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('antes de leer, y sin fila en la tabla, todo instrumento es operable', async () => {
    const { reader, changes } = setup(async () => [{ symbol: 'BTCUSD', tradable: true }]);
    expect(reader.isEnabled('AAPL')).toBe(true);
    await reader.start();
    expect(reader.isEnabled('AAPL')).toBe(true);
    expect(changes).toEqual([]);
    reader.stop();
  });

  it('avisa solo cuando un instrumento cambia, y vuelve a avisar al habilitarlo', async () => {
    let rows: TradableRow[] = [
      { symbol: 'AAPL', tradable: false },
      { symbol: 'BTCUSD', tradable: true },
    ];
    const { reader, changes } = setup(async () => rows);
    await reader.start();
    expect(changes).toEqual([['AAPL', false]]);
    expect(reader.isEnabled('AAPL')).toBe(false);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(changes).toHaveLength(1);

    rows = [{ symbol: 'AAPL', tradable: true }];
    await vi.advanceTimersByTimeAsync(30_000);
    expect(changes).toEqual([
      ['AAPL', false],
      ['AAPL', true],
    ]);
    reader.stop();
  });

  it('si la lectura falla conserva la última lista y registra la caída y la vuelta una vez', async () => {
    let fail = false;
    const { reader, changes, errors, infos } = setup(async () => {
      if (fail) throw new Error('base caída');
      return [{ symbol: 'AAPL', tradable: false }];
    });
    await reader.start();
    fail = true;
    await vi.advanceTimersByTimeAsync(90_000);
    expect(reader.isEnabled('AAPL')).toBe(false);
    expect(errors).toHaveLength(1);
    fail = false;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(infos.filter((m) => m.startsWith('vuelve'))).toHaveLength(1);
    expect(changes).toEqual([['AAPL', false]]);
    reader.stop();
  });

  it('la primera lectura no lanza aunque la base falle', async () => {
    const { reader, errors } = setup(async () => Promise.reject(new Error('sin base')));
    await expect(reader.start()).resolves.toBeUndefined();
    expect(errors).toHaveLength(1);
    expect(reader.isEnabled('BTCUSD')).toBe(true);
    reader.stop();
  });

  it('ignora símbolos fuera del catálogo', async () => {
    const { reader, changes } = setup(async () => [{ symbol: 'NOEXISTE', tradable: false }]);
    await reader.start();
    expect(changes).toEqual([]);
    reader.stop();
  });

  it('no abre una segunda lectura mientras la anterior sigue en curso', async () => {
    let calls = 0;
    let release: (rows: TradableRow[]) => void = () => {};
    const { reader } = setup(() => {
      calls++;
      return new Promise((resolve) => {
        release = resolve;
      });
    });
    const first = reader.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toBe(1);
    release([]);
    await first;
    reader.stop();
  });

  it('pgTradableSource usa solo la consulta del contrato', async () => {
    const query = vi.fn(async () => ({ rows: [{ symbol: 'AAPL', tradable: true }] }));
    await expect(pgTradableSource({ query })()).resolves.toEqual([
      { symbol: 'AAPL', tradable: true },
    ]);
    expect(query).toHaveBeenCalledWith(SELECT_TRADABLE);
  });
});
