import { DESKTOP_QUERY, useMediaQuery } from '../../lib/use-media-query.js';
import { useUiStore } from '../../stores/ui-store.js';

/** Si hay lugar para los paneles de los indicadores. En celular, solo con la gráfica ampliada (R4). */
export function usePanesFit(): boolean {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const expanded = useUiStore((state) => state.chartExpanded);
  return isDesktop || expanded;
}
