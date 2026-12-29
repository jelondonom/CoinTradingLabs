import { PanelTabs } from '../../components/panel-tabs.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { useUiStore } from '../../stores/ui-store.js';
import { HistoryView } from './history-view.js';
import { PositionsView } from './positions-view.js';

/**
 * Posiciones e historial (P5). En escritorio lleva sus pestañas arriba; en celular van bajo la gráfica
 * (`app.tsx`). Las dos vistas están siempre en la página y la que no se ve queda oculta (regla 6 de
 * `docs/qa/data-testid.md`): así un cierre en camino no se pierde al cambiar de pestaña.
 */
export function PositionsPanel({ isDesktop }: { isDesktop: boolean }) {
  const shown = useUiStore((state) => (isDesktop ? state.panelTab : state.mobileTab));
  const onTerminal = useUiStore((state) => isDesktop || state.nav === 'terminal');

  return (
    // `@container` va aquí y no en lo que se desplaza: así las columnas no dependen de si hay barra de
    // desplazamiento. En celular no va: allí la confirmación del cierre es una hoja `fixed`, y los
    // navegadores de antes de 2025 la encerrarían en este panel.
    <div className={cx('flex min-h-0 flex-1 flex-col bg-surface', isDesktop && '@container')}>
      {isDesktop && <PanelTabs isDesktop />}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={cx(shown !== 'positions' && 'hidden')}>
          <h2 className="sr-only">{t('tabs.positions')}</h2>
          <PositionsView isDesktop={isDesktop} />
        </div>
        <div className={cx(shown !== 'history' && 'hidden')}>
          <h2 className="sr-only">{t('tabs.history')}</h2>
          <HistoryView isDesktop={isDesktop} visible={onTerminal && shown === 'history'} />
        </div>
      </div>
    </div>
  );
}
