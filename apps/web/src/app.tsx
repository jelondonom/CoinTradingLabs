import { useEffect, type ReactNode } from 'react';
import type { IconName } from './assets/icons.js';
import { BottomNav } from './components/bottom-nav.js';
import { ConnectionBanner } from './components/connection-status.js';
import { ErrorBoundary } from './components/error-boundary.js';
import { ExpandChartButton } from './components/expand-chart.js';
import { OpenTicketButton, SkipLink, TICKET_SECTION_ID } from './components/go-to-ticket.js';
import { PageNotices } from './components/page-notices.js';
import { PanelTabs } from './components/panel-tabs.js';
import { RetryLine } from './components/retry-line.js';
import { SideRail } from './components/side-rail.js';
import { TopBar } from './components/top-bar.js';
import { WarningStrip } from './components/warning-strip.js';
import { AccountTab } from './features/account/account-tab.js';
import { LoginScreen } from './features/auth/login-screen.js';
import { redirectFor } from './features/auth/session-redirect.js';
import { session } from './features/auth/session.js';
import { ChartToolbar } from './features/chart/chart-toolbar.js';
import { ObjectsPanel } from './features/chart/objects-tree.js';
import { PriceChart } from './features/chart/price-chart.js';
import { Ranking } from './features/leaderboard/ranking-view.js';
import { OrderTicket } from './features/order-ticket/order-ticket.js';
import { PositionsPanel } from './features/positions/positions-panel.js';
import { SymbolHeader } from './features/symbols/symbol-header.js';
import { SymbolList } from './features/symbols/symbol-list.js';
import { useMarketSummary } from './features/symbols/use-market-summary.js';
import { t, type MessageKey } from './i18n/index.js';
import { cx } from './lib/cx.js';
import { focusById } from './lib/focus.js';
import { navigate, useRoute, type Route } from './lib/router.js';
import { useBackToTerminal } from './lib/use-back-to-terminal.js';
import { DESKTOP_QUERY, useMediaQuery } from './lib/use-media-query.js';
import { startAccountFeed } from './lib/ws/account-feed.js';
import { startMarketFeed } from './lib/ws/market-feed.js';
import { useAccountStore } from './stores/account-store.js';
import { useChartStore } from './stores/chart-store.js';
import { useHistoryStore } from './stores/history-store.js';
import { useLeaderboardStore } from './stores/leaderboard-store.js';
import { useSessionStore } from './stores/session-store.js';
import { useUiStore, type NavSection, type SideTab } from './stores/ui-store.js';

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
function ChartHeader({ isDesktop, ticketAway }: { isDesktop: boolean; ticketAway: boolean }) {
  const openTicket = ticketAway && <OpenTicketButton />;
  return (
    <div className="flex-none lg:flex lg:flex-wrap">
      <SymbolHeader isDesktop={isDesktop} className="lg:grow-[999] lg:basis-80">
        {!isDesktop && openTicket}
      </SymbolHeader>
      <div className="flex lg:grow">
        {/* `grid-cols-1`: con la letra grande, las temporalidades se deslizan en vez de empujar al botón. */}
        <div className="grid min-w-0 flex-1 grid-cols-1">
          <ChartBoundary message="errors.chartControlsFailed">
            <ChartToolbar />
          </ChartBoundary>
        </div>
        {/* `-ml-1`: con el margen de la barra completo, en 360 px las temporalidades medirían menos de 44. */}
        <div className="-ml-1 flex flex-none items-center gap-2 border-b border-line pr-1 lg:pr-2">
          <ExpandChartButton />
          {isDesktop && openTicket}
        </div>
      </div>
    </div>
  );
}

type SidePanel = {
  tab: SideTab;
  icon: IconName;
  title: MessageKey;
  /** La sección de celular que muestra lo mismo. */
  nav?: NavSection;
  content: (visible: boolean) => ReactNode;
};

/**
 * Lo que va encima del ticket en escritorio (R7, D-41), en el orden de sus íconos. Gráficas suma aquí
 * Objetos, con una línea.
 */
const SIDE_PANELS: readonly SidePanel[] = [
  {
    tab: 'watchlist',
    icon: 'watchlist',
    title: 'nav.markets',
    nav: 'markets',
    content: () => <SymbolList />,
  },
  { tab: 'objects', icon: 'objects', title: 'objects.title', content: () => <ObjectsPanel /> },
  {
    tab: 'ranking',
    icon: 'ranking',
    title: 'ranking.title',
    nav: 'ranking',
    content: (visible) => <Ranking visible={visible} />,
  },
];

/**
 * La terminal, sin efectos. `isDesktop` decide las piezas que cambian de forma con el ancho, para
 * que cada una exista una sola vez en la página. Los tests la dibujan en los dos anchos.
 *
 * Todas las secciones están siempre en la página, en el mismo orden, y la que no se ve queda oculta: al
 * cambiar de sección o girar una tableta no se pierden la gráfica ni una orden en camino.
 */
export function AppView({ isDesktop }: { isDesktop: boolean }) {
  const nav = useUiStore((state) => state.nav);
  const mobileTab = useUiStore((state) => state.mobileTab);
  const sideTab = useUiStore((state) => state.sideTab);
  const sideOpen = useUiStore((state) => state.sideOpen);
  const panelOpen = useUiStore((state) => state.panelOpen);
  const chartExpanded = useUiStore((state) => state.chartExpanded);
  const sessionStatus = useSessionStore((state) => state.status);
  const onTerminal = isDesktop || nav === 'terminal';
  /** Con la gráfica ampliada, la terminal queda solo con ella; en escritorio siguen la barra y los avisos. */
  const expanded = onTerminal && chartExpanded;
  /** En celular, el ticket y las posiciones se turnan bajo la gráfica. */
  const trading = !isDesktop && onTerminal && !expanded && mobileTab === 'trade';
  const listing = onTerminal && !expanded && !trading;
  const sideVisible = isDesktop && sideOpen && !expanded;

  return (
    <div className="flex h-dvh flex-col bg-bg text-text">
      {isDesktop && <SkipLink />}
      <TopBar isDesktop={isDesktop} hidden={expanded && !isDesktop} />
      <ConnectionBanner />
      <SessionBanner />
      {/* `relative`: sin él, los textos `sr-only` (position: absolute) escapan del recorte y ensanchan la
          página. En celular, la confirmación toma ese ancho y se corta (DEF-012). */}
      <main className="relative min-h-0 flex-1 overflow-y-auto">
        <div
          className={
            isDesktop
              ? 'grid h-full grid-cols-[minmax(0,1fr)_auto_auto] grid-rows-[minmax(0,1fr)_minmax(0,auto)]'
              : cx(
                  'flex flex-col',
                  // La terminal llena la pantalla y los avisos quedan al bajar. Operando, crece si el
                  // ticket no cabe; en las otras pestañas, la lista se desplaza sola.
                  trading || expanded ? 'min-h-full' : 'h-full',
                  listing && 'min-h-112',
                )
          }
        >
          <div
            className={cx(
              onTerminal ? 'flex' : 'hidden',
              'min-h-0 flex-1 flex-col',
              isDesktop && 'row-span-2',
            )}
          >
            <section
              id={CHART_SECTION_ID}
              tabIndex={-1}
              className={cx(
                'flex flex-col bg-surface',
                isDesktop && 'min-h-0 flex-1',
                // Sin la base automática, la gráfica se achica cuando el ticket crece. Con una lista se
                // reparten el alto 11 a 14, como en el boceto, después de la cabecera (`basis-25`).
                !isDesktop && (listing ? 'grow-11 basis-25' : 'grow basis-0'),
              )}
            >
              <h2 className="sr-only">{t('chart.title')}</h2>
              <ChartHeader isDesktop={isDesktop} ticketAway={isDesktop ? !sideVisible : expanded} />
              {/* Con menos alto, en un celular bajo o acostado, el logo de TradingView saldría cortado. */}
              <div className="min-h-24 flex-1 lg:min-h-0">
                <ChartBoundary message="errors.chartFailed">
                  <PriceChart />
                </ChartBoundary>
              </div>
            </section>

            {!isDesktop && <PanelTabs isDesktop={false} hidden={expanded} />}

            <section
              className={cx(
                listing ? 'flex' : 'hidden',
                'min-h-0 flex-col',
                isDesktop ? 'flex-none border-t border-line' : 'grow-14 basis-0',
                isDesktop && panelOpen && 'h-[max(25.5dvh,10.875rem)]',
              )}
            >
              <PositionsPanel isDesktop={isDesktop} visible={listing} />
            </section>
          </div>

          {SIDE_PANELS.map((panel) => {
            const visible = isDesktop ? sideVisible && sideTab === panel.tab : nav === panel.nav;
            return (
              <div
                key={panel.tab}
                className={cx(
                  visible ? 'flex' : 'hidden',
                  'min-h-0 flex-1 flex-col',
                  isDesktop && 'col-start-2 row-start-1 w-80 border-l border-line',
                )}
              >
                {panel.content(visible)}
              </div>
            );
          })}

          {/* En escritorio va al pie de la columna: Comprar no se mueve cuando sale un resultado encima. */}
          <section
            id={TICKET_SECTION_ID}
            tabIndex={-1}
            className={cx(
              sideVisible || trading ? 'block' : 'hidden',
              'flex-none bg-surface',
              isDesktop &&
                'col-start-2 row-start-2 min-h-0 w-80 overflow-y-auto border-t border-l border-line',
            )}
          >
            <h2 className="sr-only">{t('ticket.title')}</h2>
            <OrderTicket isDesktop={isDesktop} />
          </section>

          {isDesktop && (
            <SideRail
              tabs={SIDE_PANELS}
              hidden={expanded}
              // `box-content`: los íconos miden los 52 px de la barra, y su línea va aparte.
              className="col-start-3 row-span-2 row-start-1 box-content border-l border-line"
            />
          )}

          {!isDesktop && nav === 'account' && <AccountTab status={sessionStatus} />}
        </div>
        {!isDesktop && onTerminal && !expanded && <PageNotices />}
      </main>
      {isDesktop && <PageNotices />}
      <BottomNav hidden={expanded} />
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
 * sesión (4401). Sin sesión, los datos de la cuenta quedan vacíos y la terminal vuelve a como se abre:
 * en celular se sale desde "Cuenta", y en escritorio la columna derecha pudo quedar oculta. Quien entre
 * después tiene que ver el ticket.
 */
export function useAccountFeed(): void {
  const authenticated = useSessionStore((state) => state.status === 'authenticated');
  useEffect(() => {
    if (!authenticated) {
      useAccountStore.getState().reset();
      useHistoryStore.getState().reset();
      useLeaderboardStore.getState().reset();
      useUiStore.getState().reset();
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
  useBackToTerminal(route === 'terminal' && !isDesktop);

  return <RouteView route={route} isDesktop={isDesktop} />;
}
