import { t } from '../../i18n/index.js';
import type { Drawing } from '../../lib/drawings/drawing.js';
import { useChartStore } from '../../stores/chart-store.js';
import { useUiStore } from '../../stores/ui-store.js';

/** Los dibujos del símbolo activo, y el elegido. */
export function useDrawings() {
  const symbol = useUiStore((state) => state.symbol);
  const drawings = useChartStore((state) => state.drawings[symbol]);
  const selectedDrawing = useChartStore((state) => state.selectedDrawing);
  return { symbol, drawings, selected: drawings.find(({ id }) => id === selectedDrawing) };
}

/** "Soporte" o, si nadie le puso nombre, la herramienta y su número: "Línea horizontal 2". */
export const drawingName = ({ id, tool, name }: Drawing) =>
  name ?? `${t(`drawings.tool.${tool}`)} ${id}`;
