import type { ComponentProps } from 'react';
import { INDICATORS } from '../../lib/indicators/catalog.js';
import { useChartStore } from '../../stores/chart-store.js';
import { IndicatorSettings } from './indicator-settings.js';
import { lineToken } from './indicator-style.js';
import { indicatorName, type PlacedIndicator } from './placed-indicator.js';
import { RowActions } from './row-actions.js';

// Lo que la leyenda y el árbol de objetos tienen en común.

/** El trazo que muestra de qué color es una línea. */
export function Trace({ background }: { background: string }) {
  return (
    <span aria-hidden="true" className="h-[0.1875rem] w-3.5 flex-none" style={{ background }} />
  );
}

/** El color de un indicador. En los que tienen varias líneas, el de la primera. */
export function IndicatorTrace({ indicator }: { indicator: PlacedIndicator }) {
  return (
    <Trace
      background={
        indicator.id === 'volume'
          ? 'linear-gradient(90deg, var(--up) 50%, var(--down) 50%)'
          : `var(--${lineToken(indicator, '')})`
      }
    />
  );
}

type ActionsProps = {
  indicator: PlacedIndicator;
  prefix: ComponentProps<typeof RowActions>['prefix'];
  focusOnRemove: string;
  className?: string;
};

/** El ojo, el engranaje y la X de un indicador. */
export function IndicatorActions({ indicator, ...props }: ActionsProps) {
  const { id, key, color, hidden = false } = indicator;
  const changeIndicator = useChartStore((state) => state.changeIndicator);
  const removeIndicator = useChartStore((state) => state.removeIndicator);
  const hasParams = Object.keys(INDICATORS[id].params).length > 0;

  return (
    <RowActions
      {...props}
      name={indicatorName(indicator)}
      hidden={hidden}
      id={key}
      onToggle={() => changeIndicator(color, { hidden: !hidden })}
      onRemove={() => removeIndicator(color)}
      settings={
        hasParams
          ? (close) => <IndicatorSettings indicator={indicator} onClose={close} />
          : undefined
      }
    />
  );
}
