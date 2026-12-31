import type { InstrumentSymbol } from '@coin/shared';
import { create } from 'zustand';

/** Sección visible en móvil. En escritorio la terminal muestra todo a la vez. */
export type NavSection = 'terminal' | 'markets' | 'ranking' | 'account';
export type PanelTab = 'trade' | 'positions' | 'history';
/** Lo que va encima del ticket en escritorio (R7). `objects` la enciende Gráficas. */
export type SideTab = 'watchlist' | 'objects' | 'ranking';

type UiState = {
  symbol: InstrumentSymbol;
  nav: NavSection;
  /** Pestaña bajo la gráfica en móvil. */
  mobileTab: PanelTab;
  /** Pestaña del panel inferior en escritorio. */
  panelTab: Exclude<PanelTab, 'trade'>;
  /** El panel inferior de escritorio está desplegado. Plegado, solo queda la fila de sus pestañas. */
  panelOpen: boolean;
  /** Pestaña de la columna derecha en escritorio. */
  sideTab: SideTab;
  /** La columna derecha está a la vista. No se guarda: ahí está el ticket, y siempre se abre con él. */
  sideOpen: boolean;
  /**
   * La gráfica ampliada: en celular ocupa toda la pantalla, y en escritorio, el lugar de los paneles. No se
   * guarda, por lo mismo.
   */
  chartExpanded: boolean;
  /** Elige un símbolo y vuelve a la terminal. */
  selectSymbol: (symbol: InstrumentSymbol) => void;
  setNav: (nav: NavSection) => void;
  /** Elige la pestaña del panel y, si en escritorio estaba plegado, lo abre. */
  setTab: (tab: PanelTab) => void;
  togglePanel: () => void;
  /** Elige la pestaña de la columna derecha y, si estaba oculta, la muestra. */
  setSideTab: (sideTab: SideTab) => void;
  toggleSide: () => void;
  toggleChart: () => void;
  /** Trae el ticket a la vista, en los dos tamaños. */
  showTicket: () => void;
  /** Todo como al abrir la página, menos el símbolo. */
  reset: () => void;
};

const START = {
  nav: 'terminal',
  mobileTab: 'trade',
  panelTab: 'positions',
  panelOpen: true,
  sideTab: 'watchlist',
  sideOpen: true,
  chartExpanded: false,
} as const;

export const useUiStore = create<UiState>((set) => ({
  symbol: 'BTCUSD',
  ...START,
  selectSymbol: (symbol) => set({ symbol, nav: 'terminal' }),
  setNav: (nav) => set({ nav }),
  setTab: (tab) =>
    set(tab === 'trade' ? { mobileTab: tab } : { mobileTab: tab, panelTab: tab, panelOpen: true }),
  togglePanel: () => set((state) => ({ panelOpen: !state.panelOpen })),
  setSideTab: (sideTab) => set({ sideTab, sideOpen: true }),
  toggleSide: () => set((state) => ({ sideOpen: !state.sideOpen })),
  toggleChart: () => set((state) => ({ chartExpanded: !state.chartExpanded })),
  showTicket: () =>
    set({ nav: 'terminal', mobileTab: 'trade', sideOpen: true, chartExpanded: false }),
  reset: () => set(START),
}));
