import type { AccountView } from '@coin/shared';
import { t, type MessageKey } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { dataValue } from '../../lib/data-value.js';
import { formatMoney } from '../../lib/format.js';
import { useAccountStore, type AccountConnection } from '../../stores/account-store.js';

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

/** Resultado con flecha y signo, nunca solo color: `▲ +12,50 USD`, `▼ −8,20 USD`. */
function formatPnl(value: number): { text: string; arrow: string; tone: string } {
  const text = formatMoney(value);
  if (text.startsWith('−')) return { text, arrow: '▼', tone: 'text-down' };
  if (/[1-9]/.test(text)) return { text: `+${text}`, arrow: '▲', tone: 'text-up' };
  return { text, arrow: '', tone: '' };
}

type FiguresProps = {
  figures: readonly AccountFigure[];
  account: AccountView | null;
  connection: AccountConnection;
  /** `bar`: etiqueta pequeña encima, alineado a la derecha. `list`: filas etiqueta–valor. */
  layout: 'bar' | 'list';
};

/**
 * Saldo, equity y P&L realizado tal como los manda el servidor (`accountView`). Sin dato todavía,
 * una raya y sin `data-value`. Mientras el WS de cuenta reconecta, los valores se atenúan: pueden
 * no estar al día.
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
              stale && 'opacity-60',
            )}
          >
            <span className={cx('text-muted', layout === 'bar' ? 'block text-[11px]' : 'text-sm')}>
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

/** Las mismas cifras, leídas del store de cuenta. */
export function AccountFigures(props: Pick<FiguresProps, 'figures' | 'layout'>) {
  const account = useAccountStore((state) => state.account);
  const connection = useAccountStore((state) => state.connection);
  return <AccountFiguresView {...props} account={account} connection={connection} />;
}
