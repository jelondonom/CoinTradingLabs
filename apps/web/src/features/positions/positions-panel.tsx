import { PanelTabs } from '../../components/panel-tabs.js';
import { IconButton } from '../../components/ui/button.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { useUiStore } from '../../stores/ui-store.js';
import { HistoryView } from './history-view.js';
import { OpenTotal } from './open-total.js';
import { PositionsView } from './positions-view.js';

/** Pliega el panel de escritorio, para agrandar la gráfica, y lo vuelve a abrir. */
function FoldButton() {
  const panelOpen = useUiStore((state) => state.panelOpen);
  const togglePanel = useUiStore((state) => state.togglePanel);
  return (
    <IconButton
      icon="chevron-down"
      size="row"
      label={t(panelOpen ? 'panel.fold' : 'panel.unfold')}
      aria-expanded={panelOpen}
      data-testid="panel-toggle"
      onClick={togglePanel}
      className={cx(!panelOpen && 'rotate-180')}
    />
  );
}

/**
 * Posiciones e historial (P5, boceto `terminal-v2`). En escritorio lleva arriba sus pestañas, el resultado
 * abierto y el botón que lo pliega; en celular, las pestañas van bajo la gráfica (`app.tsx`). Las dos vistas
 * están siempre en la página y la que no se ve queda oculta (regla 6 de `docs/qa/data-testid.md`): así un
 * cierre en camino no se pierde al cambiar de pestaña ni al plegar.
 */
export function PositionsPanel({ isDesktop, visible }: { isDesktop: boolean; visible: boolean }) {
  const shown = useUiStore((state) => (isDesktop ? state.panelTab : state.mobileTab));
  const folded = useUiStore((state) => isDesktop && !state.panelOpen);
  const open = visible && !folded;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface">
      {isDesktop && (
        <PanelTabs isDesktop>
          <OpenTotal testId="account-unrealized-pnl" className="mr-3 ml-auto" />
          <FoldButton />
        </PanelTabs>
      )}
      {/* `@container` no va en lo que se desplaza: las columnas dependerían de si hay barra. Tampoco puede
          llevar adentro un tooltip: en los navegadores de antes de 2025 saldría lejos de su botón. */}
      <div hidden={folded} className="@container flex min-h-0 flex-1 flex-col">
        {/* `scroll-pt`: al llegar a una fila con el teclado, el encabezado de la tabla no la tapa. */}
        <div className="min-h-0 flex-1 overflow-y-auto lg:scroll-pt-6.5">
          <div className={cx(shown !== 'positions' && 'hidden')}>
            <h2 className="sr-only">{t('tabs.positions')}</h2>
            <PositionsView isDesktop={isDesktop} visible={open && shown === 'positions'} />
          </div>
          <div className={cx(shown !== 'history' && 'hidden')}>
            <h2 className="sr-only">{t('tabs.history')}</h2>
            <HistoryView isDesktop={isDesktop} visible={open && shown === 'history'} />
          </div>
        </div>
      </div>
    </div>
  );
}
