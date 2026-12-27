import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../../lib/cx.js';
import { Icon } from './icon.js';
import { Spinner } from './spinner.js';

const VARIANTS = {
  /** El verbo, al lado del anillo: “Cargando el ranking”. */
  loading: { role: 'status', className: 'text-muted' },
  /** Que no hay nada y qué se puede hacer: “Aún no tienes posiciones”. */
  empty: { role: undefined, className: 'text-muted' },
  /** Qué pasó y cómo se arregla. */
  error: { role: 'alert', className: 'bg-warn-bg text-warn-text' },
} as const;

type NoticeProps = Omit<ComponentProps<'div'>, 'role'> & {
  variant: keyof typeof VARIANTS;
  /** Un `Button`: “Reintentar”. */
  action?: ReactNode;
};

/**
 * Lo que dice un panel mientras carga, si está vacío o si algo falló. Con un error, los datos de
 * antes pueden seguir a la vista debajo.
 */
export function Notice({ variant, action, className, children, ...props }: NoticeProps) {
  const look = VARIANTS[variant];
  return (
    <div
      {...props}
      role={look.role}
      className={cx(
        'flex flex-wrap items-center gap-2 px-3 py-2 text-sm lg:text-13',
        look.className,
        className,
      )}
    >
      {variant === 'loading' && <Spinner />}
      {variant === 'error' && <Icon name="warning" />}
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}
