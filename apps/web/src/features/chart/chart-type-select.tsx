import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { useChartStore, type ChartType } from '../../stores/chart-store.js';

const CHART_TYPES: readonly ChartType[] = ['candles', 'line', 'area'];

type ChartTypeSelectProps = { 'data-testid': string; className?: string };

/** Velas, línea o área. En escritorio va en la barra de la gráfica y, en celular, en el árbol de objetos. */
export function ChartTypeSelect({ className, ...props }: ChartTypeSelectProps) {
  const chartType = useChartStore((state) => state.chartType);
  const setChartType = useChartStore((state) => state.setChartType);
  return (
    <label className={cx('relative flex-none', className)}>
      <span className="sr-only">{t('chart.type')}</span>
      <select
        {...props}
        value={chartType}
        onChange={(event) => setChartType(event.target.value as ChartType)}
        // 16 px en celular: con menos, Safari agranda la página al tocarlo.
        className="min-h-11 rounded-control border border-control bg-surface px-2 text-base text-text lg:min-h-8 lg:text-13"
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
