import type { ReactNode } from 'react';

/** Dos botones del mismo ancho, lado a lado. Con letra grande, si no caben, uno debajo del otro. */
export function ButtonPair({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-2 *:grow *:basis-34">{children}</div>;
}
