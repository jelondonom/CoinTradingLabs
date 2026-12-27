import { useId, type ComponentProps, type ReactNode } from 'react';
import { cx } from '../../lib/cx.js';

type PanelProps = Omit<ComponentProps<'section'>, 'title' | 'aria-labelledby'> & {
  title: string;
  /** Deja el título solo para el lector de pantalla: las pestañas ya dicen qué es. */
  hideTitle?: boolean;
  /** En celular ocupa toda la pantalla: el título va en 20 px y no en 14. */
  screen?: boolean;
  /** A la derecha del título: un buscador, un botón o una hora. */
  actions?: ReactNode;
  /** Debajo del título: `Tabs` y, a su derecha, lo que haga falta. */
  tabs?: ReactNode;
  /** Al pie: “Tu puesto”. */
  footer?: ReactNode;
  /** El contenido no tiene botones: recibe el foco, para bajarlo con el teclado también en Safari. */
  focusable?: boolean;
};

/** Panel de la terminal. Solo se desplaza el contenido: título, pestañas y pie siguen a la vista. */
export function Panel({
  title,
  hideTitle,
  screen,
  actions,
  tabs,
  footer,
  focusable,
  className,
  children,
  ...props
}: PanelProps) {
  const titleId = useId();
  return (
    <section
      {...props}
      aria-labelledby={titleId}
      className={cx('flex min-h-0 min-w-0 flex-col bg-surface', className)}
    >
      {hideTitle ? (
        <h2 id={titleId} className="sr-only">
          {title}
        </h2>
      ) : (
        <header className="flex min-h-13 flex-none flex-wrap items-center gap-x-3 border-b border-line py-0.5 pr-2 pl-3 lg:min-h-11">
          <h2
            id={titleId}
            className={cx('mr-auto font-semibold', screen ? 'text-xl lg:text-sm' : 'text-sm')}
          >
            {title}
          </h2>
          {actions}
        </header>
      )}
      {tabs && <div className="flex flex-none items-center border-b border-line px-1">{tabs}</div>}
      <div
        {...(focusable && { tabIndex: 0, role: 'group', 'aria-labelledby': titleId })}
        className="min-h-0 flex-1 overflow-y-auto scrollbar-thin focus-visible:-outline-offset-2!"
      >
        {children}
      </div>
      {footer && <div className="flex-none border-t border-line">{footer}</div>}
    </section>
  );
}
