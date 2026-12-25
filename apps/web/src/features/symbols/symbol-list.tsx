import { INSTRUMENTS, type AssetClass, type Instrument } from '@coin/shared';
import { memo, useMemo, useState } from 'react';
import { PriceMove } from '../../components/price-move.js';
import { t, type MessageKey } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { dataValue } from '../../lib/data-value.js';
import { formatPrice } from '../../lib/format.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { filterInstruments, type AssetFilter } from './filter-instruments.js';
import { symbolState, type SymbolState } from './symbol-state.js';

const FILTERS: readonly AssetFilter[] = ['all', 'crypto', 'stock', 'commodity', 'forex'];

const FILTER_LABEL: Record<AssetFilter, string> = {
  all: t('symbols.all'),
  crypto: t('symbols.crypto'),
  stock: t('symbols.stock'),
  commodity: t('symbols.commodity'),
  forex: t('symbols.forex'),
} satisfies Record<AssetClass | 'all', string>;

/** Aviso visible de cada estado; `live` y `no-price` no llevan aviso. */
const STATE_NOTICE: Record<SymbolState, MessageKey | null> = {
  live: null,
  'no-price': null,
  stale: 'symbols.stale',
  unavailable: 'symbols.unavailable',
};

const SymbolRow = memo(function SymbolRow({ instrument }: { instrument: Instrument }) {
  const { symbol } = instrument;
  const last = useMarketStore((state) => state.ticks[symbol]?.last);
  const direction = useMarketStore((state) => state.directions[symbol] ?? 0);
  // Un solo valor: la fila se vuelve a dibujar solo cuando cambia su estado, no con cada segundo
  // del reloj sin conexión.
  const state = useMarketStore((market) =>
    symbolState({
      symbol,
      hasTick: market.ticks[symbol] !== undefined,
      stale: market.stale[symbol] === true,
      marketOpen: market.marketOpen[symbol] !== false,
      connected: market.connection === 'live',
      msSinceTick: market.clock - (market.receivedAt[symbol] ?? market.clock),
    }),
  );
  const active = useUiStore((ui) => ui.symbol === symbol);
  const selectSymbol = useUiStore((ui) => ui.selectSymbol);
  const notice = STATE_NOTICE[state];

  return (
    <li>
      <button
        type="button"
        data-testid={`symbol-row-${symbol}`}
        aria-current={active ? 'true' : undefined}
        onClick={() => selectSymbol(symbol)}
        className={cx(
          'flex min-h-13 w-full items-center gap-2 border-b border-line px-3 py-1.5 text-left',
          active && 'bg-raised',
        )}
      >
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{symbol}</span>
          <span className="block truncate text-xs text-muted">{instrument.name}</span>
          {/* Siempre existe para llevar `data-state`; sin aviso queda oculto y no ocupa espacio.
              Va en su propia línea: al lado del nombre, en la barra de escritorio (244 px) dejaba
              el símbolo sin espacio. */}
          <span
            data-testid={`symbol-status-${symbol}`}
            data-state={state}
            className={
              notice
                ? 'mt-0.5 block w-fit max-w-full truncate rounded-full border border-dashed border-muted px-2 py-0.5 text-xs text-muted'
                : 'hidden'
            }
          >
            {notice && `⚠ ${t(notice)}`}
          </span>
        </span>
        <span className={cx('text-right tabular-nums', notice && 'text-muted')}>
          <span
            data-testid={`symbol-price-${symbol}`}
            data-value={dataValue(last)}
            className="block font-semibold"
          >
            {formatPrice(last, instrument.pricePrecision)}
          </span>
          <PriceMove direction={direction} className="block text-xs" />
        </span>
      </button>
    </li>
  );
});

export function SymbolList() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<AssetFilter>('all');
  const visible = useMemo(() => filterInstruments(INSTRUMENTS, query, filter), [query, filter]);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface">
      <div className="flex-none p-3 pb-2">
        <label className="block">
          <span className="sr-only">{t('symbols.search')}</span>
          <input
            type="search"
            data-testid="symbols-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('symbols.search')}
            className="min-h-11 w-full rounded-lg border border-control bg-bg px-3 text-base placeholder:text-muted lg:min-h-9 lg:text-sm"
          />
        </label>
        <div
          role="group"
          aria-label={t('symbols.filters')}
          className="mt-2 flex gap-1 overflow-x-auto [scrollbar-width:none] lg:flex-wrap"
        >
          {FILTERS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={option === filter}
              onClick={() => setFilter(option)}
              className={cx(
                'min-h-11 flex-none rounded-md border px-2.5 text-sm lg:min-h-8 lg:px-2 lg:text-xs',
                option === filter
                  ? 'border-text bg-text font-semibold text-surface'
                  : 'border-control text-muted',
              )}
            >
              {FILTER_LABEL[option]}
            </button>
          ))}
        </div>
      </div>
      {visible.length === 0 ? (
        <p className="p-4 text-sm text-muted">{t('symbols.empty')}</p>
      ) : (
        // `relative`: los textos `sr-only` de `PriceMove` (position: absolute) quedan dentro de la
        // lista con scroll. Sin un ancestro posicionado escapaban del recorte y alargaban la página.
        <ul className="relative min-h-0 flex-1 overflow-y-auto">
          {visible.map((instrument) => (
            <SymbolRow key={instrument.symbol} instrument={instrument} />
          ))}
        </ul>
      )}
    </div>
  );
}
