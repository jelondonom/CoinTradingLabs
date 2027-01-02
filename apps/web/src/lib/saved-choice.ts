/** La opción guardada en `localStorage` con esa clave o, si no hay una que siga existiendo, `fallback`. */
export function savedChoice<T extends string>(key: string, options: readonly T[], fallback: T): T {
  try {
    const saved = localStorage.getItem(key);
    return options.find((option) => option === saved) ?? fallback;
  } catch {
    return fallback;
  }
}

export function saveChoice(key: string, choice: string): void {
  try {
    localStorage.setItem(key, choice);
  } catch {
    // Sin acceso al almacenamiento, la elección dura hasta recargar.
  }
}
