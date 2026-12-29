import { getInstrument, type InstrumentSymbol } from '@coin/shared';
import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { IconButton } from '../../components/ui/button.js';
import { t, type MessageKey } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { focusById } from '../../lib/focus.js';
import { INDICATORS } from '../../lib/indicators/catalog.js';
import { useChartStore } from '../../stores/chart-store.js';
import { IndicatorSettings } from './indicator-settings.js';
import { lineToken, valueFormat } from './indicator-style.js';
import { INDICATORS_BUTTON_ID } from './indicators-menu.js';
import { indicatorName, paramValues, type PlacedIndicator } from './placed-indicator.js';
import type { Readings } from './readings.js';

/** Nombre de una línea al lado de su valor. A las demás les basta el nombre del indicador. */
const LINE_NAMES: Readonly<Record<string, MessageKey>> = {
  upper: 'indicators.line.upper',
  middle: 'indicators.line.middle',
  lower: 'indicators.line.lower',
  signal: 'indicators.line.signal',
  histogram: 'indicators.line.histogram',
  plusDi: 'indicators.line.plusDi',
  minusDi: 'indicators.line.minusDi',
};

const SQUEEZE_STATES = [
  { value: 1, state: 'on', text: 'indicators.squeeze.on' },
  { value: -1, state: 'off', text: 'indicators.squeeze.off' },
  { value: 0, state: 'none', text: 'indicators.squeeze.off' },
] as const;

type ValueProps = {
  indicator: PlacedIndicator;
  symbol: InstrumentSymbol;
  readings: Readings;
};

/** El trazo que muestra de qué color es una línea. */
function Trace({ background }: { background: string }) {
  return (
    <span aria-hidden="true" className="h-[0.1875rem] w-3.5 flex-none" style={{ background }} />
  );
}

/**
 * El valor de una línea. Cambia con cada precio y con cada movimiento del cursor, así que se
 * escribe directo en la página: React solo pone el lugar.
 */
function LineValue({ indicator, line, symbol, readings }: ValueProps & { line: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const { id, key } = indicator;

  useEffect(() => {
    const { formatter } = valueFormat(id, getInstrument(symbol).pricePrecision);
    const write = (all: ReturnType<Readings['getState']>) => {
      const element = ref.current;
      if (!element) return;
      const reading = all[key];
      const value = reading?.point?.[line] ?? null;
      const squeeze = SQUEEZE_STATES.find((option) => option.value === reading?.point?.squeeze);
      const attributes = {
        'data-value': value === null ? null : String(value),
        'data-squeeze': squeeze?.state ?? null,
      };
      for (const [name, text] of Object.entries(attributes)) {
        if (text === null) element.removeAttribute(name);
        else element.setAttribute(name, text);
      }
      const missing = reading?.ready ? '—' : '';
      const text = value === null ? missing : formatter(value);
      element.textContent = squeeze ? `${text} ${t(squeeze.text)}` : text;
    };
    write(readings.getState());
    return readings.subscribe(write);
  }, [id, key, line, symbol, readings]);

  return <span ref={ref} data-testid={`indicator-value-${key}-${line}`} className="tabular-nums" />;
}

/** El ojo, el engranaje y la X de un indicador. */
function Actions({ indicator }: { indicator: PlacedIndicator }) {
  const { id, key, color, hidden = false } = indicator;
  const changeIndicator = useChartStore((state) => state.changeIndicator);
  const removeIndicator = useChartStore((state) => state.removeIndicator);
  const [adjusting, setAdjusting] = useState(false);
  const name = indicatorName(indicator);

  return (
    // Encima de la zona que agarra el divisor, que con el dedo llega hasta aquí.
    <span className="pointer-events-auto relative z-20 flex">
      <IconButton
        size="row"
        icon={hidden ? 'eye-off' : 'eye'}
        label={t('indicators.show', { name })}
        aria-pressed={!hidden}
        data-testid={`indicator-toggle-${key}`}
        onClick={() => changeIndicator(color, { hidden: !hidden })}
      />
      {Object.keys(INDICATORS[id].params).length > 0 && (
        <IconButton
          size="row"
          icon="settings"
          label={t('indicators.settings', { name })}
          aria-expanded={adjusting}
          data-testid={`indicator-settings-${key}`}
          onClick={() => setAdjusting(true)}
        />
      )}
      <IconButton
        size="row"
        icon="close"
        label={t('indicators.remove', { name })}
        data-testid={`indicator-remove-${key}`}
        onClick={() => {
          focusById(INDICATORS_BUTTON_ID);
          removeIndicator(color);
        }}
      />
      {adjusting && <IndicatorSettings indicator={indicator} onClose={() => setAdjusting(false)} />}
    </span>
  );
}

type RowProps = ValueProps & {
  /** Sin valores: solo el nombre y los botones. */
  compact?: boolean;
};

/** Un indicador en la leyenda: su trazo, su nombre con sus números, sus valores y sus botones. */
export function IndicatorRow({ indicator, symbol, readings, compact = false }: RowProps) {
  const { id, key, pane, hidden } = indicator;
  const ready = useStore(readings, (all) => all[key]?.ready ?? false);
  const own = `var(--${lineToken(indicator, '')})`;
  const { lines } = INDICATORS[id];

  return (
    <li
      data-testid={`indicator-${key}`}
      data-state={ready ? 'ready' : 'insufficient'}
      data-params={paramValues(indicator).join(',')}
      data-pane={pane}
      className={cx(
        'flex w-max max-w-full flex-wrap items-center gap-x-1.5 bg-surface pl-1.5 lg:bg-surface/86',
        hidden && 'text-muted',
      )}
    >
      <Trace
        background={
          id === 'volume' ? 'linear-gradient(90deg, var(--up) 50%, var(--down) 50%)' : own
        }
      />
      <span className="font-semibold">{indicatorName(indicator)}</span>
      {lines.map((line, i) => {
        const name = LINE_NAMES[line];
        const color = `var(--${lineToken(indicator, line)})`;
        return (
          // Juntos: si la fila no cabe en un renglón, un nombre no se separa de su valor.
          <span
            key={line}
            hidden={!ready || compact}
            className={cx(
              'flex items-center gap-x-1.5',
              // En celular no caben en un renglón: sus botones se quedan arriba, al lado del nombre.
              lines.length > 1 && 'max-lg:order-1',
            )}
          >
            {i > 0 && color !== own && <Trace background={color} />}
            {name && <span className="text-muted">{t(name)}</span>}
            <LineValue indicator={indicator} line={line} symbol={symbol} readings={readings} />
          </span>
        );
      })}
      {!ready && <span className="text-muted">{t('indicators.insufficient')}</span>}
      {id === 'volume' && <span className="text-muted">{t('indicators.volumeSource')}</span>}
      <Actions indicator={indicator} />
    </li>
  );
}
