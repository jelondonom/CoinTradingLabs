import { useState } from 'react';
import { IconButton } from '../../components/ui/button.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { focusById } from '../../lib/focus.js';
import { INDICATORS } from '../../lib/indicators/catalog.js';
import { ignoreSecondClick } from '../../lib/second-click.js';
import { useChartStore } from '../../stores/chart-store.js';
import { IndicatorSettings } from './indicator-settings.js';
import { lineToken } from './indicator-style.js';
import { indicatorName, type PlacedIndicator } from './placed-indicator.js';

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
  /** Con qué empiezan sus `data-testid`: la leyenda y el árbol no los pueden repetir. */
  prefix: 'indicator' | 'object';
  /** `id` de lo que recibe el foco al quitarlo, porque la X se va con él. */
  focusOnRemove: string;
  className?: string;
};

/** El ojo, el engranaje y la X de un indicador. */
export function IndicatorActions({ indicator, prefix, focusOnRemove, className }: ActionsProps) {
  const { id, key, color, hidden = false } = indicator;
  const changeIndicator = useChartStore((state) => state.changeIndicator);
  const removeIndicator = useChartStore((state) => state.removeIndicator);
  const [adjusting, setAdjusting] = useState(false);
  const name = indicatorName(indicator);

  return (
    <span className={cx('flex flex-none', className)}>
      <IconButton
        size="row"
        icon={hidden ? 'eye-off' : 'eye'}
        label={t('indicators.show', { name })}
        aria-pressed={!hidden}
        data-testid={`${prefix}-toggle-${key}`}
        onClick={() => changeIndicator(color, { hidden: !hidden })}
      />
      {Object.keys(INDICATORS[id].params).length > 0 && (
        <IconButton
          size="row"
          icon="settings"
          label={t('indicators.settings', { name })}
          aria-expanded={adjusting}
          data-testid={`${prefix}-settings-${key}`}
          onClick={() => setAdjusting(true)}
        />
      )}
      <IconButton
        size="row"
        icon="close"
        label={t('indicators.remove', { name })}
        data-testid={`${prefix}-remove-${key}`}
        onClick={() => {
          // La X del siguiente sube a este lugar: el segundo clic de un doble clic la tocaría.
          ignoreSecondClick();
          focusById(focusOnRemove);
          removeIndicator(color);
        }}
      />
      {adjusting && <IndicatorSettings indicator={indicator} onClose={() => setAdjusting(false)} />}
    </span>
  );
}
