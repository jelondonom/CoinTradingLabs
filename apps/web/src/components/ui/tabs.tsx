import type { ComponentProps } from 'react';
import { cx } from '../../lib/cx.js';
import { DISABLED } from './button.js';

type TabsProps = Omit<ComponentProps<'div'>, 'role' | 'aria-label'> & {
  /** Qué se elige: “Corte del ranking”. Es el nombre del grupo para el lector de pantalla. */
  label: string;
};

/** Fila de `Tab`. En celular ocupa todo el ancho libre; si no caben, bajan a otra línea. */
export function Tabs({ label, className, ...props }: TabsProps) {
  return (
    <div
      {...props}
      role="group"
      aria-label={label}
      className={cx('flex w-full min-w-0 flex-wrap lg:w-auto', className)}
    />
  );
}

type TabProps = Omit<ComponentProps<'button'>, 'children'> & {
  /** `true` en la que está a la vista. */
  'aria-pressed': boolean;
  /** El nombre y, si hace falta, cuántos hay: “Posiciones 4”. */
  children: string;
};

/** Pestaña o temporalidad: 44 px de alto en celular y 32 en escritorio. */
export function Tab({ className, children, ...props }: TabProps) {
  return (
    <button
      type="button"
      {...props}
      data-text={children}
      className={cx(
        'relative grid min-h-11 flex-1 place-content-center place-items-center rounded-control px-1 text-sm whitespace-nowrap text-muted tabular-nums',
        'hover:text-text focus-visible:-outline-offset-2! aria-pressed:font-semibold aria-pressed:text-text',
        'lg:min-h-8 lg:flex-none lg:px-2 lg:text-13',
        // Aparta el ancho de la negrita, para que las demás no se muevan al elegir otra, y completa
        // los 44 px de ancho que pide el dedo.
        'before:invisible before:h-0 before:min-w-9 before:font-semibold before:content-[attr(data-text)] lg:before:min-w-0',
        // Un borde, y no un fondo: el alto contraste de Windows borra los fondos.
        'aria-pressed:after:absolute aria-pressed:after:inset-x-2 aria-pressed:after:bottom-0 aria-pressed:after:border-b-2 aria-pressed:after:border-brand',
        DISABLED,
        className,
      )}
    >
      {children}
    </button>
  );
}
