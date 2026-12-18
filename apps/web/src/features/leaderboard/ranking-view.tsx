import {
  LEADERBOARD_CUTOFFS,
  LEADERBOARD_TOP_N,
  type LeaderboardCutoff,
  type LeaderboardResponse,
} from '@coin/shared';
import { RetryLine } from '../../components/retry-line.js';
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

type Me = NonNullable<LeaderboardResponse['me']>;

function ReturnText({ value, decimals }: { value: number; decimals: ReturnDecimals }) {
  const { arrow, value: text, tone } = formatReturn(value, decimals);
  return (
    <span className={cx('font-semibold whitespace-nowrap tabular-nums', tone)}>
      {arrow && <span aria-hidden="true">{arrow} </span>}
      {text}
    </span>
  );
}

function YouBadge() {
  return (
    <span className="ml-1.5 rounded-full border border-text px-1.5 text-[11px] font-bold">
      {t('ranking.you')}
    </span>
  );
}

/** `id` del botón de un corte: recibe el foco cuando "Ver en vivo" o "Reintentar" se quitan. */
function cutoffButtonId(cutoff: LeaderboardCutoff): string {
  return `ranking-cutoff-button-${cutoff}`;
}

type ControlsViewProps = {
  isDesktop: boolean;
  selected: LeaderboardCutoff;
  stamp: { time: string | null; updating: boolean };
  onSelect: (cutoff: LeaderboardCutoff) => void;
};

/** Selector de corte y hora. En celular, con el título arriba; en escritorio, junto a las pestañas. */
export function RankingControlsView({ isDesktop, selected, stamp, onSelect }: ControlsViewProps) {
  const selector = (
    <div
      role="group"
      aria-label={t('ranking.cutoffs')}
      className={cx(
        'flex overflow-hidden rounded-md border border-control',
        isDesktop ? 'w-72' : 'mt-2',
      )}
    >
      {LEADERBOARD_CUTOFFS.map((cutoff) => (
        <button
          key={cutoff}
          id={cutoffButtonId(cutoff)}
          type="button"
          data-testid={`ranking-cutoff-${cutoff}`}
          aria-pressed={cutoff === selected}
          onClick={() => onSelect(cutoff)}
          className={cx(
            'flex-1 border-r border-control px-2 text-sm last:border-r-0',
            isDesktop ? 'min-h-8' : 'min-h-11',
            cutoff === selected ? 'bg-raised font-bold' : 'text-muted',
          )}
        >
          {t(`ranking.cutoff.${cutoff}`)}
        </button>
      ))}
    </div>
  );
  const time = (
    <span className="text-xs whitespace-nowrap text-muted tabular-nums">
      {stamp.time}
      {stamp.updating && (
        <span>
          {stamp.time ? ' · ' : ''}
          {t('ranking.updating')}
        </span>
      )}
    </span>
  );

  if (isDesktop) {
    return (
      <div className="flex items-center gap-3">
        {selector}
        {time}
      </div>
    );
  }
  return (
    <div className="flex-none px-3 pt-3 pb-2">
      <div className="flex items-baseline gap-2">
        <h2 className="text-base font-bold">{t('ranking.title')}</h2>
        <span className="flex-1" />
        {time}
      </div>
      {selector}
    </div>
  );
}

export function RankingControls({ isDesktop }: { isDesktop: boolean }) {
  const selected = useLeaderboardStore((state) => state.selected);
  const entry = useLeaderboardStore((state) => state.entries[state.selected]);
  const select = useLeaderboardStore((state) => state.select);
  const authenticated = useSessionStore((state) => state.status === 'authenticated');
  const stamp = authenticated ? rankingStamp(selected, entry) : { time: null, updating: false };
  return (
    <RankingControlsView
      isDesktop={isDesktop}
      selected={selected}
      stamp={stamp}
      onSelect={select}
    />
  );
}

/** Caja de los estados sin lista: C, E, F sin datos y G. */
function EmptyBox({
  state,
  title,
  hint,
  action,
}: {
  state?: 'not-taken' | 'empty' | 'error';
  title: string;
  hint?: string;
  action?: { label: string; onClick: () => void; primary?: boolean };
}) {
  return (
    <div className="p-3">
      <div
        data-testid={state ? 'ranking-empty' : undefined}
        data-state={state}
        className="mx-auto max-w-md rounded-lg border border-dashed border-line p-4 text-center"
      >
        <p className={cx('font-semibold', state === 'error' && 'text-down')}>{title}</p>
        {hint && <p className="mt-1.5 text-xs text-muted">{hint}</p>}
        {action && (
          <button
            type="button"
            onClick={action.onClick}
            className={cx(
              'mt-3 min-h-11 rounded-md border px-4 text-sm font-semibold lg:min-h-8',
              action.primary ? 'border-text bg-raised' : 'border-control',
            )}
          >
            {action.label}
          </button>
        )}
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div aria-busy="true" className="space-y-2 p-3">
      <p className="sr-only">{t('ranking.loading')}</p>
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} className="h-9 rounded-md bg-raised" />
      ))}
    </div>
  );
}

/** "Tu puesto": siempre a la vista mientras haya lista. Sin puesto en el corte, `no-rank`. */
function MeLine({
  me,
  decimals,
  isDesktop,
}: {
  me: Me | null;
  decimals: ReturnDecimals;
  isDesktop: boolean;
}) {
  return (
    <div
      data-testid="ranking-me"
      data-state={me ? undefined : 'no-rank'}
      className={cx(
        'flex flex-none items-center gap-3 border-t-2 border-text bg-surface px-3 text-sm',
        isDesktop ? 'py-1.5' : 'py-2.5',
      )}
    >
      <span className="text-xs text-muted">{t('ranking.me')}</span>
      <span className="flex-1" />
      {me ? (
        <>
          <span className="font-bold tabular-nums">#{me.rank}</span>
          <ReturnText value={me.returnPct} decimals={decimals} />
          {isDesktop && (
            <span className="w-36 text-right tabular-nums">{formatMoney(me.equity)}</span>
          )}
        </>
      ) : (
        <span>{t('ranking.noRank')}</span>
      )}
    </div>
  );
}

function BoardRows({ board, isDesktop }: { board: LeaderboardResponse; isDesktop: boolean }) {
  const decimals = returnDecimals(board.rows);
  const mine = board.me ? meDecimals(board.rows, decimals, board.me.rank) : 2;
  const topOnly = board.rows.length === LEADERBOARD_TOP_N && (
    <p className="py-3 text-center text-xs text-muted">
      {t('ranking.topOnly', { n: LEADERBOARD_TOP_N })}
    </p>
  );

  if (board.rows.length === 0) {
    return (
      <>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <EmptyBox state="empty" title={t('ranking.empty')} />
        </div>
        <MeLine me={board.me} decimals={mine} isDesktop={isDesktop} />
      </>
    );
  }

  if (isDesktop) {
    return (
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-surface text-xs text-muted">
          <tr className="border-b border-line">
            <th className="w-20 px-3 py-1.5 text-right font-normal">{t('ranking.colRank')}</th>
            <th className="px-3 py-1.5 text-left font-normal">{t('ranking.colName')}</th>
            <th className="px-3 py-1.5 text-right font-normal">{t('ranking.colReturn')}</th>
            <th className="w-40 px-3 py-1.5 text-right font-normal">{t('ranking.colEquity')}</th>
          </tr>
        </thead>
        <tbody>
          {board.rows.map((row, index) => (
            <tr
              key={row.rank}
              data-testid={`ranking-row-${row.rank}`}
              data-me={row.isMe ? 'true' : undefined}
              className={cx('border-b border-line', row.isMe && 'bg-raised')}
            >
              <td className="px-3 py-1.5 text-right font-bold tabular-nums">{row.rank}</td>
              <td className={cx('px-3 py-1.5', row.isMe && 'font-semibold')}>
                {row.displayName}
                {row.isMe && <YouBadge />}
              </td>
              <td className="px-3 py-1.5 text-right">
                <ReturnText value={row.returnPct} decimals={decimals[index] ?? 2} />
              </td>
              <td className="px-3 py-1.5 text-right tabular-nums">{formatMoney(row.equity)}</td>
            </tr>
          ))}
          {topOnly && (
            <tr>
              <td colSpan={4}>{topOnly}</td>
            </tr>
          )}
        </tbody>
        <tfoot className="sticky bottom-0">
          <tr>
            <td colSpan={4} className="p-0">
              <MeLine me={board.me} decimals={mine} isDesktop />
            </td>
          </tr>
        </tfoot>
      </table>
    );
  }

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-3">
        <ol>
          {board.rows.map((row, index) => (
            <li
              key={row.rank}
              data-testid={`ranking-row-${row.rank}`}
              data-me={row.isMe ? 'true' : undefined}
              className={cx(
                'grid min-h-12 grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-2 border-b border-line px-2 py-1.5 text-sm',
                row.isMe && 'rounded-md border border-text bg-raised',
              )}
            >
              <span className="font-bold tabular-nums">{row.rank}</span>
              <span className="min-w-0">
                <span className={cx('flex items-center', row.isMe && 'font-semibold')}>
                  <span className="truncate">{row.displayName}</span>
                  {row.isMe && <YouBadge />}
                </span>
                <span className="block text-xs text-muted tabular-nums">
                  {formatMoney(row.equity)}
                </span>
              </span>
              <ReturnText value={row.returnPct} decimals={decimals[index] ?? 2} />
            </li>
          ))}
        </ol>
        {topOnly}
      </div>
      <MeLine me={board.me} decimals={mine} isDesktop={false} />
    </>
  );
}

type ContentViewProps = {
  isDesktop: boolean;
  cutoff: LeaderboardCutoff;
  display: RankingDisplay;
  onRetry: () => void;
  onShowLive: () => void;
  onLogin: () => void;
};

/** Contenido del ranking según `display`. Sin efectos: los tests lo dibujan en cada estado. */
export function RankingContentView({
  isDesktop,
  cutoff,
  display,
  onRetry,
  onShowLive,
  onLogin,
}: ContentViewProps) {
  switch (display.kind) {
    case 'guest':
      return (
        <EmptyBox
          title={t('ranking.guest')}
          action={{ label: t('ranking.login'), onClick: onLogin, primary: true }}
        />
      );
    case 'loading':
      return <Loading />;
    case 'not-taken':
      return cutoff === 'live' ? (
        <EmptyBox state="not-taken" title={t('ranking.empty')} />
      ) : (
        <EmptyBox
          state="not-taken"
          title={t(`ranking.notTaken.${cutoff}`)}
          hint={t(`ranking.notTakenHint.${cutoff}`)}
          action={{ label: t('ranking.showLive'), onClick: onShowLive }}
        />
      );
    case 'error':
      return (
        <EmptyBox
          state="error"
          title={display.message}
          action={{ label: t('ticket.retry'), onClick: onRetry }}
        />
      );
    case 'board':
      return (
        <>
          {display.failureMessage && (
            <RetryLine message={display.failureMessage} onRetry={onRetry} />
          )}
          <BoardRows board={display.board} isDesktop={isDesktop} />
        </>
      );
  }
}

/**
 * Ranking (P8, boceto `ranking-v1`, D-25, D-29, G1). Todo sale de `GET /api/leaderboard` tal cual.
 * Pide solo con la vista abierta (`visible`), con sesión y con la pestaña del navegador a la vista.
 */
export function RankingView({ isDesktop, visible }: { isDesktop: boolean; visible: boolean }) {
  const status = useSessionStore((state) => state.status);
  const selected = useLeaderboardStore((state) => state.selected);
  const entry = useLeaderboardStore((state) => state.entries[state.selected]);
  const select = useLeaderboardStore((state) => state.select);
  const load = useLeaderboardStore((state) => state.load);
  const pageVisible = usePageVisible();

  useRankingRefresh(visible && status === 'authenticated' && pageVisible, selected);

  return (
    <RankingContentView
      isDesktop={isDesktop}
      cutoff={selected}
      display={rankingDisplay(status, entry)}
      onRetry={() => {
        focusById(cutoffButtonId(selected));
        void load(selected, fetchLeaderboard);
      }}
      onShowLive={() => {
        focusById(cutoffButtonId('live'));
        select('live');
      }}
      onLogin={() => navigate(LOGIN_ROUTE)}
    />
  );
}
