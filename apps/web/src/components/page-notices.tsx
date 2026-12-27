import { priceSourceNote } from '../features/order-ticket/price-source.js';
import { t } from '../i18n/index.js';
import { useUiStore } from '../stores/ui-store.js';

/**
 * Al final de la terminal: de dónde sale el precio (D-33) y el aviso de licencia de la gráfica, que no se
 * quita. En escritorio son una línea; en celular se ven al bajar.
 */
export function PageNotices() {
  const symbol = useUiStore((state) => state.symbol);
  return (
    <footer className="flex flex-none flex-wrap justify-between gap-x-6 border-t border-line bg-surface p-3 text-11 wrap-anywhere text-muted lg:py-1">
      <p>{priceSourceNote(symbol)}</p>
      <p>{t('app.chartNotice')}</p>
    </footer>
  );
}
