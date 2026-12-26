import type { ComponentProps } from 'react';
import { Icon } from './ui/icon.js';

/** Aviso a todo el ancho, debajo de la barra superior. */
export function WarningStrip({ children, ...props }: Omit<ComponentProps<'p'>, 'className'>) {
  return (
    <p
      {...props}
      className="flex min-h-9 flex-none items-center justify-center gap-2 bg-warn-bg px-3 py-1.5 text-sm text-warn-text lg:text-13"
    >
      <Icon name="warning" />
      {children}
    </p>
  );
}
