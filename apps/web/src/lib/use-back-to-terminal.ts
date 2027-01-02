import { useEffect, useRef } from 'react';
import { useUiStore } from '../stores/ui-store.js';

const isOnEntry = () => window.history.state?.away === true;

/**
 * En celular, "Atrás" vuelve a la terminal desde otra sección, o desde la gráfica ampliada, en vez de salir
 * de la app (DEF-019). Para eso, mientras la persona está fuera de la terminal, el historial del navegador
 * tiene una entrada de más. Nunca hay dos.
 */
export function useBackToTerminal(enabled: boolean): void {
  const away = useUiStore((state) => state.nav !== 'terminal' || state.chartExpanded);
  /** La app pidió quitar la entrada: el navegador lo hace un momento después, y avisa con `popstate`. */
  const leaving = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    const sync = () => {
      if (leaving.current || away === isOnEntry()) return;
      if (away) {
        window.history.pushState({ away: true }, '');
      } else {
        leaving.current = true;
        window.history.back();
      }
    };
    const onPopState = () => {
      const byApp = leaving.current;
      leaving.current = false;
      // Si la entrada ya no está y no la quitó la app, la persona tocó "Atrás".
      if (away && !byApp && !isOnEntry()) useUiStore.getState().showTerminal();
      else sync();
    };
    sync();
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [enabled, away]);
}
