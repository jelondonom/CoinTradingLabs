import { t } from '../i18n/index.js';
import { cx } from '../lib/cx.js';
import { useThemeStore } from '../stores/theme-store.js';

/** Botón de tema. El texto dice a cuál se pasa; `data-state`, cuál está puesto. */
export function ThemeToggle({ className }: { className?: string }) {
  const theme = useThemeStore((state) => state.theme);
  const toggleTheme = useThemeStore((state) => state.toggleTheme);
  return (
    <button
      type="button"
      data-testid="theme-toggle"
      data-state={theme}
      onClick={toggleTheme}
      className={cx(
        'min-h-11 min-w-11 px-1 text-sm font-semibold underline underline-offset-4',
        className,
      )}
    >
      {t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark')}
    </button>
  );
}
