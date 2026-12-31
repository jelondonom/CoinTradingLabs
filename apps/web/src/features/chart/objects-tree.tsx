import { useId, useMemo, type ReactNode } from 'react';
import { IconButton } from '../../components/ui/button.js';
import { Icon } from '../../components/ui/icon.js';
import { Panel } from '../../components/ui/panel.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { focusById } from '../../lib/focus.js';
import { DESKTOP_QUERY, useMediaQuery } from '../../lib/use-media-query.js';
import { PRICE_PANE, useChartStore } from '../../stores/chart-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { indicatorsButtonId } from './chart-toolbar.js';
import { ChartTypeSelect } from './chart-type-select.js';
import { IndicatorActions, IndicatorTrace } from './indicator-parts.js';
import { IndicatorsMenu } from './indicators-menu.js';
import { indicatorName, placeIndicators, type PlacedIndicator } from './placed-indicator.js';
import { usePanesFit } from './use-panes-fit.js';

/** `id` de "Agregar indicador": recibe el foco al quitar uno desde aquí. */
const ADD_BUTTON_ID = 'objects-add-button';

const ROW = 'flex min-h-11 flex-wrap items-center gap-x-2 pr-2 pl-4 lg:min-h-8';

/** Un panel de la gráfica, con lo que tiene adentro. */
function Group({ title, children }: { title: ReactNode; children: ReactNode }) {
  const titleId = useId();
  return (
    <li>
      <p id={titleId} className="px-3 pt-2 pb-0.5 text-xs text-muted">
        {title}
      </p>
      <ul aria-labelledby={titleId}>{children}</ul>
    </li>
  );
}

function IndicatorItem({ indicator }: { indicator: PlacedIndicator }) {
  const { key, pane, hidden } = indicator;
  return (
    <li data-testid={`object-${key}`} data-pane={pane} className={cx(ROW, hidden && 'text-muted')}>
      <IndicatorTrace indicator={indicator} />
      {/* Con la letra muy grande, los botones pasan a otro renglón. */}
      <span className="flex-1 basis-24">{indicatorName(indicator)}</span>
      <IndicatorActions
        indicator={indicator}
        prefix="object"
        focusOnRemove={ADD_BUTTON_ID}
        className="ml-auto"
      />
    </li>
  );
}

type ObjectsTreeProps = {
  className?: string;
  /** Con ella sale una X. */
  onClose?: () => void;
};

/**
 * El árbol de objetos (R9): lo que hay en la gráfica, por panel. Los botones de cada indicador son los
 * mismos de la leyenda.
 */
function ObjectsTree({ className, onClose }: ObjectsTreeProps) {
  const symbol = useUiStore((state) => state.symbol);
  const saved = useChartStore((state) => state.indicators);
  const withPanes = usePanesFit();
  // Todos, también los que en celular no se ven.
  const indicators = useMemo(() => placeIndicators(saved, true), [saved]);
  const itemsIn = (pane: number) =>
    indicators
      .filter((indicator) => indicator.pane === pane)
      .map((indicator) => <IndicatorItem key={indicator.color} indicator={indicator} />);
  const panes = indicators.map(({ pane }) => pane).filter((pane) => pane !== PRICE_PANE);

  return (
    <Panel
      title={t('objects.title')}
      data-testid="objects-tree"
      className={className}
      actions={
        <div className="flex gap-x-1">
          <IndicatorsMenu id={ADD_BUTTON_ID} data-testid="objects-add">
            <Icon name="plus" />
            {/* En un celular con la letra muy grande, solo el ícono: en más renglones taparía la lista. */}
            <span className="max-[19rem]:sr-only">{t('objects.add')}</span>
          </IndicatorsMenu>
          {onClose && <IconButton icon="close" label={t('objects.close')} onClick={onClose} />}
        </div>
      }
    >
      <ul className="pb-2 text-sm lg:text-13">
        <Group title={t('objects.main')}>
          <li className={ROW}>
            <Icon name="candles" size={14} className="text-muted" />
            <span className="flex-1">{symbol}</span>
            <ChartTypeSelect data-testid="object-chart-type" className="lg:hidden" />
          </li>
          {itemsIn(PRICE_PANE)}
        </Group>
        {panes.map((pane) => (
          <Group
            key={pane}
            title={
              <>
                {t('objects.pane', { pane })}
                {/* Su ojo está encendido y no se ve: hay que decir por qué. */}
                {!withPanes && ` · ${t('indicators.expandFirst')}`}
              </>
            }
          >
            {itemsIn(pane)}
          </Group>
        ))}
      </ul>
      {indicators.length === 0 && <p className="px-4 text-xs text-muted">{t('objects.empty')}</p>}
    </Panel>
  );
}

/** El árbol en la columna derecha, solo en escritorio. */
export function ObjectsPanel() {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  return isDesktop && <ObjectsTree className="flex-1" />;
}

/** El árbol en celular: ocupa el lugar de la gráfica y no tapa el ticket (G15). */
export function ObjectsSheet() {
  const setObjectsOpen = useChartStore((state) => state.setObjectsOpen);
  return (
    <ObjectsTree
      // La gráfica, que queda debajo, está oculta.
      className="visible absolute inset-0"
      onClose={() => {
        focusById(indicatorsButtonId(false));
        setObjectsOpen(false);
      }}
    />
  );
}
