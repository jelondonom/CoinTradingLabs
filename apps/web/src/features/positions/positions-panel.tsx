import { PanelTabs } from '../../components/panel-tabs.js';
import { cx } from '../../lib/cx.js';
import { RankingControls, RankingView } from '../leaderboard/ranking-view.js';
import { useUiStore } from '../../stores/ui-store.js';
import { HistoryView } from './history-view.js';
import { PositionsView } from './positions-view.js';

/**
 * Posiciones e historial (P5) y, en escritorio, el ranking (P8, D-29). En escritorio lleva sus
 * pestañas arriba; en celular las pestañas van bajo la gráfica (`app.tsx`) y el ranking tiene su
 * propia sección. Las vistas están siempre en la página y la que no se ve queda oculta (regla 6 de
 * `docs/qa/data-testid.md`): así un cierre en camino no se pierde al cambiar de pestaña.
 */
export function PositionsPanel({ isDesktop }: { isDesktop: boolean }) {
  // En celular manda la pestaña bajo la gráfica: `panelTab` puede seguir en `ranking` si la
  // ventana se angostó desde escritorio.
  const shown = useUiStore((state) => (isDesktop ? state.panelTab : state.mobileTab));
  const historyVisible = useUiStore((state) =>
    isDesktop
      ? state.panelTab === 'history'
      : state.nav === 'terminal' && state.mobileTab === 'history',
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface">
      {isDesktop && (
        <PanelTabs
          isDesktop
          trailing={
            <div className={cx(shown !== 'ranking' && 'hidden', 'ml-auto pr-3')}>
              <RankingControls isDesktop />
            </div>
          }
        />
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={cx(shown !== 'positions' && 'hidden')}>
          <PositionsView isDesktop={isDesktop} />
        </div>
        <div className={cx(shown !== 'history' && 'hidden')}>
          <HistoryView isDesktop={isDesktop} visible={historyVisible} />
        </div>
        {isDesktop && (
          <div className={cx(shown !== 'ranking' && 'hidden')}>
            <RankingView isDesktop visible={shown === 'ranking'} />
          </div>
        )}
      </div>
    </div>
  );
}
