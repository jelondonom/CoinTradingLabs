import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void): () => void {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

const isVisible = () => document.visibilityState === 'visible';
const onServer = () => true;

/** Si la pestaña del navegador está a la vista. Con la pestaña oculta no se gastan pedidos. */
export function usePageVisible(): boolean {
  return useSyncExternalStore(subscribe, isVisible, onServer);
}
