import { INITIAL_BALANCE_USD } from '@coin/shared';
import { AccountFigures, barFigures } from '../features/account/account-figures.js';
import { Figure } from '../features/account/figure.js';
import { LogoutButton } from '../features/auth/logout-button.js';
import { MyRank } from '../features/leaderboard/my-rank.js';
import { t } from '../i18n/index.js';
import { formatMoney } from '../lib/format.js';
import { useSessionStore } from '../stores/session-store.js';
import { ConnectionIndicator } from './connection-status.js';
import { ThemeToggle } from './theme-toggle.js';
import { Logo } from './ui/logo.js';

/**
 * Barra superior. En celular solo caben el patrimonio y el tema: las demás cifras, el puesto y "Salir"
 * van en "Cuenta". Con letra grande, lo que no cabe baja a otra línea.
 */
export function TopBar({ isDesktop }: { isDesktop: boolean }) {
  const authenticated = useSessionStore((state) => state.status === 'authenticated');
  return (
    <header className="flex min-h-12 flex-none flex-wrap items-center gap-x-3 border-b border-line bg-surface pl-3 lg:min-h-14 lg:gap-x-4 lg:pr-3 lg:pl-4">
      <h1 className="flex">
        <Logo full={isDesktop} className="h-7.5 lg:h-8.5" />
      </h1>
      <ConnectionIndicator />
      <dl className="ml-auto flex gap-6 lg:mr-2">
        {authenticated ? (
          <>
            <AccountFigures layout="bar" figures={barFigures(isDesktop)} />
            {isDesktop && <MyRank layout="bar" />}
          </>
        ) : (
          <Figure layout="bar" label={t('account.initialBalance')}>
            {formatMoney(INITIAL_BALANCE_USD)}
          </Figure>
        )}
      </dl>
      <ThemeToggle />
      {isDesktop && authenticated && <LogoutButton />}
    </header>
  );
}
