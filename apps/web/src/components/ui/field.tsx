import { useId, type ComponentProps, type ReactNode } from 'react';
import type { IconName } from '../../assets/icons.js';
import { cx } from '../../lib/cx.js';
import { Icon } from './icon.js';

type FieldProps = Omit<
  ComponentProps<'input'>,
  'id' | 'size' | 'aria-describedby' | 'aria-invalid'
> & {
  label: string;
  /** Deja el nombre solo para el lector de pantalla: en un buscador, la lupa ya lo dice. */
  hideLabel?: boolean;
  icon?: IconName;
  /** A la derecha del valor, de hasta 3 letras: “USD”, “%”. */
  unit?: string;
  /** Una frase debajo del campo. */
  help?: ReactNode;
  /** Qué pasó y cómo se arregla. Ocupa el lugar de `help`. */
  error?: ReactNode;
  /** Botones en la misma línea del campo, como los montos rápidos. */
  children?: ReactNode;
};

/** Campo de texto. Con `inputMode="decimal"` o `"numeric"`, la cifra va en 16 px y con más peso. */
export function Field({
  label,
  hideLabel,
  icon,
  unit,
  help,
  error,
  className,
  children,
  ...props
}: FieldProps) {
  const id = useId();
  const unitId = `${id}-unit`;
  const noteId = `${id}-note`;
  const isNumber = props.inputMode === 'decimal' || props.inputMode === 'numeric';

  return (
    <div className="grid content-start gap-1 text-sm lg:text-13">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'font-semibold'}>
        {label}
      </label>
      {/* Si no caben en una línea (pantalla angosta o letra grande), los botones bajan juntos. */}
      <div className="flex flex-wrap gap-1.5">
        <div className="grid min-w-32 flex-1 items-center">
          <input
            {...props}
            id={id}
            aria-invalid={error ? true : undefined}
            aria-describedby={cx(unit && unitId, error || help ? noteId : null) || undefined}
            className={cx(
              'col-start-1 row-start-1 h-11 w-full appearance-none rounded-control border bg-bg text-base lg:h-9',
              'placeholder:text-muted hover:bg-raised disabled:border-dashed disabled:bg-raised disabled:text-muted',
              isNumber ? 'font-semibold tabular-nums' : 'lg:text-13',
              icon ? 'pl-8' : 'pl-2.5',
              unit ? 'pr-12' : 'pr-2.5',
              // El segundo píxel del borde va por fuera: el texto no se corre al aparecer el error.
              error ? 'border-warn-text ring-1 ring-warn-text' : 'border-control',
              className,
            )}
          />
          {icon && (
            <Icon
              name={icon}
              size={16}
              className="pointer-events-none col-start-1 row-start-1 ml-2 text-muted"
            />
          )}
          {unit && (
            <span
              id={unitId}
              className="pointer-events-none col-start-1 row-start-1 mr-2.5 justify-self-end text-muted"
            >
              {unit}
            </span>
          )}
        </div>
        {children && <div className="flex flex-wrap gap-1.5">{children}</div>}
      </div>
      {error ? (
        <p id={noteId} role="alert" className="flex gap-1.5 text-xs text-warn-text">
          <Icon name="warning" size={16} />
          {error}
        </p>
      ) : (
        help && (
          <p id={noteId} className="text-xs text-muted">
            {help}
          </p>
        )
      )}
    </div>
  );
}
