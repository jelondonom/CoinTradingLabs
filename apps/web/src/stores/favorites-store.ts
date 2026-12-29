import { SYMBOLS, type InstrumentSymbol } from '@coin/shared';
import { create } from 'zustand';

/** Clave de `localStorage` con los favoritos: una lista en JSON, como `["BTCUSD","AAPL"]`. */
export const FAVORITES_KEY = 'coin.favorites';

type FavoritesState = {
  favorites: readonly InstrumentSymbol[];
  /** Marca o desmarca un símbolo y guarda la lista en el navegador. */
  toggleFavorite: (symbol: InstrumentSymbol) => void;
};

/** Lo guardado, sin los símbolos que ya no estén en el catálogo. Si no se puede leer, ninguno. */
function savedFavorites(): InstrumentSymbol[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? '[]');
    return Array.isArray(saved) ? SYMBOLS.filter((symbol) => saved.includes(symbol)) : [];
  } catch {
    return [];
  }
}

/** Los símbolos con estrella en Seguimiento (G14). Son del navegador, no de la cuenta. */
export const useFavoritesStore = create<FavoritesState>((set, get) => ({
  favorites: savedFavorites(),
  toggleFavorite: (symbol) => {
    const before = get().favorites;
    const favorites = before.includes(symbol)
      ? before.filter((favorite) => favorite !== symbol)
      : [...before, symbol];
    set({ favorites });
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
    } catch {
      // Sin acceso al almacenamiento, los favoritos duran hasta recargar.
    }
  },
}));

// Con la página abierta en dos pestañas del navegador, las dos muestran lo mismo. Si no, al marcar en
// una se perdería lo que se marcó en la otra. En los tests no hay página.
globalThis.addEventListener?.('storage', ({ key }) => {
  if (key === FAVORITES_KEY) useFavoritesStore.setState({ favorites: savedFavorites() });
});
