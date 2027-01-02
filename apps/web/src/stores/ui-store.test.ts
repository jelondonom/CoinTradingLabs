import { afterEach, expect, it, vi } from 'vitest';
import { fakeStorage, type StorageLike } from '../testing/fake-storage.js';

/** Carga el store como al abrir la página con ese almacenamiento. */
async function openWith(storage: StorageLike) {
  vi.stubGlobal('localStorage', storage);
  vi.resetModules();
  return (await import('./ui-store.js')).useUiStore;
}

afterEach(() => vi.unstubAllGlobals());

it('abre en BTCUSD y, al recargar, en el símbolo elegido (DEF-019)', async () => {
  const storage = fakeStorage();
  const store = await openWith(storage);
  expect(store.getState().symbol).toBe('BTCUSD');
  store.getState().selectSymbol('AAPL');
  expect((await openWith(storage)).getState()).toMatchObject({ symbol: 'AAPL', nav: 'terminal' });
});
