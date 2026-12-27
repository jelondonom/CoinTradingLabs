import type { ReactNode } from 'react';
import { Icon } from './ui/icon.js';

/** Aviso dentro de una pantalla: ícono y frase. Un error nunca va en rojo (guía de identidad). */
export function WarningText({ children }: { children: ReactNode }) {
  return (
    <span className="flex gap-1.5 text-warn-text">
      <Icon name="warning" size={16} />
      <span>{children}</span>
    </span>
  );
}
