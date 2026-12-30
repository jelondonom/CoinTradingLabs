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

describe('cambios', () => {
  /** Abre la gráfica con esos indicadores. `saved` lee lo que quedó guardado. */
  async function openGiven(...indicators: object[]) {
    const storage = storageWith(JSON.stringify({ indicators }));
    const store = await openWith(storage);
    return {
      ...store.getState(),
      now: () => store.getState(),
      saved: () => JSON.parse(storage.getItem(KEY)!),
    };
  }

  it('uno nuevo entra al final, con sus números iniciales y el primer color libre', async () => {
    const { addIndicator, now, saved } = await openGiven(ema(50, 1), ema(100, 3));
    addIndicator('bollinger');
    const bollinger = { id: 'bollinger', params: { period: 20, multiplier: 2 }, color: 2 };
    expect(now().indicators).toEqual([ema(50, 1), ema(100, 3), bollinger]);
    expect(saved()).toEqual({ indicators: now().indicators, paneWeights: [3] });
  });

  it('caben seis', async () => {
    const { addIndicator, now } = await openGiven();
    for (let i = 0; i < 8; i++) addIndicator('sma');
    expect(now().indicators.map(({ color }) => color)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('el que tiene panel recibe la misma parte del alto, aunque se hayan movido los divisores', async () => {
    const { addIndicator, setPaneWeights, now } = await openGiven();
    addIndicator('rsi');
    expect(now().paneWeights).toEqual([3, 1]);
    // El precio queda en la mitad del alto. Al llegar el segundo, este ocupa un quinto.
    setPaneWeights([2, 2]);
    addIndicator('macd');
    expect(now().paneWeights).toEqual([2, 2, 1]);
    setPaneWeights([10, 5, 5]);
    addIndicator('adx');
    expect(now().paneWeights).toEqual([10, 5, 5, 4]);
  });

  it('al quitar uno se va su panel, y los demás no cambian', async () => {
    const { removeIndicator, setPaneWeights, now, saved } = await openGiven(
      { id: 'rsi', color: 1 },
      ema(20, 2),
      { id: 'volume', color: 3 },
      { id: 'adx', color: 4 },
    );
    setPaneWeights([4, 1, 2, 3]);
    removeIndicator(3);
    expect(now().indicators.map(({ color }) => color)).toEqual([1, 2, 4]);
    expect(now().paneWeights).toEqual([4, 1, 3]);
    removeIndicator(2);
    expect(now().paneWeights).toEqual([4, 1, 3]);
    expect(saved().paneWeights).toEqual([4, 1, 3]);
  });

  it('cambia los números de uno solo, o lo oculta, y al recargar sigue igual', async () => {
    const { changeIndicator, saved } = await openGiven(ema(20, 1), ema(20, 2));
    changeIndicator(2, { params: { period: 50 } });
    changeIndicator(1, { hidden: true });
    const hidden = saved();
    changeIndicator(1, { hidden: false });
    const shown = saved();
    expect((await load(hidden)).indicators).toEqual([{ ...ema(20, 1), hidden: true }, ema(50, 2)]);
    expect((await load(shown)).indicators).toEqual([ema(20, 1), ema(50, 2)]);
  });

  it('un indicador guardado con "hidden" raro se ve', async () => {
    const { indicators } = await load({ indicators: [{ ...ema(20, 1), hidden: 'sí' }] });
    expect(indicators).toEqual([ema(20, 1)]);
  });

  it('ni un panel ampliado ni los objetos abiertos se guardan', async () => {
    const { setSoloPane, setObjectsOpen, setPaneWeights, now, saved } = await openGiven({
      id: 'rsi',
      color: 1,
    });
    setSoloPane(1);
    setObjectsOpen(true);
    setPaneWeights([2, 2]);
    expect(now()).toMatchObject({ soloPane: 1, objectsOpen: true });
    expect(Object.keys(saved())).toEqual(['indicators', 'paneWeights']);
  });

  it('elegir una temporalidad cierra los objetos: en celular tapan la gráfica', async () => {
    const { setObjectsOpen, setInterval, now } = await openGiven();
    setObjectsOpen(true);
    setInterval('5m');
    expect(now()).toMatchObject({ interval: '5m', objectsOpen: false });
  });

  it('se vuelven a ver todos si se quita el ampliado o llega otro panel, y nada más', async () => {
    const given = [{ id: 'rsi', color: 1 }, ema(20, 2), { id: 'adx', color: 3 }];
    const { setSoloPane, addIndicator, removeIndicator, now } = await openGiven(...given);
    setSoloPane(1);
    addIndicator('sma');
    removeIndicator(2);
    removeIndicator(3);
    expect(now().soloPane).toBe(1);
    addIndicator('volume');
    expect(now().soloPane).toBeNull();
    setSoloPane(1);
    removeIndicator(1);
    expect(now().soloPane).toBeNull();
  });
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
