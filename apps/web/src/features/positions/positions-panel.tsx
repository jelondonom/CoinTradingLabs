import { PanelTabs } from '../../components/panel-tabs.js';
import { cx } from '../../lib/cx.js';
import { useUiStore } from '../../stores/ui-store.js';
import { HistoryView } from './history-view.js';
import { PositionsView } from './positions-view.js';

/**
 * Posiciones e historial (P5). En escritorio lleva sus pestañas arriba; en celular las pestañas van
 * bajo la gráfica (`app.tsx`). Las dos vistas están siempre en la página y la que no se ve queda
 * oculta (regla 6 de `docs/qa/data-testid.md`): así un cierre en camino no se pierde al cambiar de
 * pestaña.
 */
export function PositionsPanel({ isDesktop }: { isDesktop: boolean }) {
  const panelTab = useUiStore((state) => state.panelTab);
  const historyVisible = useUiStore((state) =>
    isDesktop
      ? state.panelTab === 'history'
      : state.nav === 'terminal' && state.mobileTab === 'history',
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface">
      {isDesktop && <PanelTabs isDesktop />}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={cx(panelTab !== 'positions' && 'hidden')}>
          <PositionsView isDesktop={isDesktop} />
        </div>
        <div className={cx(panelTab !== 'history' && 'hidden')}>
          <HistoryView isDesktop={isDesktop} visible={historyVisible} />
        </div>
      </div>
    </div>
  );
}
