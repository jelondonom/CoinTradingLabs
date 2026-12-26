import { create } from 'zustand';

export type Theme = 'dark' | 'light';

/** Clave de `localStorage` con el tema elegido. `index.html` lee la misma. */
export const THEME_KEY = 'coin.theme';

type ThemeState = {
  theme: Theme;
  /** Pasa al otro tema y guarda la elección en el navegador. */
  toggleTheme: () => void;
};

/** El tema que `index.html` dejó en `<html>` antes de pintar. En los tests, sin página, oscuro. */
function pageTheme(): Theme {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

/**
 * El tema de la pantalla. Los colores los decide `data-theme` en `<html>` (`index.css`); aquí está la
 * copia para los componentes. El tema del sistema operativo no cuenta.
 */
export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: pageTheme(),
  toggleTheme: () => {
    const theme = get().theme === 'dark' ? 'light' : 'dark';
    // La página va primero: la gráfica lee sus colores de ahí en cuanto cambia el store.
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Sin acceso al almacenamiento, la elección dura hasta recargar.
    }
    set({ theme });
  },
}));
