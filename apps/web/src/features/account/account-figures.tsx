import type { AccountView } from '@coin/shared';
import { t, type MessageKey } from '../../i18n/index.js';
import { formatMoney, formatPnl } from '../../lib/format.js';
import { useAccountStore, type AccountConnection } from '../../stores/account-store.js';
import { Figure, type FigureLayout } from './figure.js';
import { useLiveAccount } from './live-account.js';

export type AccountFigure =
  'balance' | 'equity' | 'unrealizedPnl' | 'realizedPnl' | 'initialBalance';

/**
 * Cifras de la barra según el ancho (Gerente, 2026-12-06): en escritorio las tres; en celular solo
 * el patrimonio, y el resto va en "Cuenta" (`ACCOUNT_TAB_FIGURES`).
 */
export function barFigures(isDesktop: boolean): readonly AccountFigure[] {
  return isDesktop ? ['balance', 'equity', 'realizedPnl'] : ['equity'];
}

/** Cifras de "Cuenta" (solo celular), debajo del patrimonio. */
export const ACCOUNT_TAB_FIGURES: readonly AccountFigure[] = [
  'balance',
  'unrealizedPnl',
  'realizedPnl',
  'initialBalance',
];

/** `result`: es ganancia o pérdida, y lleva flecha, signo y color. */
const FIGURE: Record<AccountFigure, { label: MessageKey; testId?: string; result?: true }> = {
  balance: { label: 'account.balance', testId: 'account-balance' },
  equity: { label: 'account.equity', testId: 'account-equity' },
  unrealizedPnl: {
    label: 'positions.totalOpen',
    testId: 'account-unrealized-pnl',
    result: true,
  },
  realizedPnl: { label: 'account.realizedPnl', testId: 'account-realized-pnl', result: true },
  initialBalance: { label: 'account.initialBalance' },
};

/** El texto de una cifra. Sin dato todavía, una raya. */
function shown(value: number | undefined, result: boolean | undefined) {
  if (value === undefined) return { text: '—', arrow: '', tone: '' };
  return result ? formatPnl(value) : { text: formatMoney(value), arrow: '', tone: '' };
}

type FiguresProps = {
  figures: readonly AccountFigure[];
  account: AccountView | null;
  connection: AccountConnection;
  layout: FigureLayout;
};

/**
 * Cifras de la cuenta que recibe (`accountView`). Mientras el WS de cuenta reconecta, la etiqueta
 * lleva `◌`: los valores pueden no estar al día. No se atenúan, para no bajar el contraste.
 */
export function AccountFiguresView({ figures, account, connection, layout }: FiguresProps) {
  const stale = connection === 'reconnecting';
  return figures.map((figure) => {
    const { label, testId, result } = FIGURE[figure];
    const value = account?.[figure];
    const { text, arrow, tone } = shown(value, result);
    return (
      <Figure
        key={figure}
        layout={layout}
        label={
          <>
            {stale && <span aria-hidden="true">◌ </span>}
            {t(label)}
          </>
        }
        testId={testId}
        value={value}
        tone={tone}
      >
        {arrow && <span aria-hidden="true">{arrow} </span>}
        {text}
        {stale && <span className="sr-only"> ({t('account.updating')})</span>}
      </Figure>
    );
  });
}

/**
 * Las mismas cifras, del store de cuenta, con el patrimonio y el resultado abierto recalculados con
 * el precio vivo entre eventos (P1 de F7). Su `data-value` es ese valor (regla 4 de
 * `docs/qa/data-testid.md`).
 */
export function AccountFigures(props: Pick<FiguresProps, 'figures' | 'layout'>) {
  const account = useLiveAccount();
  const connection = useAccountStore((state) => state.connection);
  return <AccountFiguresView {...props} account={account} connection={connection} />;
}
