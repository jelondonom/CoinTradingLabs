import { t } from '../i18n/index.js';
import { useAccountStore } from '../stores/account-store.js';
import { useUiStore, type PanelTab } from '../stores/ui-store.js';
import { Tab, Tabs } from './ui/tabs.js';

const MOBILE_TABS: readonly PanelTab[] = ['trade', 'positions', 'history'];
/** En escritorio el ticket siempre está a la vista: no hace falta la pestaña de operar. */
const DESKTOP_TABS: readonly PanelTab[] = ['positions', 'history'];

/** `id` del botón de una pestaña: a donde va el foco cuando lo que lo tenía se quita (A10). */
export function panelTabId(tab: PanelTab): string {
  return `panel-tab-${tab}`;
}

/**
 * Pestañas del panel. La página tiene una sola copia: en celular van bajo la gráfica y en
 * escritorio arriba del panel inferior (regla 6 de `docs/qa/data-testid.md`). Cada forma marca su
 * propia pestaña activa: `mobileTab` en celular y `panelTab` en escritorio.
 */
export function PanelTabs({ isDesktop, hidden }: { isDesktop: boolean; hidden?: boolean }) {
  const mobileTab = useUiStore((state) => state.mobileTab);
  const panelTab = useUiStore((state) => state.panelTab);
  const setTab = useUiStore((state) => state.setTab);
  const openPositions = useAccountStore((state) => state.positions.length);
  const active: PanelTab = isDesktop ? panelTab : mobileTab;

  return (
    <div hidden={hidden} className="flex-none border-b border-line bg-surface lg:px-1">
      <Tabs label={t('tabs.label')}>
        {(isDesktop ? DESKTOP_TABS : MOBILE_TABS).map((tab) => (
          <Tab
            key={tab}
            id={panelTabId(tab)}
            data-testid={`tab-${tab}`}
            aria-pressed={tab === active}
            onClick={() => setTab(tab)}
          >
            {tab === 'positions' && openPositions > 0
              ? t('tabs.positionsCount', { n: openPositions })
              : t(`tabs.${tab}`)}
          </Tab>
        ))}
      </Tabs>
    </div>
  );
}
