import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { formatMoney, formatPnl } from '../../lib/format.js';
import type { SessionStatus } from '../../stores/session-store.js';
import { LogoutButton } from '../auth/logout-button.js';
import { MyRank } from '../leaderboard/my-rank.js';
import { formatReturn } from '../leaderboard/return-format.js';
import { ACCOUNT_TAB_FIGURES, AccountFigures } from './account-figures.js';
import { useLiveAccount } from './live-account.js';

/**
 * El patrimonio en grande y lo ganado o perdido desde el saldo inicial. El % se corta a dos decimales
 * como en el ranking (D-25), para que digan lo mismo. Sin `data-testid`: `account-equity` está en la
 * barra superior.
 */
function EquitySummary() {
  const account = useLiveAccount();
  const result = account && account.equity - account.initialBalance;
  const pnl = result === null ? null : formatPnl(result);
  return (
    <div className="p-3 tabular-nums">
      <p className="text-sm text-muted">{t('account.equity')}</p>
      <p className="text-28 font-semibold">{account ? formatMoney(account.equity) : '—'}</p>
      {account && result !== null && pnl && (
        <p className={cx('text-sm', pnl.tone)}>
          <span className="sr-only">{t('account.sinceStart')}: </span>
          {pnl.arrow && <span aria-hidden="true">{pnl.arrow} </span>}
          {pnl.text} ({formatReturn((result / account.initialBalance) * 100).value})
        </p>
      )}
    </div>
  );
}

/**
 * "Cuenta" de celular. Solo se pide ingresar si el servidor dijo que no hay sesión; si no se pudo
 * comprobar, avisa la franja de arriba.
 */
export function AccountTab({ status }: { status: SessionStatus }) {
  return (
    <section className="flex flex-1 flex-col overflow-y-auto bg-surface">
      <h2 className="flex min-h-13 flex-none items-center border-b border-line px-3 text-xl font-semibold">
        {t('account.title')}
      </h2>
      {status === 'authenticated' && (
        <>
          <EquitySummary />
          <dl>
            <AccountFigures layout="list" figures={ACCOUNT_TAB_FIGURES} />
            <MyRank layout="list" />
          </dl>
          <LogoutButton className="m-3" />
        </>
      )}
      {status === 'anonymous' && <p className="p-3 text-sm text-muted">{t('account.noSession')}</p>}
    </section>
  );
}
