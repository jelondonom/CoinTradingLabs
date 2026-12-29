import { CANDLE_INTERVALS } from '@coin/shared';
import { Icon } from '../../components/ui/icon.js';
import { Tab, Tabs } from '../../components/ui/tabs.js';
import { t } from '../../i18n/index.js';
import { useChartStore, type ChartType } from '../../stores/chart-store.js';
import { IndicatorsMenu } from './indicators-menu.js';

const CHART_TYPES: readonly ChartType[] = ['candles', 'line', 'area'];

/** Velas, línea o área. En celular solo cabe un ícono, y la lista del sistema se abre desde él. */
function ChartTypeSelect() {
  const chartType = useChartStore((state) => state.chartType);
  const setChartType = useChartStore((state) => state.setChartType);
  return (
    // En celular la lista no se ve, y su anillo de foco lo muestra la etiqueta.
    <label className="relative grid min-h-11 min-w-11 flex-none place-items-center rounded-control text-muted max-lg:has-focus-visible:outline-2 max-lg:has-focus-visible:-outline-offset-2 max-lg:has-focus-visible:outline-accent lg:ml-auto lg:min-h-8">
      <Icon name="candles" size={20} className="lg:hidden" />
      <span className="sr-only">{t('chart.type')}</span>
      <select
        data-testid="chart-type"
        value={chartType}
        onChange={(event) => setChartType(event.target.value as ChartType)}
        className="rounded-control border border-control bg-surface px-2 text-13 text-text max-lg:absolute max-lg:inset-0 max-lg:opacity-0 lg:min-h-8"
      >
        {CHART_TYPES.map((option) => (
          <option key={option} value={option}>
            {t(`chart.${option}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ChartToolbar() {
  const interval = useChartStore((state) => state.interval);
  const setInterval = useChartStore((state) => state.setInterval);

  return (
    // En 360 px caben justo las seis temporalidades y los dos botones, de 44 px cada uno. Con menos ancho
    // o con la letra grande se angostan, y si no basta se deslizan: otro renglón le quitaría alto a la
    // gráfica.
    <div className="flex flex-none items-center border-b border-line px-1 py-1 lg:gap-1 lg:px-2">
      <Tabs
        label={t('chart.interval')}
        className="max-lg:flex-nowrap max-lg:overflow-x-auto max-lg:scrollbar-none"
      >
        {CANDLE_INTERVALS.map((option) => (
          <Tab
            key={option}
            data-testid={`chart-interval-${option}`}
            aria-pressed={option === interval}
            onClick={() => setInterval(option)}
            className="max-lg:min-w-9"
          >
            {option}
          </Tab>
        ))}
      </Tabs>
      <ChartTypeSelect />
      <IndicatorsMenu />
    </div>
  );
}
