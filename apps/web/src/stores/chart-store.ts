import type { CandleInterval } from '@coin/shared';
import { create } from 'zustand';

export type ChartType = 'candles' | 'line' | 'area';

type ChartState = {
  interval: CandleInterval;
  chartType: ChartType;
  setInterval: (interval: CandleInterval) => void;
  setChartType: (chartType: ChartType) => void;
};

/** Estado propio de la gráfica. El símbolo activo es de toda la app: vive en `ui-store.ts`. */
export const useChartStore = create<ChartState>((set) => ({
  interval: '1m',
  chartType: 'candles',
  setInterval: (interval) => set({ interval }),
  setChartType: (chartType) => set({ chartType }),
}));
