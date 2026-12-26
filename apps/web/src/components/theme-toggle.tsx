import { t } from '../i18n/index.js';
import { useThemeStore } from '../stores/theme-store.js';
import { Icon } from './ui/icon.js';

/** Botón de tema. El ícono y el nombre dicen a cuál se pasa; `data-state`, cuál está puesto. */
export function ThemeToggle() {
  const theme = useThemeStore((state) => state.theme);
  const toggleTheme = useThemeStore((state) => state.toggleTheme);
  const label = t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark');
  return (
    <button
      type="button"
      data-testid="theme-toggle"
      data-state={theme}
      aria-label={label}
      title={label}
      onClick={toggleTheme}
      // El `!` hace falta: `index.css` define el foco fuera de las capas de Tailwind.
      className="grid size-11 flex-none place-items-center rounded-control text-muted hover:bg-raised hover:text-text focus-visible:-outline-offset-2! lg:size-8"
    >
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={20} className="lg:size-4.5" />
    </button>
  );
}
