import { afterEach, describe, expect, it, vi } from 'vitest';
import { blockedStorage, fakeStorage, type StorageLike } from '../testing/fake-storage.js';
import { FAVORITES_KEY } from './favorites-store.js';

const saved = (favorites: string) => fakeStorage({ [FAVORITES_KEY]: favorites });

/** Carga el store con ese almacenamiento, como al abrir la página. */
async function openPage(localStorage: StorageLike) {
  const page = new EventTarget();
  vi.stubGlobal('localStorage', localStorage);
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.resetModules();
  const { useFavoritesStore } = await import('./favorites-store.js');
  return {
    favorites: () => useFavoritesStore.getState().favorites,
    toggle: useFavoritesStore.getState().toggleFavorite,
    /** El aviso que da el navegador cuando otra pestaña guarda algo. */
    changedInAnotherTab: (key: string) =>
      page.dispatchEvent(Object.assign(new Event('storage'), { key })),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('favoritos al abrir la página', () => {
  it.each([
    ['la primera vez', fakeStorage(), []],
    ['con dos guardados', saved('["AAPL","BTCUSD"]'), ['BTCUSD', 'AAPL']],
    ['si uno ya no está en el catálogo', saved('["VIEJO","AAPL"]'), ['AAPL']],
    ['si lo guardado no es una lista', saved('{"AAPL":true}'), []],
    ['si lo guardado está roto', saved('["AAPL"'), []],
    ['con el almacenamiento bloqueado', blockedStorage, []],
  ])('%s', async (_case, storage, expected) => {
    expect((await openPage(storage)).favorites()).toEqual(expected);
  });
});

describe('marcar y desmarcar', () => {
  it('se conserva al volver', async () => {
    const storage = fakeStorage();
    const page = await openPage(storage);
    page.toggle('AAPL');
    page.toggle('EURUSD');
    page.toggle('AAPL');
    expect(page.favorites()).toEqual(['EURUSD']);
    expect((await openPage(storage)).favorites()).toEqual(['EURUSD']);
  });

  it('con el almacenamiento bloqueado también marca, hasta recargar', async () => {
    const page = await openPage(blockedStorage);
    page.toggle('AAPL');
    expect(page.favorites()).toEqual(['AAPL']);
  });

  it('lo marcado en otra pestaña del navegador aparece aquí, y al marcar no se pierde', async () => {
    const storage = fakeStorage();
    const page = await openPage(storage);
    storage.setItem(FAVORITES_KEY, '["NVDA"]');
    page.changedInAnotherTab('otra.clave');
    expect(page.favorites()).toEqual([]);
    page.changedInAnotherTab(FAVORITES_KEY);
    page.toggle('AAPL');
    expect(storage.getItem(FAVORITES_KEY)).toBe('["NVDA","AAPL"]');
  });
});
