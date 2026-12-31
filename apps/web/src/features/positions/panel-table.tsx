import type { ReactNode } from 'react';
import { t, type MessageKey } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';

/**
 * Para las columnas que salen solo si caben todas: en una ventana de 1024 px, el panel (el `@container` de
 * `positions-panel.tsx`) mide 650.
 */
export const WIDE_ONLY = '@max-[50rem]:hidden';

type Column = {
  title: MessageKey;
  /** `text-left` si no es una cifra; `WIDE_ONLY` si puede faltar. Igual que en las celdas de la columna. */
  className?: string;
  /** El título, solo para el lector de pantalla. */
  untitled?: true;
};

/**
 * Tabla del panel inferior de escritorio: filas de 32 px y el encabezado siempre a la vista. Las líneas son de
 * las celdas (`border-separate`): las de una fila no acompañan al encabezado al deslizar.
 */
export function PanelTable({
  columns,
  children,
}: {
  columns: readonly Column[];
  /** Las filas (`<tr>`). */
  children: ReactNode;
}) {
  return (
    <table
      className={cx(
        'w-full border-separate border-spacing-0 text-right text-13 whitespace-nowrap tabular-nums',
        '[&_:is(td,th)]:border-b [&_:is(td,th)]:border-line [&_td]:h-8',
        '[&_:is(td,th)]:px-2 [&_:is(td,th):first-child]:pl-3 [&_:is(td,th):last-child]:pr-3',
      )}
    >
      <thead>
        <tr>
          {columns.map(({ title, className, untitled }) => (
            <th
              key={title}
              className={cx(
                'sticky top-0 z-1 h-6.5 bg-surface text-xs font-normal text-muted',
                className,
              )}
            >
              {untitled ? <span className="sr-only">{t(title)}</span> : t(title)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}
