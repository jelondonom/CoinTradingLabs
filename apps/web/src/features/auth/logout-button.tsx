import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { session } from './session.js';

/** "Salir": en escritorio va en la barra superior y en celular, en "Cuenta". */
export function LogoutButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      data-testid="logout"
      onClick={() => void session.logout()}
      className={cx(
        'min-h-11 flex-none rounded-control border border-control px-3 text-sm font-semibold hover:bg-raised lg:min-h-9 lg:text-13',
        className,
      )}
    >
      {t('session.logout')}
    </button>
  );
}
