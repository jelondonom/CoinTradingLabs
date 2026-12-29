import { useEffect } from 'react';
import { api } from '../../lib/api/index.js';
import { refreshEachMinute } from '../../lib/refresh-each-minute.js';
import { usePageVisible } from '../../lib/use-page-visible.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useMarketSummaryStore } from '../../stores/market-summary-store.js';

/** Pide el resumen de 24 h ya, sin esperar el minuto. */
export function loadMarketSummary(): Promise<void> {
  return useMarketSummaryStore.getState().load(() => api.getMarketSummary());
}

/**
 * Mantiene al día el resumen de 24 h (ADR-0007): lo pide al entrar, cada minuto y al reconectar.
 * Con la pestaña del navegador oculta no se pide.
 */
export function useMarketSummary(): void {
  const visible = usePageVisible();
  useEffect(() => {
    if (!visible) return;
    const refresh = refreshEachMinute({
      load: () => void loadMarketSummary(),
      requestedAt: () => useMarketSummaryStore.getState().requestedAt,
    });
    const unsubscribe = useMarketStore.subscribe(({ connection }, before) => {
      if (connection === 'live' && before.connection === 'reconnecting') refresh.soon();
    });
    return () => {
      unsubscribe();
      refresh.stop();
    };
  }, [visible]);
}
