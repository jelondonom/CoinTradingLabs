import type { CandleInterval, InstrumentSymbol } from '@coin/shared';
import { create } from 'zustand';

export type ChartType = 'candles' | 'line' | 'area';
/** Sección visible en móvil. En escritorio la terminal muestra todo a la vez. */
export type NavSection = 'terminal' | 'markets' | 'ranking' | 'account';
/** `ranking` solo existe en el panel inferior de escritorio (D-29); en celular va en la barra. */
export type PanelTab = 'trade' | 'positions' | 'history' | 'ranking';

type UiState = {
  symbol: InstrumentSymbol;
  interval: CandleInterval;
  chartType: ChartType;
  nav: NavSection;
  /** Pestaña bajo la gráfica en móvil. */
  mobileTab: Exclude<PanelTab, 'ranking'>;
  /** Pestaña del panel inferior en escritorio. */
  panelTab: Exclude<PanelTab, 'trade'>;
  /** Elige un símbolo y vuelve a la terminal. */
  selectSymbol: (symbol: InstrumentSymbol) => void;
  setInterval: (interval: CandleInterval) => void;
  setChartType: (chartType: ChartType) => void;
  setNav: (nav: NavSection) => void;
  setTab: (tab: PanelTab) => void;
};

export const useUiStore = create<UiState>((set) => ({
  symbol: 'BTCUSD',
  interval: '1m',
  chartType: 'candles',
  nav: 'terminal',
  mobileTab: 'trade',
  panelTab: 'positions',
  selectSymbol: (symbol) => set({ symbol, nav: 'terminal' }),
  setInterval: (interval) => set({ interval }),
  setChartType: (chartType) => set({ chartType }),
  setNav: (nav) => set({ nav }),
  setTab: (tab) =>
    set(
      tab === 'trade'
        ? { mobileTab: tab }
        : tab === 'ranking'
          ? { panelTab: tab }
          : { mobileTab: tab, panelTab: tab },
    ),
}));
