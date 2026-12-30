import { getInstrument } from '@coin/shared';
import type { ReactNode } from 'react';
import { Icon } from '../../components/ui/icon.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { dataValue } from '../../lib/data-value.js';
import { formatPrice } from '../../lib/format.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { DayChange } from './day-change.js';
import { STATE_NOTICE, symbolStateIn } from './symbol-state.js';

type SymbolHeaderProps = {
  isDesktop: boolean;
  className?: string;
  /** Los botones del final de la fila. */
  children?: ReactNode;
};

/**
 * Símbolo activo, su precio y el cambio de 24 h. En celular, tocar el símbolo abre la lista de
 * mercados; en escritorio la lista ya está a la vista y el símbolo es solo texto.
 *
 * Si no llegan precios, el aviso ocupa el lugar del cambio: se calcula con el precio en vivo, y sin él
 * sería engañoso.
 */
export function SymbolHeader({ isDesktop, className, children }: SymbolHeaderProps) {
  const symbol = useUiStore((state) => state.symbol);
  const setNav = useUiStore((state) => state.setNav);
  const last = useMarketStore((state) => state.ticks[symbol]?.last);
  const notice = useMarketStore((market) => STATE_NOTICE[symbolStateIn(market, symbol)]);
  const { name, pricePrecision } = getInstrument(symbol);

  return (
    <div
      className={cx(
        'flex min-h-12 flex-wrap items-center gap-x-2.5 border-b border-line px-3 whitespace-nowrap lg:min-h-11 lg:flex-nowrap',
        className,
      )}
    >
      {isDesktop ? (
        <>
          <span data-testid="header-symbol" className="text-base font-semibold">
            {symbol}
          </span>
          <span title={name} className="min-w-0 truncate text-13 text-muted">
            {name}
          </span>
        </>
      ) : (
        <button
          type="button"
          data-testid="header-symbol"
          onClick={() => setNav('markets')}
          aria-label={`${t('symbols.change')}: ${symbol}`}
          className="flex min-h-11 items-center gap-1.5 text-base font-semibold focus-visible:-outline-offset-2!"
        >
          {symbol}
          <Icon name="chevron-down" className="text-muted" />
        </button>
      )}
      {/* Si no caben en la misma línea, el cambio queda debajo del precio, sin aumentar el alto de la fila. */}
      <div className="flex flex-1 flex-wrap items-center justify-end gap-x-2.5 lg:flex-none lg:flex-nowrap">
        <span
          data-testid="header-price"
          data-value={dataValue(last)}
          className="text-xl leading-6 font-semibold tabular-nums"
        >
          {formatPrice(last, pricePrecision)}
        </span>
        {notice ? (
          <span className="flex items-center gap-1 text-xs text-warn-text">
            <Icon name="warning" size={14} />
            {t(notice)}
          </span>
        ) : (
          <DayChange symbol={symbol} testId="header-change" className="text-13" />
        )}
      </div>
      {children}
    </div>
  );
}
