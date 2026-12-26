import { INITIAL_BALANCE_USD, getInstrument } from '@coin/shared';
import { useEffect, useState } from 'react';
import { ConnectionBanner, ConnectionPill } from './components/connection-status.js';
import { ErrorBoundary } from './components/error-boundary.js';
import { PanelTabs } from './components/panel-tabs.js';
import { PriceMove } from './components/price-move.js';
import { RetryLine } from './components/retry-line.js';
import { SkipLink, TICKET_SECTION_ID } from './components/skip-link.js';
import { ThemeToggle } from './components/theme-toggle.js';
import {
  ACCOUNT_TAB_FIGURES,
  AccountFigures,
  barFigures,
} from './features/account/account-figures.js';
import { LoginScreen } from './features/auth/login-screen.js';
import { redirectFor } from './features/auth/session-redirect.js';
import { session } from './features/auth/session.js';
import { ChartToolbar } from './features/chart/chart-toolbar.js';
import { PriceChart } from './features/chart/price-chart.js';
import { OrderTicket } from './features/order-ticket/order-ticket.js';
import { RankingControls, RankingView } from './features/leaderboard/ranking-view.js';
import { PositionsPanel } from './features/positions/positions-panel.js';
import { SymbolList } from './features/symbols/symbol-list.js';
import { t } from './i18n/index.js';
import { cx } from './lib/cx.js';
import { dataValue } from './lib/data-value.js';
import { focusById } from './lib/focus.js';
import { formatMoney, formatPrice } from './lib/format.js';
import { navigate, useRoute, type Route } from './lib/router.js';
import { DESKTOP_QUERY, useMediaQuery } from './lib/use-media-query.js';
import { startAccountFeed } from './lib/ws/account-feed.js';
import { startMarketFeed } from './lib/ws/market-feed.js';
import { useAccountStore } from './stores/account-store.js';
import { useChartStore } from './stores/chart-store.js';
import { useHistoryStore } from './stores/history-store.js';
import { useLeaderboardStore } from './stores/leaderboard-store.js';
import { useMarketStore } from './stores/market-store.js';
import { useSessionStore, type SessionStatus } from './stores/session-store.js';
import { useThemeStore } from './stores/theme-store.js';
import { useUiStore, type NavSection } from './stores/ui-store.js';

const NAV: readonly NavSection[] = ['terminal', 'markets', 'ranking', 'account'];

/** `id` de la sección de la gráfica: recibe el foco cuando se quita "Reintentar". */
const CHART_SECTION_ID = 'chart-section';

function TopBar({ isDesktop }: { isDesktop: boolean }) {
  const authenticated = useSessionStore((state) => state.status === 'authenticated');
  return (
    <header className="flex h-12 flex-none items-center gap-2 border-b border-line bg-surface px-3">
      <h1 className="font-extrabold tracking-wide">
        <span className="lg:hidden">{t('app.shortName')}</span>
        <span className="hidden lg:inline">{t('app.name')}</span>
      </h1>
      <ConnectionPill />
      <span className="flex-1" />
      {authenticated ? (
        // Con sesión, las cifras del servidor (P3). En celular solo cabe el patrimonio; el resto
        // está en la pestaña "Cuenta" (Gerente, 2026-12-06).
        <span className="flex gap-4 lg:gap-6">
          <AccountFigures layout="bar" figures={barFigures(isDesktop)} />
        </span>
      ) : (
        <span className="text-right leading-tight">
          <span className="block text-[11px] text-muted">{t('account.initialBalance')}</span>
          <span className="block text-sm font-bold tabular-nums">
            {formatMoney(INITIAL_BALANCE_USD)}
          </span>
        </span>
      )}
      {isDesktop && <ThemeToggle />}
      {authenticated && (
        <button
          type="button"
          data-testid="logout"
          onClick={() => void session.logout()}
          className="min-h-11 min-w-11 px-1 text-sm font-semibold underline underline-offset-4"
        >
          {t('session.logout')}
        </button>
      )}
    </header>
  );
}

/** Sin red o con el servidor caído no se sabe si hay sesión: se avisa y se reintenta solo. */
function SessionBanner() {
  const unknown = useSessionStore((state) => state.status === 'unknown');
  if (!unknown) return null;
  return (
    <p role="status" className="flex-none bg-warn-bg px-3 py-2 text-center text-sm text-warn-text">
      {t('session.unknown')}
    </p>
  );
}

/**
 * Símbolo activo y su precio. En celular, tocar el símbolo abre la lista de mercados; en escritorio
 * la lista ya está a la vista y el símbolo es solo texto. Se dibuja una sola de las dos formas.
 */
function SymbolHeader({ isDesktop }: { isDesktop: boolean }) {
  const symbol = useUiStore((state) => state.symbol);
  const setNav = useUiStore((state) => state.setNav);
  const last = useMarketStore((state) => state.ticks[symbol]?.last);
  const direction = useMarketStore((state) => state.directions[symbol] ?? 0);
  const stale = useMarketStore((state) => state.stale[symbol] === true);
  const instrument = getInstrument(symbol);

  return (
    <div className="flex min-h-12 flex-none items-center gap-2 border-b border-line px-3">
      {isDesktop ? (
        <span data-testid="header-symbol" className="text-base font-bold">
          {symbol}
        </span>
      ) : (
        <button
          type="button"
          data-testid="header-symbol"
          onClick={() => setNav('markets')}
          aria-label={`${t('symbols.change')}: ${symbol}`}
          className="flex min-h-11 items-center gap-1 text-base font-bold"
        >
          {symbol}
          <span aria-hidden="true">▾</span>
        </button>
      )}
      <span className="min-w-0 flex-1 truncate text-sm text-muted">{instrument.name}</span>
      {stale && (
        <span className="rounded-full border border-dashed border-muted px-2 py-0.5 text-xs text-muted">
          ⚠ {t('symbols.stale')}
        </span>
      )}
      <span
        data-testid="header-price"
        data-value={dataValue(last)}
        className="text-base font-bold tabular-nums"
      >
        {formatPrice(last, instrument.pricePrecision)}
      </span>
      <PriceMove direction={direction} className="text-sm" />
    </div>
  );
}

/**
 * Los controles y la gráfica, aislados del resto: si fallan, aquí sale un aviso y el ticket sigue. La
 * gráfica tiene su propio límite para que queden las temporalidades: con otra puede funcionar.
 * Cambiar de símbolo o tocar un control vuelve a intentar solo.
 *
 * La gráfica solo lee los colores de las velas al crearse. Mientras no se repinte sola, `key` la crea
 * de nuevo con cada tema: pierde el zoom y pide las velas otra vez. En celular el tema se cambia en
 * "Cuenta", con la gráfica oculta: se espera a que esté a la vista, porque creada sin tamaño pierde el
 * margen derecho.
 */
function ChartArea({ visible }: { visible: boolean }) {
  const symbol = useUiStore((state) => state.symbol);
  const controls = useChartStore();
  const theme = useThemeStore((state) => state.theme);
  const [chartTheme, setChartTheme] = useState(theme);
  if (visible && chartTheme !== theme) setChartTheme(theme);
  const boundary = {
    retryOn: [symbol, controls],
    fallback: (retry: () => void) => (
      <RetryLine
        message={t('errors.chartFailed')}
        onRetry={() => {
          focusById(CHART_SECTION_ID);
          retry();
        }}
      />
    ),
  };
  return (
    <ErrorBoundary {...boundary}>
      <ChartToolbar />
      <div className="min-h-0 flex-1">
        <ErrorBoundary {...boundary}>
          <PriceChart key={chartTheme} />
        </ErrorBoundary>
      </div>
    </ErrorBoundary>
  );
}

function BottomNav() {
  const nav = useUiStore((state) => state.nav);
  const setNav = useUiStore((state) => state.setNav);
  return (
    <nav
      aria-label={t('nav.label')}
      className="flex h-14 flex-none border-t border-line bg-surface lg:hidden"
    >
      {NAV.map((section) => (
        <button
          key={section}
          type="button"
          data-testid={`nav-${section}`}
          aria-current={section === nav ? 'page' : undefined}
          onClick={() => setNav(section)}
          className={cx(
            'flex-1 text-xs',
            section === nav ? 'font-bold shadow-[inset_0_3px_0_var(--text)]' : 'text-muted',
          )}
        >
          {t(`nav.${section}`)}
        </button>
      ))}
    </nav>
  );
}

/**
 * Pestaña "Cuenta" de celular. El tema se cambia haya sesión o no. Solo se pide ingresar si el
 * servidor dijo que no hay sesión; si no se pudo comprobar, avisa `SessionBanner`.
 */
export function AccountTab({ status }: { status: SessionStatus }) {
  return (
    <section className="flex-1 overflow-y-auto bg-surface px-4 py-3">
      {status === 'authenticated' && (
        <>
          <h2 className="mb-1 text-base font-bold">{t('account.title')}</h2>
          <AccountFigures layout="list" figures={ACCOUNT_TAB_FIGURES} />
        </>
      )}
      {status === 'anonymous' && (
        <p className="py-3 text-sm text-muted">{t('account.noSession')}</p>
      )}
      <ThemeToggle className="-ml-1" />
    </section>
  );
}

/**
 * La terminal, sin efectos. `isDesktop` decide las piezas que cambian de forma con el ancho, para
 * que cada una exista una sola vez en la página. Los tests la dibujan en los dos anchos.
 */
export function AppView({ isDesktop }: { isDesktop: boolean }) {
  const nav = useUiStore((state) => state.nav);
  const mobileTab = useUiStore((state) => state.mobileTab);
  const sessionStatus = useSessionStore((state) => state.status);
  const onTerminal = nav === 'terminal';
  const trading = mobileTab === 'trade';

  return (
    <div className="flex h-dvh flex-col bg-bg text-text">
      {isDesktop && <SkipLink />}
      <TopBar isDesktop={isDesktop} />
      <ConnectionBanner />
      <SessionBanner />
      <main className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[260px_minmax(0,1fr)_300px] lg:grid-rows-[minmax(0,1fr)_200px]">
        <aside
          className={cx(
            nav === 'markets' ? 'flex' : 'hidden',
            'min-h-0 flex-1 flex-col border-line lg:flex lg:border-r',
          )}
        >
          <h2 className="sr-only">{t('nav.markets')}</h2>
          <SymbolList />
        </aside>

        <section
          id={CHART_SECTION_ID}
          tabIndex={-1}
          className={cx(
            onTerminal ? 'flex' : 'hidden',
            trading ? 'h-[44dvh]' : 'h-[28dvh]',
            'min-h-0 flex-none flex-col bg-surface lg:flex lg:h-auto',
          )}
        >
          <h2 className="sr-only">{t('chart.title')}</h2>
          <SymbolHeader isDesktop={isDesktop} />
          <ChartArea visible={isDesktop || onTerminal} />
        </section>

        {!isDesktop && <PanelTabs isDesktop={false} visible={onTerminal} />}

        <section
          id={TICKET_SECTION_ID}
          tabIndex={-1}
          className={cx(
            onTerminal && trading ? 'block' : 'hidden',
            'min-h-0 flex-1 overflow-y-auto border-line bg-surface lg:block lg:border-l',
          )}
        >
          <h2 className="sr-only">{t('ticket.title')}</h2>
          <OrderTicket isDesktop={isDesktop} />
        </section>

        <section
          className={cx(
            onTerminal && !trading ? 'flex' : 'hidden',
            'min-h-0 flex-1 flex-col border-line lg:col-span-3 lg:flex lg:border-t',
          )}
        >
          <PositionsPanel isDesktop={isDesktop} />
        </section>

        {!isDesktop && (
          // Ranking de celular (P8). En escritorio va en una pestaña del panel inferior (D-29).
          <section
            className={cx(
              nav === 'ranking' ? 'flex' : 'hidden',
              'min-h-0 flex-1 flex-col bg-surface',
            )}
          >
            <RankingControls isDesktop={false} />
            <RankingView isDesktop={false} visible={nav === 'ranking'} />
          </section>
        )}

        {!isDesktop && nav === 'account' && <AccountTab status={sessionStatus} />}
      </main>
      <BottomNav />
    </div>
  );
}

/**
 * La pantalla de cada ruta, sin efectos. Este límite sigue en pie cuando la terminal se quita: así, si
 * la gráfica falla al cerrarse ("Salir"), el ingreso se ve igual. React no entrega ese error a los
 * límites que se van con la terminal.
 */
export function RouteView({ route, isDesktop }: { route: Route; isDesktop: boolean }) {
  const onLogin = route === 'login';
  return (
    <>
      <ErrorBoundary
        retryOn={[route]}
        fallback={(retry) =>
          !onLogin && <RetryLine message={t('errors.unknown')} onRetry={retry} />
        }
      >
        {!onLogin && <AppView isDesktop={isDesktop} />}
      </ErrorBoundary>
      {onLogin && <LoginScreen isDesktop={isDesktop} />}
    </>
  );
}

/**
 * WS de cuenta solo con sesión: abre al quedar `authenticated` y cierra con Salir o al vencer la
 * sesión (4401). Sin sesión, el store de cuenta queda vacío.
 */
function useAccountFeed() {
  const authenticated = useSessionStore((state) => state.status === 'authenticated');
  useEffect(() => {
    if (!authenticated) {
      useAccountStore.getState().reset();
      useHistoryStore.getState().reset();
      useLeaderboardStore.getState().reset();
      return;
    }
    return startAccountFeed();
  }, [authenticated]);
}

/** Lleva a cada quien a su pantalla según `redirectFor` (`features/auth/session-redirect.ts`). */
function useSessionRedirect(route: Route) {
  const status = useSessionStore((state) => state.status);
  const guest = useSessionStore((state) => state.guest);
  useEffect(() => {
    const target = redirectFor(status, guest, route);
    if (target) navigate(target, { replace: true });
  }, [status, guest, route]);
}

export function App() {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const route = useRoute();

  useEffect(() => startMarketFeed(), []);
  useEffect(() => session.start(), []);
  useAccountFeed();
  useSessionRedirect(route);

  return <RouteView route={route} isDesktop={isDesktop} />;
}
