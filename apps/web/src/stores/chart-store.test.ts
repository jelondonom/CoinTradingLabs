import { afterEach, describe, expect, it, vi } from 'vitest';
import { blockedStorage, fakeStorage, type StorageLike } from '../testing/fake-storage.js';

/** Con otro nombre, todos perderían sus indicadores, y las pruebas de QA no los encontrarían. */
const KEY = 'coin.chart';

const storageWith = (text: string) => fakeStorage({ [KEY]: text });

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
    const store = await openWith(fakeStorage());
    expect(store.getState()).toMatchObject({ indicators: [], paneWeights: [3] });
  });

  it('abre en 1m y, al recargar, en la temporalidad elegida (DEF-019)', async () => {
    const storage = fakeStorage();
    const store = await openWith(storage);
    expect(store.getState().interval).toBe('1m');
    store.getState().setInterval('5m');
    expect((await openWith(storage)).getState().interval).toBe('5m');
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
    const store = await openWith(blockedStorage);
    expect(store.getState().indicators).toEqual([]);
    store.getState().setPaneWeights([2, 1]);
    expect(store.getState().paneWeights).toEqual([2, 1]);
  });
});

describe('dibujos', () => {
  const line = (price: number) => ({
    tool: 'horizontal' as const,
    points: [{ time: 1_798_700_400_000, price }],
  });

  /** Abre la página con ese almacenamiento, en una pestaña del navegador. */
  async function openTab(storage: StorageLike) {
    const page = new EventTarget();
    vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
    const store = await openWith(storage);
    return {
      ...store.getState(),
      now: () => store.getState(),
      drawn: () => store.getState().drawings,
      /** El aviso que da el navegador cuando otra pestaña guarda algo. */
      changedInAnotherTab: (key: string) =>
        page.dispatchEvent(Object.assign(new Event('storage'), { key })),
    };
  }

  it('cada símbolo tiene los suyos, y siguen ahí al recargar', async () => {
    const storage = fakeStorage();
    const { addDrawing, drawn } = await openTab(storage);
    addDrawing('BTCUSD', line(47_000));
    addDrawing('AAPL', line(230));
    addDrawing('BTCUSD', line(48_000));
    expect(drawn()).toMatchObject({
      BTCUSD: [
        { id: 1, ...line(47_000) },
        { id: 2, ...line(48_000) },
      ],
      AAPL: [{ id: 1, ...line(230) }],
      ETHUSD: [],
    });
    expect((await openTab(storage)).drawn()).toEqual(drawn());
  });

  it('caben treinta por símbolo', async () => {
    const { addDrawing, drawn } = await openTab(fakeStorage());
    for (let price = 1; price <= 32; price++) addDrawing('BTCUSD', line(price));
    addDrawing('AAPL', line(230));
    expect(drawn().BTCUSD.at(-1)).toEqual({ id: 30, ...line(30) });
    expect(drawn().BTCUSD).toHaveLength(30);
    expect(drawn().AAPL).toHaveLength(1);
  });

  it('al borrar uno, los demás conservan su `id` y el que llega no toma el de otro', async () => {
    const storage = fakeStorage();
    const { addDrawing, removeDrawing, drawn } = await openTab(storage);
    for (const price of [1, 2, 3]) addDrawing('BTCUSD', line(price));
    removeDrawing('BTCUSD', 2);
    addDrawing('BTCUSD', line(4));
    expect(drawn().BTCUSD.map(({ id }) => id)).toEqual([1, 3, 4]);
    expect((await openTab(storage)).drawn()).toEqual(drawn());
  });

  it('borrarlos todos deja quietos los de otros símbolos', async () => {
    const storage = fakeStorage();
    const { addDrawing, clearDrawings, drawn } = await openTab(storage);
    addDrawing('BTCUSD', line(1));
    addDrawing('BTCUSD', line(2));
    addDrawing('AAPL', line(230));
    clearDrawings('BTCUSD');
    expect(drawn()).toMatchObject({ BTCUSD: [], AAPL: [line(230)] });
    expect((await openTab(storage)).drawn()).toEqual(drawn());
  });

  it('mueve, nombra u oculta uno solo, y al recargar sigue igual', async () => {
    const storage = fakeStorage();
    const { addDrawing, changeDrawing, drawn } = await openTab(storage);
    addDrawing('BTCUSD', line(1));
    addDrawing('BTCUSD', line(2));
    changeDrawing('BTCUSD', 2, { name: 'Soporte' });
    changeDrawing('BTCUSD', 2, { points: line(3).points });
    changeDrawing('BTCUSD', 2, { hidden: true });
    expect(drawn().BTCUSD).toEqual([
      { id: 1, ...line(1) },
      { id: 2, ...line(3), name: 'Soporte', hidden: true },
    ]);
    expect((await openTab(storage)).drawn()).toEqual(drawn());
    changeDrawing('BTCUSD', 2, { hidden: false });
    expect((await openTab(storage)).drawn().BTCUSD[1]).not.toHaveProperty('hidden');
  });

  it('el que llega queda elegido y vuelve el cursor. Al recargar, ninguno está elegido', async () => {
    const storage = fakeStorage();
    const { setDrawingTool, addDrawing, now } = await openTab(storage);
    setDrawingTool('horizontal');
    addDrawing('BTCUSD', line(1));
    addDrawing('BTCUSD', line(2));
    expect(now()).toMatchObject({ drawingTool: null, selectedDrawing: 2 });
    setDrawingTool('trend');
    expect(now()).toMatchObject({ drawingTool: 'trend', selectedDrawing: null });
    expect((await openTab(storage)).now()).toMatchObject({
      drawingTool: null,
      selectedDrawing: null,
    });
  });

  it('el elegido deja de estarlo si se borra o se oculta, no si le pasa a otro', async () => {
    const { addDrawing, removeDrawing, changeDrawing, clearDrawings, selectDrawing, now } =
      await openTab(fakeStorage());
    for (const price of [1, 2, 3, 4]) addDrawing('BTCUSD', line(price));
    selectDrawing(3);
    removeDrawing('BTCUSD', 4);
    changeDrawing('BTCUSD', 2, { hidden: true });
    changeDrawing('BTCUSD', 3, { name: 'Soporte' });
    expect(now().selectedDrawing).toBe(3);
    changeDrawing('BTCUSD', 3, { hidden: true });
    expect(now().selectedDrawing).toBeNull();
    selectDrawing(1);
    removeDrawing('BTCUSD', 1);
    expect(now().selectedDrawing).toBeNull();
    selectDrawing(2);
    clearDrawings('BTCUSD');
    expect(now().selectedDrawing).toBeNull();
  });

  it('para dibujar o elegir uno se ve el precio: un indicador ampliado deja de estarlo', async () => {
    const { addDrawing, setSoloPane, setDrawingTool, selectDrawing, now } =
      await openTab(fakeStorage());
    addDrawing('BTCUSD', line(1));
    setSoloPane(1);
    setDrawingTool(null);
    selectDrawing(null);
    expect(now().soloPane).toBe(1);
    setDrawingTool('trend');
    expect(now()).toMatchObject({ soloPane: null, drawingTool: 'trend' });
    setSoloPane(1);
    selectDrawing(1);
    expect(now()).toMatchObject({ soloPane: null, selectedDrawing: 1 });
    setSoloPane(0);
    setDrawingTool('horizontal');
    selectDrawing(1);
    expect(now().soloPane).toBe(0);
  });

  it('en celular, una herramienta cierra el árbol, que está en el lugar de la gráfica', async () => {
    const { setObjectsOpen, setDrawingTool, now } = await openTab(fakeStorage());
    setObjectsOpen(true);
    setDrawingTool(null);
    expect(now().objectsOpen).toBe(true);
    setDrawingTool('trend');
    expect(now().objectsOpen).toBe(false);
  });

  it('al ampliar un indicador se sueltan la herramienta y el elegido, que no se verían', async () => {
    const { addDrawing, setSoloPane, setDrawingTool, now } = await openTab(fakeStorage());
    addDrawing('BTCUSD', line(1));
    for (const soloPane of [0, null] as const) setSoloPane(soloPane);
    expect(now().selectedDrawing).toBe(1);
    setSoloPane(1);
    expect(now().selectedDrawing).toBeNull();
    setDrawingTool('trend');
    setSoloPane(0);
    expect(now().drawingTool).toBe('trend');
    setSoloPane(2);
    expect(now().drawingTool).toBeNull();
  });

  it('van aparte de los indicadores: dañar unos no daña los otros', async () => {
    const drawings = JSON.stringify({ BTCUSD: [{ id: 1, ...line(1) }] });
    const chart = JSON.stringify({ indicators: [ema(20, 1)], paneWeights: [3] });
    const storage = fakeStorage({ [KEY]: '{', 'coin.drawings': drawings });
    const { addIndicator, drawn } = await openTab(storage);
    addIndicator('ema');
    expect(drawn().BTCUSD).toHaveLength(1);
    expect(storage.getItem('coin.drawings')).toBe(drawings);

    storage.setItem('coin.drawings', '{');
    const { addDrawing, indicators } = await openTab(storage);
    addDrawing('BTCUSD', line(1));
    expect(indicators).toEqual([ema(20, 1)]);
    expect(storage.getItem(KEY)).toBe(chart);
  });

  it('con el almacenamiento bloqueado se dibuja igual', async () => {
    const { addDrawing, drawn } = await openTab(blockedStorage);
    addDrawing('BTCUSD', line(1));
    expect(drawn().BTCUSD).toHaveLength(1);
  });

  it('lo dibujado en otra pestaña aparece aquí, y al dibujar no se pierde', async () => {
    const storage = fakeStorage();
    const { addDrawing, drawn, changedInAnotherTab } = await openTab(storage);
    storage.setItem('coin.drawings', JSON.stringify({ AAPL: [line(230)] }));
    changedInAnotherTab('coin.chart');
    expect(drawn().AAPL).toEqual([]);
    changedInAnotherTab('coin.drawings');
    addDrawing('BTCUSD', line(1));
    expect((await openTab(storage)).drawn()).toMatchObject({
      BTCUSD: [line(1)],
      AAPL: [line(230)],
    });
  });
});
