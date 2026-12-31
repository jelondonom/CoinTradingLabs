import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { dataValue } from '../../lib/data-value.js';
import { formatPnl } from '../../lib/format.js';
import { useLiveAccount } from '../account/live-account.js';

type OpenTotalProps = {
  /** En celular no lleva: ese nombre ya lo tiene la cifra de "Cuenta" (`account-figures.tsx`). */
  testId?: string;
  className?: string;
};

/** "Resultado abierto", con el mismo cálculo que las filas: su suma exacta (P1). Sin cuenta, nada. */
export function OpenTotal({ testId, className }: OpenTotalProps) {
  const unrealized = useLiveAccount()?.unrealizedPnl;
  if (unrealized === undefined) return null;
  const { text, arrow, tone } = formatPnl(unrealized);
  return (
    <p className={cx('flex flex-wrap gap-x-1.5 text-sm lg:text-13', className)}>
      <span className="text-muted">{t('positions.totalOpen')}</span>
      <span
        data-testid={testId}
        data-value={dataValue(unrealized)}
        className={cx('font-semibold whitespace-nowrap tabular-nums', tone)}
      >
        {arrow && <span aria-hidden="true">{arrow} </span>}
        {text}
      </span>
    </p>
  );
}
