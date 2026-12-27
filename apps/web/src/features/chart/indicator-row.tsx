import { getInstrument, type InstrumentSymbol } from '@coin/shared';
import { useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { t, type MessageKey } from '../../i18n/index.js';
import { INDICATORS } from '../../lib/indicators/catalog.js';
import { lineToken, valueFormat } from './indicator-style.js';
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

type RowProps = {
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
function LineValue({ indicator, line, symbol, readings }: RowProps & { line: string }) {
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

/** Un indicador en la leyenda: su trazo, su nombre con sus números y sus valores. */
export function IndicatorRow({ indicator, symbol, readings }: RowProps) {
  const { id, key, pane } = indicator;
  const ready = useStore(readings, (all) => all[key]?.ready ?? false);
  const own = `var(--${lineToken(indicator, '')})`;
  const { lines } = INDICATORS[id];

  return (
    <li
      data-testid={`indicator-${key}`}
      data-state={ready ? 'ready' : 'insufficient'}
      data-params={paramValues(indicator).join(',')}
      data-pane={pane}
      className="flex w-max max-w-full flex-wrap items-center gap-x-1.5 bg-surface/86 px-1.5"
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
          <span key={line} hidden={!ready} className="flex items-center gap-x-1.5">
            {i > 0 && color !== own && <Trace background={color} />}
            {name && <span className="text-muted">{t(name)}</span>}
            <LineValue indicator={indicator} line={line} symbol={symbol} readings={readings} />
          </span>
        );
      })}
      {!ready && <span className="text-muted">{t('indicators.insufficient')}</span>}
      {id === 'volume' && <span className="text-muted">{t('indicators.volumeSource')}</span>}
    </li>
  );
}
