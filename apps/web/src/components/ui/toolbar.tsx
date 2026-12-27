import { useRef, useState, type ComponentProps, type KeyboardEvent } from 'react';
import { cx } from '../../lib/cx.js';
import { IconButton } from './button.js';

const VARIANTS = {
  /** Escritorio, a la derecha: 52 px de ancho. El último grupo queda abajo. */
  rail: {
    orientation: 'vertical',
    tooltipSide: 'left',
    size: 'rail',
    bar: 'w-13 flex-col justify-between',
    group: 'flex-col',
    button: 'aria-pressed:after:inset-y-2 aria-pressed:after:left-0 aria-pressed:after:border-l-3',
  },
  /** Escritorio, a la izquierda de la gráfica: 44 px de ancho. Una línea separa los grupos. */
  vertical: {
    orientation: 'vertical',
    tooltipSide: 'right',
    size: 'bar',
    bar: 'w-11 flex-col items-center overflow-y-auto py-1.5 scrollbar-none',
    group:
      'flex-none flex-col not-first:mt-1.5 not-first:border-t not-first:border-line not-first:pt-1.5',
    button:
      'lg:w-9 aria-pressed:after:inset-y-1 aria-pressed:after:left-0 aria-pressed:after:border-l-3 lg:aria-pressed:after:-left-1',
  },
  /** Celular, debajo de la gráfica: 44 px de alto. Un grupo va a cada lado. */
  horizontal: {
    orientation: 'horizontal',
    tooltipSide: 'bottom',
    size: 'bar',
    bar: 'flex-wrap justify-between',
    group: 'flex-wrap',
    button: 'aria-pressed:after:inset-x-2 aria-pressed:after:top-0 aria-pressed:after:border-t-3',
  },
} as const;

/** Lo mismo que recibe un `IconButton`. La barra pone el tamaño, el lado del nombre y el foco. */
type ToolbarItem = Omit<
  ComponentProps<typeof IconButton>,
  'aria-pressed' | 'className' | 'ref' | 'size' | 'tabIndex' | 'tooltipSide'
> & {
  'aria-pressed'?: boolean;
  [name: `data-${string}`]: string | undefined;
};

type ToolbarProps = Omit<
  ComponentProps<'div'>,
  'aria-label' | 'children' | 'onFocus' | 'onKeyDown' | 'role'
> & {
  variant: keyof typeof VARIANTS;
  /** “Herramientas de dibujo”: el nombre de la barra para el lector de pantalla. */
  label: string;
  groups: readonly (readonly ToolbarItem[])[];
};

/** A qué botón lleva una tecla desde `current`. Las flechas dan la vuelta en los extremos. */
function nextIndex(key: string, current: number, count: number): number | null {
  switch (key) {
    case 'ArrowDown':
    case 'ArrowRight':
      return (current + 1) % count;
    case 'ArrowUp':
    case 'ArrowLeft':
      return (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/** Barra de botones de ícono. Tab entra una sola vez; adentro se va con las flechas, Inicio y Fin. */
export function Toolbar({ variant, label, groups, className, ...props }: ToolbarProps) {
  const look = VARIANTS[variant];
  const items = groups.flat();
  const buttons = useRef<(HTMLElement | null)[]>([]);
  const [lastFocused, setLastFocused] = useState<number | null>(null);
  const pressed = items.findIndex((item) => item['aria-pressed']);
  /** El botón al que entra Tab: el último que tuvo el foco o, si ninguno lo ha tenido, el elegido. */
  const stop = Math.min(lastFocused ?? Math.max(pressed, 0), items.length - 1);

  const onKeyDown = (event: KeyboardEvent) => {
    // Alt + ← es “atrás” en el navegador.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const next = nextIndex(event.key, stop, items.length);
    if (next === null) return;
    // Sin esto, la flecha también desplaza la página.
    event.preventDefault();
    buttons.current[next]?.focus();
  };

  return (
    <div
      {...props}
      role="toolbar"
      aria-label={label}
      aria-orientation={look.orientation}
      onFocus={(event) => setLastFocused(buttons.current.indexOf(event.target))}
      onKeyDown={onKeyDown}
      className={cx('flex flex-none bg-surface', look.bar, className)}
    >
      {groups.map((group, groupIndex) => (
        <div key={groupIndex} className={cx('flex', look.group)}>
          {group.map((item) => {
            const index = items.indexOf(item);
            return (
              <IconButton
                // Por posición: si cambia el nombre (“Ocultar”, “Mostrar”), el botón conserva el foco.
                key={index}
                {...item}
                ref={(button) => {
                  buttons.current[index] = button;
                }}
                size={look.size}
                tooltipSide={look.tooltipSide}
                tabIndex={index === stop ? 0 : -1}
                className={cx(
                  // Un borde, y no un fondo: el alto contraste de Windows borra los fondos.
                  'relative aria-pressed:after:absolute aria-pressed:after:border-brand',
                  look.button,
                )}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}
