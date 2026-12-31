import { CANDLE_INTERVALS } from '@coin/shared';
import { Button } from '../../components/ui/button.js';
import { Icon } from '../../components/ui/icon.js';
import { Tab, Tabs } from '../../components/ui/tabs.js';
import { t } from '../../i18n/index.js';
import { useChartStore } from '../../stores/chart-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { ChartTypeSelect } from './chart-type-select.js';
import { IndicatorsMenu } from './indicators-menu.js';

/** `id` del botón de la barra que maneja los indicadores: "Indicadores" o, en celular, el de los objetos. */
export const indicatorsButtonId = (isDesktop: boolean) =>
  isDesktop ? 'indicators-button' : 'objects-button';

/** Abre y cierra el árbol de objetos, que en celular ocupa el lugar de la gráfica. */
function ObjectsButton() {
  const objectsOpen = useChartStore((state) => state.objectsOpen);
  const setObjectsOpen = useChartStore((state) => state.setObjectsOpen);
  const setTab = useUiStore((state) => state.setTab);
  const expanded = useUiStore((state) => state.chartExpanded);
  return (
    <Button
      id={indicatorsButtonId(false)}
      variant="plain"
      aria-label={t('objects.open')}
      aria-expanded={objectsOpen}
      data-testid="objects-open"
      onClick={() => {
        // Junto al ticket la gráfica es alta, y ampliada, más. Con las posiciones o el historial, el árbol
        // no cabría.
        if (!expanded) setTab('trade');
        setObjectsOpen(!objectsOpen);
      }}
      className="lg:hidden"
    >
      <Icon name="indicators" />
    </Button>
  );
}

export function ChartToolbar() {
  const interval = useChartStore((state) => state.interval);
  const setInterval = useChartStore((state) => state.setInterval);

  return (
    // En 360 px caben justo las seis temporalidades y dos botones, de 44 px cada uno. Con menos ancho o con
    // la letra grande se angostan, y si no basta se deslizan: otro renglón le quitaría alto a la gráfica.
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
      <ChartTypeSelect data-testid="chart-type" className="ml-auto max-lg:hidden" />
      <IndicatorsMenu
        id={indicatorsButtonId(true)}
        variant="plain"
        data-testid="indicators-open"
        className="max-lg:hidden"
      >
        <Icon name="indicators" />
        {t('indicators.title')}
      </IndicatorsMenu>
      <ObjectsButton />
    </div>
  );
}
