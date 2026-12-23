import { chart } from './es/chart.js';
import { terminal } from './es/terminal.js';
import { ui } from './es/ui.js';

/**
 * Textos de la interfaz en español. Ningún componente lleva texto fijo. Un archivo por dueño
 * (`docs/web/propiedad.md`); una clave repetida en dos archivos hace fallar `index.test.ts`.
 */
const es = { ...terminal, ...chart, ...ui } as const;

export type MessageKey = keyof typeof es;

/** Devuelve el texto de `key` y reemplaza las variables escritas como `{nombre}`. */
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const template: string = es[key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => String(vars[name] ?? match));
}
