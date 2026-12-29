import { INSTRUMENTS, type AssetClass, type Instrument } from '@coin/shared';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { RetryLine } from '../../components/retry-line.js';
import { IconButton } from '../../components/ui/button.js';
import { Field } from '../../components/ui/field.js';
import { Icon } from '../../components/ui/icon.js';
import { Notice } from '../../components/ui/notice.js';
import { Panel } from '../../components/ui/panel.js';
import { Tab, Tabs } from '../../components/ui/tabs.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { dataValue } from '../../lib/data-value.js';
import { focusById } from '../../lib/focus.js';
import { formatChange, formatPrice } from '../../lib/format.js';
import { ignoreSecondClick } from '../../lib/second-click.js';
import { useFavoritesStore } from '../../stores/favorites-store.js';
import { useMarketStore } from '../../stores/market-store.js';
import { useMarketSummaryStore } from '../../stores/market-summary-store.js';
import { useUiStore } from '../../stores/ui-store.js';
import { DayChange, useDayChange } from './day-change.js';
import { DayRange } from './day-range.js';
import { favoritesFirst, filterInstruments, type AssetFilter } from './filter-instruments.js';
import { Sparkline } from './sparkline.js';
import { STATE_NOTICE, symbolStateIn } from './symbol-state.js';
import { loadMarketSummary } from './use-market-summary.js';

const FILTERS: readonly AssetFilter[] = ['all', 'crypto', 'stock', 'commodity', 'forex'];

const FILTER_LABEL: Record<AssetFilter, string> = {
  all: t('symbols.all'),
  crypto: t('symbols.crypto'),
  stock: t('symbols.stock'),
  commodity: t('symbols.commodity'),
  forex: t('symbols.forex'),
} satisfies Record<AssetClass | 'all', string>;

/** `id` de la pestaña de una categoría: recibe el foco al pulsar "Reintentar", que se quita. */
function filterTabId(filter: AssetFilter): string {
  return `symbols-filter-tab-${filter}`;
}

/**
 * El símbolo, su mini-gráfica, el precio y el cambio de 24 h. Va aparte de la fila porque se vuelve a dibujar
 * con cada precio. Si no llegan precios, el aviso ocupa el lugar del cambio, como en la cabecera.
 */
function RowContent({ instrument }: { instrument: Instrument }) {
  const { symbol, name, pricePrecision } = instrument;
  const last = useMarketStore((market) => market.ticks[symbol]?.last);
  // Un solo valor: no se vuelve a dibujar con cada segundo del reloj sin conexión.
  const state = useMarketStore((market) => symbolStateIn(market, symbol));
  const summary = useMarketSummaryStore(({ summaries }) => summaries[symbol]);
  const { tone } = formatChange(useDayChange(symbol));
  const notice = STATE_NOTICE[state];

  return (
    // A la izquierda queda libre el lugar de la estrella.
    // Con la letra muy grande nada se encima: la mini-gráfica baja a donde el recorte la esconde y, si ni así
    // cabe, el precio pasa a otra línea.
    <span className="flex flex-wrap items-center gap-x-2 py-2 pr-3 pl-11 lg:py-1 lg:pl-8">
      <span className="flex grow basis-0 flex-wrap gap-x-2 overflow-y-clip">
        <span className="grid grow basis-22">
          <span className="font-semibold">{symbol}</span>
          {/* `w-0 min-w-full`: el nombre se corta donde haga falta; el símbolo, nunca. */}
          <span className="w-0 min-w-full truncate text-xs text-muted">{name}</span>
        </span>
        {!notice && (
          <span className="h-0">
            <Sparkline summary={summary} className={cx('mt-1.5', tone)} />
          </span>
        )}
      </span>
      {/* El mínimo alinea las mini-gráficas. En px, para que no crezca con la letra. */}
      <span className="ml-auto grid min-w-[76px] justify-items-end">
        <span
          data-testid={`symbol-price-${symbol}`}
          data-value={dataValue(last)}
          className={cx('tabular-nums', notice && 'text-muted')}
        >
          {formatPrice(last, pricePrecision)}
        </span>
        {/* Siempre existe, para llevar `data-state`. Sin aviso queda oculto. */}
        <span
          data-testid={`symbol-status-${symbol}`}
          data-state={state}
          className={notice ? 'flex items-center gap-1 text-xs text-warn-text' : 'hidden'}
        >
          {notice && (
            <>
              <Icon name="warning" size={14} />
              {t(notice)}
            </>
          )}
        </span>
        {!notice && (
          <DayChange symbol={symbol} testId={`symbol-change-${symbol}`} className="text-xs" />
        )}
      </span>
    </span>
  );
}

const SymbolRow = memo(function SymbolRow({ instrument }: { instrument: Instrument }) {
  const { symbol } = instrument;
  const row = useRef<HTMLLIElement>(null);
  const active = useUiStore((ui) => ui.symbol === symbol);
  const selectSymbol = useUiStore((ui) => ui.selectSymbol);
  const favorite = useFavoritesStore(({ favorites }) => favorites.includes(symbol));
  const toggleFavorite = useFavoritesStore((state) => state.toggleFavorite);

  return (
    // `relative`: da su lugar a la estrella y a la línea naranja. Además deja dentro de la lista los textos
    // `sr-only` (position: absolute), que sin él escapan del recorte y alargan la página.
    <li
      ref={row}
      className={cx(
        'relative hover:bg-raised',
        active &&
          'bg-raised before:absolute before:inset-y-0 before:left-0 before:border-l-3 before:border-brand',
      )}
    >
      <button
        type="button"
        data-testid={`symbol-row-${symbol}`}
        aria-current={active ? 'true' : undefined}
        onClick={() => selectSymbol(symbol)}
        className="block w-full text-left text-sm focus-visible:-outline-offset-2! lg:text-13"
      >
        <RowContent instrument={instrument} />
        {active && <DayRange instrument={instrument} />}
      </button>
      {/* Va encima de la fila, y no dentro: un botón no puede llevar otro adentro. */}
      <IconButton
        icon={favorite ? 'star-filled' : 'star'}
        label={t('symbols.favorite', { symbol })}
        size="row"
        // Hacia abajo taparía la estrella siguiente.
        tooltipSide="left"
        data-testid={`symbol-favorite-${symbol}`}
        aria-pressed={favorite}
        onClick={({ detail }) => {
          // La fila cambia de lugar: el segundo clic de un doble clic marcaría la que quedó ahí.
          ignoreSecondClick();
          flushSync(() => toggleFavorite(symbol));
          // La lista sigue a la que se marca, para que se vea su estrella llena. Con el teclado
          // (`detail` en 0), también a la que se quita: el foco no puede quedar fuera de la vista.
          if (!favorite || detail === 0) row.current?.scrollIntoView({ block: 'nearest' });
        }}
        className="absolute top-1 left-0 lg:top-2.5 lg:left-1"
      />
    </li>
  );
});

/**
 * Seguimiento (R8): los símbolos por categoría, con los favoritos de primeros. En escritorio es una
 * pestaña de la columna derecha; en celular, su propia sección.
 */
export function SymbolList() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<AssetFilter>('all');
  const favorites = useFavoritesStore((state) => state.favorites);
  const visible = useMemo(
    () => favoritesFirst(filterInstruments(INSTRUMENTS, query, filter), favorites),
    [query, filter, favorites],
  );

  const summaryFailed = useMarketSummaryStore((state) => state.failure !== null);
  const loading = useMarketSummaryStore((state) => state.loading);
  const [retried, setRetried] = useState(false);
  useEffect(() => {
    if (!loading) setRetried(false);
  }, [loading]);

  return (
    <Panel
      title={t('nav.markets')}
      screen
      className="flex-1"
      actions={
        <div className="flex-1">
          <Field
            type="search"
            data-testid="symbols-search"
            label={t('symbols.search')}
            hideLabel
            icon="search"
            placeholder={t('symbols.searchHint')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      }
      tabs={
        <Tabs label={t('symbols.filters')}>
          {FILTERS.map((option) => (
            <Tab
              key={option}
              id={filterTabId(option)}
              aria-pressed={option === filter}
              onClick={() => setFilter(option)}
              // Un poco más juntas: si no, las cinco no caben en una línea de la columna.
              className="lg:-mr-1"
            >
              {FILTER_LABEL[option]}
            </Tab>
          ))}
        </Tabs>
      }
    >
      {summaryFailed && (
        <RetryLine
          message={t('symbols.summaryError')}
          // Los pedidos automáticos no cuentan, igual que en el ranking.
          retrying={retried && loading}
          onRetry={() => {
            setRetried(true);
            focusById(filterTabId(filter));
            void loadMarketSummary();
          }}
        />
      )}
      {visible.length === 0 ? (
        <Notice variant="empty">{t('symbols.empty')}</Notice>
      ) : (
        <ul>
          {visible.map((instrument) => (
            <SymbolRow key={instrument.symbol} instrument={instrument} />
          ))}
        </ul>
      )}
    </Panel>
  );
}
