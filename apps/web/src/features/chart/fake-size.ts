import { act } from 'react';
import { vi } from 'vitest';

type Size = { clientHeight?: number; offsetHeight?: number };

/**
 * Para las pruebas: en Node nada tiene tamaño. Lo que se siga con un `ResizeObserver` mide `size`.
 * Devuelve cómo darle otro después, que dice cuántos elementos se siguen.
 */
export function stubSize(size: Size) {
  /** Cada elemento que se sigue y a quién avisarle. */
  const watched = new Map<object, () => void>();
  const measure = (element: object) => {
    Object.assign(element, size);
    watched.get(element)?.();
  };
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly report: () => void) {}

      observe(element: object): void {
        watched.set(element, this.report);
        measure(element);
      }

      disconnect(): void {
        for (const [element, report] of watched) {
          if (report === this.report) watched.delete(element);
        }
      }
    },
  );
  return async (next: Size) => {
    size = next;
    await act(async () => {
      for (const element of [...watched.keys()]) measure(element);
    });
    return watched.size;
  };
}
