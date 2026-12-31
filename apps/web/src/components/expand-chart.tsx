import { t } from '../i18n/index.js';
import { ignoreSecondClick } from '../lib/second-click.js';
import { useUiStore } from '../stores/ui-store.js';
import { IconButton } from './ui/button.js';

/**
 * "Ampliar la gráfica": en celular le da toda la pantalla y, en escritorio, el lugar de los paneles. El mismo
 * botón la devuelve a su tamaño.
 */
export function ExpandChartButton() {
  const expanded = useUiStore((state) => state.chartExpanded);
  const toggleChart = useUiStore((state) => state.toggleChart);
  return (
    <IconButton
      icon={expanded ? 'shrink' : 'expand'}
      label={t('expand.chart')}
      aria-pressed={expanded}
      data-testid="chart-expand"
      onClick={() => {
        // Todo cambia de lugar, y en ese punto puede quedar otro botón.
        ignoreSecondClick();
        toggleChart();
      }}
    />
  );
}
