import {
  LEADERBOARD_CUTOFFS,
  LEADERBOARD_TOP_N,
  type LeaderboardCutoff,
  type LeaderboardResponse,
  type LeaderboardRow,
} from '@coin/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { RetryLine } from '../../components/retry-line.js';
import { Button } from '../../components/ui/button.js';
import { Notice } from '../../components/ui/notice.js';
import { Panel } from '../../components/ui/panel.js';
import { Tab, Tabs } from '../../components/ui/tabs.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { focusById } from '../../lib/focus.js';
import { formatMoney } from '../../lib/format.js';
import { LOGIN_ROUTE, navigate } from '../../lib/router.js';
import { usePageVisible } from '../../lib/use-page-visible.js';
import { useLeaderboardStore } from '../../stores/leaderboard-store.js';
import { useSessionStore } from '../../stores/session-store.js';
import { rankingDisplay, rankingStamp, type RankingDisplay } from './ranking-display.js';
import { formatReturn, meDecimals, returnDecimals, type ReturnDecimals } from './return-format.js';
import { fetchLeaderboard, useRankingRefresh } from './use-ranking-refresh.js';

/** `id` de la pestaña de un corte: recibe el foco al pulsar "Ver en vivo" o "Reintentar", que se quitan. */
function cutoffTabId(cutoff: LeaderboardCutoff): string {
  return `ranking-cutoff-tab-${cutoff}`;
}

/** Puesto, nombre y retorno; debajo del nombre, el patrimonio. La propia lleva la línea naranja. */
function Rank({
  rank,
  name,
  row,
  decimals,
  mine,
}: {
  rank: string;
  name: ReactNode;
  row: Pick<LeaderboardRow, 'returnPct' | 'equity'>;
  decimals: ReturnDecimals | undefined;
  mine: boolean;
}) {
  const { arrow, value, tone } = formatReturn(row.returnPct, decimals);
  return (
    <div
      className={cx(
        'grid min-h-12 grid-cols-[minmax(1.75rem,auto)_minmax(0,1fr)_auto] items-center gap-x-2 py-1 pr-3 text-sm tabular-nums lg:min-h-11 lg:text-13',
        mine ? 'border-l-3 border-brand bg-raised pl-2.25' : 'pl-3',
      )}
    >
      <span className={cx('row-span-2', !mine && 'text-muted')}>{rank}</span>
      <span className="flex min-w-0 items-baseline gap-1.5 self-end font-semibold">{name}</span>
      <span className={cx('row-span-2 font-semibold whitespace-nowrap', tone)}>
        {arrow && <span aria-hidden="true">{arrow} </span>}
        {value}
      </span>
      <span className="self-start text-xs text-muted">{formatMoney(row.equity)}</span>
    </div>
  );
}

function BoardRows({ rows }: Pick<LeaderboardResponse, 'rows'>) {
  const decimals = returnDecimals(rows);
  return (
    <>
      <ol>
        {rows.map((row, index) => (
          <li
            key={row.rank}
            data-testid={`ranking-row-${row.rank}`}
            data-me={row.isMe ? 'true' : undefined}
          >
            <Rank
              rank={String(row.rank)}
              name={
                <>
                  <span className="truncate">{row.displayName}</span>
                  {row.isMe && <span className="text-xs font-normal">{t('ranking.you')}</span>}
                </>
              }
              row={row}
              decimals={decimals[index]}
              mine={row.isMe}
            />
          </li>
        ))}
      </ol>
      {rows.length === LEADERBOARD_TOP_N && (
        <p className="py-3 text-center text-xs text-muted">
          {t('ranking.topOnly', { n: LEADERBOARD_TOP_N })}
        </p>
      )}
    </>
  );
}

/** "Tu puesto": siempre a la vista mientras haya lista. Sin puesto en el corte, `no-rank`. */
function MyLine({ board: { me, rows } }: { board: LeaderboardResponse }) {
  if (!me) {
    return (
      <p
        data-testid="ranking-me"
        data-state="no-rank"
        className="px-3 py-3 text-sm text-muted lg:text-13"
      >
        {t('ranking.noRank')}
      </p>
    );
  }
  return (
    <div data-testid="ranking-me">
      <Rank
        rank={`#${me.rank}`}
        name={t('ranking.me')}
        row={me}
        decimals={meDecimals(rows, returnDecimals(rows), me.rank)}
        mine
      />
    </div>
  );
}

type RankingViewProps = {
  cutoff: LeaderboardCutoff;
  display: RankingDisplay;
  /** De cuándo es la lista; `updating` mientras llega la siguiente. */
  stamp: { time: string | null; updating: boolean };
  /**
   * Se pulsó "Reintentar" y aún no hay respuesta. Con los pedidos automáticos no va: el botón está dentro
   * del aviso, y cada cambio suyo hace que el lector de pantalla lo lea otra vez.
   */
  retrying: boolean;
  onSelect: (cutoff: LeaderboardCutoff) => void;
  onRetry: () => void;
  onLogin: () => void;
};

/** El ranking según `display`. Sin efectos: los tests lo dibujan en cada estado. */
export function RankingView(props: RankingViewProps) {
  const { cutoff, display, stamp, retrying, onSelect, onRetry, onLogin } = props;

  function content(): ReactNode {
    switch (display.kind) {
      case 'guest':
        return (
          <Notice variant="empty" action={<Button onClick={onLogin}>{t('ranking.login')}</Button>}>
            {t('ranking.guest')}
          </Notice>
        );
      case 'loading':
        return <Notice variant="loading">{t('ranking.loading')}</Notice>;
      case 'not-taken':
        if (cutoff === 'live') {
          return (
            <Notice variant="empty" data-testid="ranking-empty" data-state="not-taken">
              {t('ranking.empty')}
            </Notice>
          );
        }
        return (
          <Notice
            variant="empty"
            data-testid="ranking-empty"
            data-state="not-taken"
            action={
              <Button
                onClick={() => {
                  focusById(cutoffTabId('live'));
                  onSelect('live');
                }}
              >
                {t('ranking.showLive')}
              </Button>
            }
          >
            <p className="font-semibold text-text">{t(`ranking.notTaken.${cutoff}`)}</p>
            <p>{t(`ranking.notTakenHint.${cutoff}`)}</p>
          </Notice>
        );
      case 'error':
        return (
          <div data-testid="ranking-empty" data-state="error">
            <RetryLine message={display.message} onRetry={onRetry} retrying={retrying} />
          </div>
        );
      case 'board':
        return (
          <>
            {display.failureMessage && (
              <RetryLine message={display.failureMessage} onRetry={onRetry} retrying={retrying} />
            )}
            {display.board.rows.length === 0 ? (
              <Notice variant="empty" data-testid="ranking-empty" data-state="empty">
                {t('ranking.empty')}
              </Notice>
            ) : (
              <BoardRows rows={display.board.rows} />
            )}
          </>
        );
    }
  }

  return (
    <Panel
      title={t('ranking.title')}
      screen
      focusable={display.kind === 'board'}
      className="flex-1"
      actions={
        <p className="text-xs text-muted tabular-nums">
          {[stamp.time, stamp.updating && t('ranking.updating')].filter(Boolean).join(' · ')}
        </p>
      }
      tabs={
        <Tabs label={t('ranking.cutoffs')}>
          {LEADERBOARD_CUTOFFS.map((option) => (
            <Tab
              key={option}
              id={cutoffTabId(option)}
              data-testid={`ranking-cutoff-${option}`}
              aria-pressed={option === cutoff}
              onClick={() => onSelect(option)}
            >
              {t(`ranking.cutoff.${option}`)}
            </Tab>
          ))}
        </Tabs>
      }
      footer={display.kind === 'board' && <MyLine board={display.board} />}
    >
      {content()}
    </Panel>
  );
}

/**
 * Ranking (P8, D-25, D-41): en escritorio, una pestaña de la columna derecha; en celular, su propia
 * sección. Todo sale de `GET /api/leaderboard` tal cual. Pide solo con la vista abierta (`visible`),
 * con sesión y con la pestaña del navegador a la vista.
 */
export function Ranking({ visible }: { visible: boolean }) {
  const status = useSessionStore((state) => state.status);
  const selected = useLeaderboardStore((state) => state.selected);
  const entry = useLeaderboardStore((state) => state.entries[state.selected]);
  const select = useLeaderboardStore((state) => state.select);
  const load = useLeaderboardStore((state) => state.load);
  const pageVisible = usePageVisible();
  const authenticated = status === 'authenticated';
  const [retried, setRetried] = useState(false);

  useEffect(() => {
    if (!entry.loading) setRetried(false);
  }, [entry.loading]);

  useRankingRefresh(visible && authenticated && pageVisible, selected);

  return (
    <RankingView
      cutoff={selected}
      display={rankingDisplay(status, entry)}
      stamp={authenticated ? rankingStamp(selected, entry) : { time: null, updating: false }}
      retrying={retried && entry.loading}
      onSelect={(cutoff) => {
        setRetried(false);
        select(cutoff);
      }}
      onRetry={() => {
        setRetried(true);
        focusById(cutoffTabId(selected));
        void load(selected, fetchLeaderboard);
      }}
      onLogin={() => navigate(LOGIN_ROUTE)}
    />
  );
}
