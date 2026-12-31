import type { IconName } from '../assets/icons.js';
import { t, type MessageKey } from '../i18n/index.js';
import { useUiStore, type SideTab } from '../stores/ui-store.js';
import { Toolbar } from './ui/toolbar.js';

type SideRailProps = {
  /** Las pestañas que hay, de arriba abajo. */
  tabs: readonly { tab: SideTab; icon: IconName; title: MessageKey }[];
  hidden?: boolean;
  className?: string;
};

/**
 * Barra de íconos a la derecha, solo en escritorio (R7): elige lo que va encima del ticket. El último
 * botón oculta la columna, para agrandar la gráfica, y la vuelve a mostrar.
 */
export function SideRail({ tabs, hidden, className }: SideRailProps) {
  const sideTab = useUiStore((state) => state.sideTab);
  const sideOpen = useUiStore((state) => state.sideOpen);
  const setSideTab = useUiStore((state) => state.setSideTab);
  const toggleSide = useUiStore((state) => state.toggleSide);

  return (
    <Toolbar
      variant="rail"
      label={t('side.label')}
      hidden={hidden}
      className={className}
      groups={[
        tabs.map(({ tab, icon, title }) => ({
          icon,
          label: t(title),
          'data-testid': `tab-${tab}`,
          'aria-pressed': sideOpen && tab === sideTab,
          onClick: () => setSideTab(tab),
        })),
        [
          {
            icon: sideOpen ? 'panel-hide' : 'panel-show',
            label: t(sideOpen ? 'side.hide' : 'side.show'),
            'data-testid': 'sidebar-toggle',
            'aria-expanded': sideOpen,
            onClick: toggleSide,
          },
        ],
      ]}
    />
  );
}
