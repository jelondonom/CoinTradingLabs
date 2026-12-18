import type { AccountView } from '@coin/shared';
import { t, type MessageKey } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { dataValue } from '../../lib/data-value.js';
import { formatMoney, formatPnl } from '../../lib/format.js';
import { useAccountStore, type AccountConnection } from '../../stores/account-store.js';
import { useLiveAccount } from './live-account.js';

export type AccountFigure = 'balance' | 'equity' | 'realizedPnl';

/**
 * Cifras de la barra según el ancho (Gerente, 2026-12-06): en escritorio las tres; en celular solo
 * el patrimonio, y el resto va en la pestaña "Cuenta" (`ACCOUNT_TAB_FIGURES`).
 */
export function barFigures(isDesktop: boolean): readonly AccountFigure[] {
  return isDesktop ? ['balance', 'equity', 'realizedPnl'] : ['equity'];
}

/** Cifras de la pestaña "Cuenta" (solo celular): las que no caben en la barra. */
export const ACCOUNT_TAB_FIGURES: readonly AccountFigure[] = ['balance', 'realizedPnl'];

const FIGURE: Record<AccountFigure, { testId: string; label: MessageKey }> = {
  balance: { testId: 'account-balance', label: 'account.balance' },
  equity: { testId: 'account-equity', label: 'account.equity' },
  realizedPnl: { testId: 'account-realized-pnl', label: 'account.realizedPnl' },
};

type FiguresProps = {
  figures: readonly AccountFigure[];
  account: AccountView | null;
  connection: AccountConnection;
  /** `bar`: etiqueta pequeña encima, alineado a la derecha. `list`: filas etiqueta–valor. */
  layout: 'bar' | 'list';
};

/**
 * Saldo, equity y P&L realizado de la cuenta que recibe (`accountView`). Sin dato todavía,
 * una raya y sin `data-value`. Mientras el WS de cuenta reconecta, la etiqueta lleva `◌`, como la
 * pastilla de conexión: los valores pueden no estar al día. No se atenúan, para no bajar el contraste.
 */
export function AccountFiguresView({ figures, account, connection, layout }: FiguresProps) {
  const stale = connection === 'reconnecting';
  return (
    <>
      {figures.map((figure) => {
        const { testId, label } = FIGURE[figure];
        const value = account?.[figure];
        const pnl = figure === 'realizedPnl' && value !== undefined ? formatPnl(value) : null;
        const shown = value === undefined ? '—' : (pnl?.text ?? formatMoney(value));
        return (
          <span
            key={figure}
            className={cx(
              layout === 'bar'
                ? 'block text-right leading-tight'
                : 'flex items-baseline justify-between gap-4 border-b border-line py-3',
            )}
          >
            <span className={cx('text-muted', layout === 'bar' ? 'block text-[11px]' : 'text-sm')}>
              {stale && <span aria-hidden="true">◌ </span>}
              {t(label)}
            </span>
            <span
              data-testid={testId}
              data-value={dataValue(value)}
              className={cx(
                'tabular-nums font-bold whitespace-nowrap',
                layout === 'bar' ? 'block text-sm' : 'text-base',
                pnl?.tone,
              )}
            >
              {pnl?.arrow && <span aria-hidden="true">{pnl.arrow} </span>}
              {shown}
              {stale && <span className="sr-only"> ({t('account.updating')})</span>}
            </span>
          </span>
        );
      })}
    </>
  );
}

/**
 * Las mismas cifras, del store de cuenta, con el patrimonio recalculado con el precio vivo entre
 * eventos (P1 de F7). Su `data-value` es ese valor (regla 4 de `docs/qa/data-testid.md`).
 */
export function AccountFigures(props: Pick<FiguresProps, 'figures' | 'layout'>) {
  const account = useLiveAccount();
  const connection = useAccountStore((state) => state.connection);
  return <AccountFiguresView {...props} account={account} connection={connection} />;
}
