import type { ReactNode } from 'react';
import { t } from '../i18n/index.js';
import { cx } from '../lib/cx.js';
import { useAccountStore } from '../stores/account-store.js';
import { useUiStore, type PanelTab } from '../stores/ui-store.js';

const MOBILE_TABS: readonly PanelTab[] = ['trade', 'positions', 'history'];
/** En escritorio el ticket siempre está a la vista: no hace falta la pestaña de operar. */
const DESKTOP_TABS: readonly PanelTab[] = ['positions', 'history', 'ranking'];

/** `id` del botón de una pestaña: a donde va el foco cuando lo que lo tenía se quita (A10). */
export function panelTabId(tab: PanelTab): string {
  return `panel-tab-${tab}`;
}

type PanelTabsProps = {
  isDesktop: boolean;
  /** En celular las pestañas solo se ven en la terminal. */
  visible?: boolean;
  /** Lo que va a la derecha de las pestañas, en la misma fila (el selector del ranking). */
  trailing?: ReactNode;
};

/**
 * Pestañas del panel. La página tiene una sola copia: en celular van bajo la gráfica y en
 * escritorio arriba del panel inferior (regla 6 de `docs/qa/data-testid.md`). Cada forma marca su
 * propia pestaña activa: `mobileTab` en celular y `panelTab` en escritorio.
 */
export function PanelTabs({ isDesktop, visible = true, trailing }: PanelTabsProps) {
  const mobileTab = useUiStore((state) => state.mobileTab);
  const panelTab = useUiStore((state) => state.panelTab);
  const setTab = useUiStore((state) => state.setTab);
  const openPositions = useAccountStore((state) => state.positions.length);
  const active: PanelTab = isDesktop ? panelTab : mobileTab;

  return (
    <div
      role="group"
      aria-label={t('tabs.label')}
      className={cx(
        visible ? 'flex' : 'hidden',
        'flex-none border-b border-line',
        !isDesktop && 'bg-surface',
      )}
    >
      {(isDesktop ? DESKTOP_TABS : MOBILE_TABS).map((tab) => (
        <button
          key={tab}
          id={panelTabId(tab)}
          type="button"
          data-testid={`tab-${tab}`}
          aria-pressed={tab === active}
          onClick={() => setTab(tab)}
          className={cx(
            isDesktop ? 'min-h-10 px-4 text-sm' : 'min-h-11 flex-1 text-sm',
            tab === active
              ? cx(isDesktop ? 'font-semibold' : 'font-bold', 'shadow-[inset_0_-3px_0_var(--text)]')
              : 'text-muted',
          )}
        >
          {tab === 'positions' && openPositions > 0
            ? t('tabs.positionsCount', { n: openPositions })
            : t(`tabs.${tab}`)}
        </button>
      ))}
      {trailing}
    </div>
  );
}
