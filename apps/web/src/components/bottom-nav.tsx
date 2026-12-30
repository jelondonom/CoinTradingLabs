import type { IconName } from '../assets/icons.js';
import { t } from '../i18n/index.js';
import { useUiStore, type NavSection } from '../stores/ui-store.js';
import { Icon } from './ui/icon.js';

const SECTIONS: readonly { section: NavSection; icon: IconName }[] = [
  { section: 'terminal', icon: 'candles' },
  { section: 'markets', icon: 'watchlist' },
  { section: 'ranking', icon: 'ranking' },
  { section: 'account', icon: 'account' },
];

/** Barra de abajo, solo en celular (R7): la sección que se ve lleva la línea naranja. */
export function BottomNav({ hidden }: { hidden: boolean }) {
  const nav = useUiStore((state) => state.nav);
  const setNav = useUiStore((state) => state.setNav);
  return (
    <nav
      aria-label={t('nav.label')}
      hidden={hidden}
      className="flex min-h-14 flex-none border-t border-line bg-surface lg:hidden"
    >
      {SECTIONS.map(({ section, icon }) => (
        <button
          key={section}
          type="button"
          data-testid={`nav-${section}`}
          aria-current={section === nav ? 'page' : undefined}
          onClick={() => setNav(section)}
          // El anillo de foco va por dentro: por fuera, `<main>` le taparía el borde de arriba. La línea es un
          // borde, y no un fondo, porque el alto contraste de Windows borra los fondos.
          className="relative flex min-w-0 flex-1 flex-col items-center gap-0.5 pt-2 pb-1 text-11 text-muted focus-visible:-outline-offset-2! aria-[current]:font-semibold aria-[current]:text-text aria-[current]:after:absolute aria-[current]:after:inset-x-3 aria-[current]:after:top-0 aria-[current]:after:border-t-3 aria-[current]:after:border-brand"
        >
          <Icon name={icon} size={22} />
          {/* Con la letra muy grande, "Seguimiento" pasa a dos líneas en vez de sacar a "Cuenta". */}
          <span className="max-w-full wrap-break-word hyphens-auto">{t(`nav.${section}`)}</span>
        </button>
      ))}
    </nav>
  );
}
