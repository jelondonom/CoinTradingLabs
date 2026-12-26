import { ICONS, type IconName } from '../../assets/icons.js';
import { cx } from '../../lib/cx.js';

/** Lado en px. Sale en `rem`, así que crece con el zoom y con la letra del navegador. */
const SIZES = {
  14: 'size-3.5',
  16: 'size-4',
  18: 'size-4.5',
  20: 'size-5',
  22: 'size-5.5',
} as const;

type IconProps = {
  name: IconName;
  size?: keyof typeof SIZES;
  /** Color, margen o giro. El tamaño va en `size`. */
  className?: string;
};

/**
 * Ícono propio, con el color del texto que lo rodea. Es solo dibujo: el lector de pantalla no lo ve,
 * así que el nombre va en el botón o en el texto de al lado.
 */
export function Icon({ name, size = 18, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className={cx(
        'flex-none stroke-current stroke-[1.5]',
        name === 'star-filled' ? 'fill-current' : 'fill-none',
        SIZES[size],
        className,
      )}
    >
      <path d={ICONS[name]} />
    </svg>
  );
}
