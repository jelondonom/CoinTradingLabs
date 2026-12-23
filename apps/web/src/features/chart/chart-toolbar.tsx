import { CANDLE_INTERVALS } from '@coin/shared';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { useChartStore, type ChartType } from '../../stores/chart-store.js';

const CHART_TYPES: readonly ChartType[] = ['candles', 'line', 'area'];

export function ChartToolbar() {
  const interval = useChartStore((state) => state.interval);
  const chartType = useChartStore((state) => state.chartType);
  const setInterval = useChartStore((state) => state.setInterval);
  const setChartType = useChartStore((state) => state.setChartType);

  return (
    <div className="flex flex-none items-center gap-1 border-b border-line px-1 py-1 lg:px-2">
      <div role="group" aria-label={t('chart.interval')} className="flex lg:gap-1">
        {CANDLE_INTERVALS.map((option) => (
          <button
            key={option}
            type="button"
            data-testid={`chart-interval-${option}`}
            aria-pressed={option === interval}
            onClick={() => setInterval(option)}
            className={cx(
              // 44×44 px en celular, sin espacio entre ellas: las seis y el tipo de gráfica caben en 360 px.
              'min-h-11 min-w-11 rounded-md px-2 text-sm lg:min-h-8 lg:min-w-9',
              option === interval ? 'bg-text font-semibold text-surface' : 'text-muted',
            )}
          >
            {option}
          </button>
        ))}
      </div>
      <span className="flex-1" />
      <label className="flex items-center">
        <span className="sr-only">{t('chart.type')}</span>
        <select
          value={chartType}
          onChange={(event) => setChartType(event.target.value as ChartType)}
          className="min-h-11 rounded-md border border-control bg-surface px-2 text-sm lg:min-h-8"
        >
          {CHART_TYPES.map((option) => (
            <option key={option} value={option}>
              {t(`chart.${option}`)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
