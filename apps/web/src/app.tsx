import { useEffect, type ReactNode } from 'react';
import { ConnectionBanner } from './components/connection-status.js';
import { ErrorBoundary } from './components/error-boundary.js';
import { PageNotices } from './components/page-notices.js';
import { PanelTabs } from './components/panel-tabs.js';
import { RetryLine } from './components/retry-line.js';
import { SkipLink, TICKET_SECTION_ID } from './components/skip-link.js';
import { TopBar } from './components/top-bar.js';
import { WarningStrip } from './components/warning-strip.js';
import { AccountTab } from './features/account/account-tab.js';
import { LoginScreen } from './features/auth/login-screen.js';
import { redirectFor } from './features/auth/session-redirect.js';
import { session } from './features/auth/session.js';
import { ChartToolbar } from './features/chart/chart-toolbar.js';
import { PriceChart } from './features/chart/price-chart.js';
import { OrderTicket } from './features/order-ticket/order-ticket.js';
import { RankingControls, RankingView } from './features/leaderboard/ranking-view.js';
import { PositionsPanel } from './features/positions/positions-panel.js';
import { SymbolHeader } from './features/symbols/symbol-header.js';
import { SymbolList } from './features/symbols/symbol-list.js';
import { useMarketSummary } from './features/symbols/use-market-summary.js';
import { t, type MessageKey } from './i18n/index.js';
import { cx } from './lib/cx.js';
import { focusById } from './lib/focus.js';
import { navigate, useRoute, type Route } from './lib/router.js';
import { DESKTOP_QUERY, useMediaQuery } from './lib/use-media-query.js';
import { startAccountFeed } from './lib/ws/account-feed.js';
import { startMarketFeed } from './lib/ws/market-feed.js';
import { useAccountStore } from './stores/account-store.js';
import { useChartStore } from './stores/chart-store.js';
import { useHistoryStore } from './stores/history-store.js';
import { useLeaderboardStore } from './stores/leaderboard-store.js';
import { useSessionStore } from './stores/session-store.js';
import { useUiStore, type NavSection } from './stores/ui-store.js';

const NAV: readonly NavSection[] = ['terminal', 'markets', 'ranking', 'account'];

/** `id` de la sección de la gráfica: recibe el foco cuando se quita "Reintentar". */
const CHART_SECTION_ID = 'chart-section';

/** Sin red o con el servidor caído no se sabe si hay sesión: se avisa y se reintenta solo. */
function SessionBanner() {
  const unknown = useSessionStore((state) => state.status === 'unknown');
  if (!unknown) return null;
  return <WarningStrip role="status">{t('session.unknown')}</WarningStrip>;
}

/**
 * Aísla una parte de la gráfica del resto: si falla, en su lugar sale un aviso y la terminal sigue.
 * Cambiar de símbolo o tocar un control vuelve a intentar solo.
 */
function ChartBoundary({ message, children }: { message: MessageKey; children: ReactNode }) {
  const symbol = useUiStore((state) => state.symbol);
  const controls = useChartStore();
  return (
    <ErrorBoundary
      retryOn={[symbol, controls]}
      fallback={(retry) => (
        <RetryLine
          message={t(message)}
          onRetry={() => {
            focusById(CHART_SECTION_ID);
            retry();
          }}
        />
      )}
    >
      {children}
    </ErrorBoundary>
  );
}

/**
 * El símbolo y los controles de la gráfica: en escritorio, en una sola fila si caben; en celular, uno
 * debajo del otro. El ancho base del símbolo es fijo para que la fila no se parta y se vuelva a unir
 * con cada precio.
 */
function ChartHeader({ isDesktop }: { isDesktop: boolean }) {
  return (
    <div className="flex-none lg:flex lg:flex-wrap">
      <SymbolHeader isDesktop={isDesktop} className="lg:grow-[999] lg:basis-80" />
      <div className="lg:grid lg:grow">
        <ChartBoundary message="errors.chartControlsFailed">
          <ChartToolbar />
        </ChartBoundary>
      </div>
    </div>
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
      <main className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[260px_minmax(0,1fr)_20rem] lg:grid-rows-[minmax(0,1fr)_200px]">
        <aside
          className={cx(
            nav === 'markets' ? 'flex' : 'hidden',
            'min-h-0 flex-1 flex-col border-line lg:flex lg:border-r',
          )}
        >
          <h2 className="sr-only">{t('nav.markets')}</h2>
          <SymbolList />
        </aside>

        {/* En celular, la terminal llena la pantalla y los avisos quedan al bajar. */}
        <div
          className={cx(
            onTerminal ? 'flex' : 'hidden',
            'min-h-0 flex-1 flex-col overflow-y-auto lg:contents',
          )}
        >
          {/* Operando, crece si el ticket no cabe. En las otras pestañas, la lista se desplaza sola. */}
          <div
            className={cx(
              trading ? 'min-h-full' : 'h-full min-h-112',
              'flex flex-none flex-col lg:contents',
            )}
          >
            <section
              id={CHART_SECTION_ID}
              tabIndex={-1}
              className={cx(
                // `basis-0`: con la base automática, la gráfica no se achicaría cuando el ticket crece.
                trading ? 'min-h-60 grow basis-0' : 'h-[28dvh] flex-none',
                'flex flex-col bg-surface lg:h-auto lg:min-h-0',
              )}
            >
              <h2 className="sr-only">{t('chart.title')}</h2>
              <ChartHeader isDesktop={isDesktop} />
              <div className="min-h-0 flex-1">
                <ChartBoundary message="errors.chartFailed">
                  <PriceChart />
                </ChartBoundary>
              </div>
            </section>

            {!isDesktop && <PanelTabs isDesktop={false} />}

            <section
              id={TICKET_SECTION_ID}
              tabIndex={-1}
              className={cx(
                trading ? 'block' : 'hidden',
                'flex-none border-line bg-surface lg:flex lg:min-h-0 lg:flex-col lg:overflow-y-auto lg:border-l',
              )}
            >
              <h2 className="sr-only">{t('ticket.title')}</h2>
              {/* Abajo de la columna: así Comprar no se mueve cuando sale un resultado encima. */}
              <div className="mt-auto border-line lg:border-t">
                <OrderTicket isDesktop={isDesktop} />
              </div>
            </section>

            <section
              className={cx(
                trading ? 'hidden' : 'flex',
                'min-h-0 flex-1 flex-col border-line lg:col-span-3 lg:flex lg:border-t',
              )}
            >
              <PositionsPanel isDesktop={isDesktop} />
            </section>
          </div>
          {!isDesktop && <PageNotices />}
        </div>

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
      {isDesktop && <PageNotices />}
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
 * sesión (4401). Sin sesión, los datos de la cuenta quedan vacíos y la sección vuelve a ser la
 * terminal: en celular se sale desde "Cuenta", y quien entre después tiene que ver el ticket.
 */
export function useAccountFeed(): void {
  const authenticated = useSessionStore((state) => state.status === 'authenticated');
  useEffect(() => {
    if (!authenticated) {
      useAccountStore.getState().reset();
      useHistoryStore.getState().reset();
      useLeaderboardStore.getState().reset();
      useUiStore.getState().setNav('terminal');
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
  useMarketSummary();
  useEffect(() => session.start(), []);
  useAccountFeed();
  useSessionRedirect(route);

  return <RouteView route={route} isDesktop={isDesktop} />;
}
