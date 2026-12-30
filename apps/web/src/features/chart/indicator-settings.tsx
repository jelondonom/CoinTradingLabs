import { useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/button.js';
import { Dialog } from '../../components/ui/dialog.js';
import { Field } from '../../components/ui/field.js';
import { t, type MessageKey } from '../../i18n/index.js';
import { INDICATORS } from '../../lib/indicators/catalog.js';
import { isAllowed, type ParamSpec } from '../../lib/indicators/indicator.js';
import { useChartStore, type ChartIndicator } from '../../stores/chart-store.js';
import { formatParam, indicatorName } from './placed-indicator.js';

/** Nombre de cada parámetro, por el que tiene en el código. */
export const PARAM_NAMES: Readonly<Record<string, MessageKey>> = {
  period: 'indicators.param.period',
  multiplier: 'indicators.param.multiplier',
  fast: 'indicators.param.fast',
  slow: 'indicators.param.slow',
  signal: 'indicators.param.signal',
  bands: 'indicators.param.bands',
  channel: 'indicators.param.channel',
};

const rangeOf = ({ min, max }: ParamSpec) => ({ min: formatParam(min), max: formatParam(max) });

type SettingsProps = { indicator: ChartIndicator; onClose: () => void };

/** Los números de un indicador. Se revisan al aplicar, y ahí quedan guardados. */
export function IndicatorSettings({ indicator, onClose }: SettingsProps) {
  const { id, params, color } = indicator;
  const changeIndicator = useChartStore((state) => state.changeIndicator);
  const [wrong, setWrong] = useState<readonly string[]>([]);
  const firstField = useRef<HTMLInputElement>(null);
  const formId = useId();
  const specs = Object.entries(INDICATORS[id].params);

  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { elements } = event.currentTarget;
    const inputOf = (name: string) => elements.namedItem(name) as HTMLInputElement;
    // Con coma o con punto: "1,5" y "1.5" son el mismo número.
    const read = (name: string) => Number(inputOf(name).value.replace(',', '.'));
    const rejected = specs.flatMap(([name, spec]) => (isAllowed(spec, read(name)) ? [] : [name]));
    setWrong(rejected);
    if (rejected[0]) return inputOf(rejected[0]).focus();
    changeIndicator(color, {
      params: Object.fromEntries(specs.map(([name]) => [name, read(name)])),
    });
    onClose();
  };

  return (
    <Dialog
      title={t('indicators.settings', { name: indicatorName(indicator) })}
      initialFocus={firstField}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>{t('indicators.cancel')}</Button>
          <Button
            variant="brand"
            type="submit"
            form={formId}
            data-testid="indicator-settings-apply"
          >
            {t('indicators.apply')}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={apply} className="grid gap-3">
        {specs.map(([name, spec], i) => (
          <Field
            key={name}
            ref={i === 0 ? firstField : undefined}
            name={name}
            label={t(PARAM_NAMES[name]!)}
            inputMode={spec.step === 1 ? 'numeric' : 'decimal'}
            autoComplete="off"
            maxLength={5}
            defaultValue={formatParam(params[name]!)}
            help={t('indicators.range', rangeOf(spec))}
            error={
              wrong.includes(name) &&
              t(spec.step === 1 ? 'indicators.wrongWhole' : 'indicators.wrong', rangeOf(spec))
            }
            data-testid={`indicator-param-${name}`}
          />
        ))}
      </form>
    </Dialog>
  );
}
