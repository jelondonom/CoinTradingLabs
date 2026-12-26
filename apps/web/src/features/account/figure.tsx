import type { ReactNode } from 'react';
import { cx } from '../../lib/cx.js';
import { dataValue } from '../../lib/data-value.js';

/** `bar`: el nombre encima, pequeño, y todo a la derecha. `list`: una fila, nombre y valor. */
export type FigureLayout = 'bar' | 'list';

type FigureProps = {
  layout: FigureLayout;
  label: ReactNode;
  testId?: string;
  /** El número sin redondear, para `data-value`. */
  value?: number;
  /** Clase del color. */
  tone?: string;
  /** El valor como se lee. */
  children: ReactNode;
};

/** Una cifra con su nombre. Va dentro de un `<dl>`. */
export function Figure({ layout, label, testId, value, tone, children }: FigureProps) {
  const bar = layout === 'bar';
  return (
    <div
      className={
        bar
          ? 'text-right'
          : 'flex min-h-11 items-center justify-between gap-3 border-t border-line px-3'
      }
    >
      <dt className={cx('whitespace-nowrap text-muted', bar ? 'text-11' : 'text-sm')}>{label}</dt>
      <dd
        data-testid={testId}
        data-value={dataValue(value)}
        className={cx('text-sm font-semibold whitespace-nowrap tabular-nums', tone)}
      >
        {children}
      </dd>
    </div>
  );
}
