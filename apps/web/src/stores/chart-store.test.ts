import { afterEach, describe, expect, it, vi } from 'vitest';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** Con otro nombre, todos perderían sus indicadores, y las pruebas de QA no los encontrarían. */
const KEY = 'coin.chart';

function storageWith(text?: string): StorageLike {
  const data = new Map(text === undefined ? [] : [[KEY, text]]);
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

/** Carga el store como al abrir la página con ese almacenamiento. */
async function openWith(storage: StorageLike) {
  vi.stubGlobal('localStorage', storage);
  vi.resetModules();
  return (await import('./chart-store.js')).useChartStore;
}

/** Los indicadores y los altos que quedan al abrir la página con eso guardado. */
async function load(saved: unknown) {
  const store = await openWith(storageWith(JSON.stringify(saved)));
  const { indicators, paneWeights } = store.getState();
  return { indicators, paneWeights };
}

const ema = (period: number, color: number) => ({ id: 'ema', params: { period }, color });

afterEach(() => vi.unstubAllGlobals());

describe('gráfica guardada', () => {
  it('la primera vez no hay ningún indicador', async () => {
    const store = await openWith(storageWith());
    expect(store.getState()).toMatchObject({ indicators: [], paneWeights: [3] });
  });

  it('conserva el orden, los números y los colores', async () => {
    const saved = {
      indicators: [ema(50, 4), { id: 'macd', params: { fast: 5, slow: 35, signal: 5 }, color: 2 }],
      paneWeights: [2, 1.5],
    };
    expect(await load(saved)).toEqual(saved);
  });

  it('con solo el nombre, toma los números por defecto y el primer color libre', async () => {
    const { indicators, paneWeights } = await load({
      indicators: [{ id: 'rsi' }, { id: 'volume' }, { id: 'bollinger', params: { period: 10 } }],
    });
    expect(indicators).toEqual([
      { id: 'rsi', params: { period: 14 }, color: 1 },
      { id: 'volume', params: {}, color: 2 },
      { id: 'bollinger', params: { period: 10, multiplier: 2 }, color: 3 },
    ]);
    expect(paneWeights).toEqual([3, 1, 1]);
  });

  it.each([1, 201, 20.5, '30', null])('cambia un período de %o por el inicial', async (period) => {
    const { indicators } = await load({ indicators: [{ id: 'ema', params: { period } }] });
    expect(indicators).toEqual([ema(20, 1)]);
  });

  it('dos indicadores nunca comparten color', async () => {
    const { indicators } = await load({ indicators: [ema(20, 2), ema(50, 2), ema(100, 7)] });
    expect(indicators.map(({ color }) => color)).toEqual([2, 1, 3]);
  });

  it('salta los que no conoce y se queda con seis', async () => {
    const unknown = [{ id: 'ichimoku' }, { id: 'toString' }, { id: 7 }, null, 'ema', [ema(20, 1)]];
    const known = Array.from({ length: 8 }, (_, i) => ema(10 + i, 1));
    const { indicators } = await load({ indicators: [...unknown, ...known] });
    expect(indicators).toEqual([1, 2, 3, 4, 5, 6].map((color) => ema(9 + color, color)));
  });

  it.each([
    ['faltan', [3]],
    ['sobran', [3, 1, 1]],
    ['hay un cero', [3, 0]],
    ['hay uno que no es un número', [3, '1']],
    ['no son una lista', 3],
  ])('vuelve a los altos iniciales si %s', async (_case, paneWeights) => {
    expect(await load({ indicators: [{ id: 'rsi' }], paneWeights })).toMatchObject({
      paneWeights: [3, 1],
    });
  });

  it.each(['', '{', 'null', '7', '[]', '{"indicators":7}', '{"indicators":{"id":"rsi"}}'])(
    'si lo guardado es %o, abre sin indicadores',
    async (text) => {
      const store = await openWith(storageWith(text));
      expect(store.getState()).toMatchObject({ indicators: [], paneWeights: [3] });
    },
  );
});

describe('altos de los paneles', () => {
  it('quedan guardados con sus indicadores', async () => {
    const storage = storageWith(JSON.stringify({ indicators: [{ id: 'rsi' }, ema(50, 3)] }));
    const store = await openWith(storage);
    const { indicators } = store.getState();
    store.getState().setPaneWeights([2.5, 1.5]);
    expect((await openWith(storage)).getState()).toMatchObject({
      indicators,
      paneWeights: [2.5, 1.5],
    });
  });

  it('con el almacenamiento bloqueado cambian igual', async () => {
    const blocked = () => {
      throw new Error('SecurityError');
    };
    const store = await openWith({ getItem: blocked, setItem: blocked });
    expect(store.getState().indicators).toEqual([]);
    store.getState().setPaneWeights([2, 1]);
    expect(store.getState().paneWeights).toEqual([2, 1]);
  });
});
