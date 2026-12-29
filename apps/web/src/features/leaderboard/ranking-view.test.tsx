import { LEADERBOARD_TOP_N, type LeaderboardCutoff } from '@coin/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.js';
import type { RankingDisplay } from './ranking-display.js';
import { RankingView } from './ranking-view.js';
import { aBoard, aRow } from './test-data.js';

const noop = () => undefined;

const STAMP: { time: string | null; updating: boolean } = {
  time: 'Actualizado 14:32',
  updating: false,
};

function render(
  display: RankingDisplay,
  cutoff: LeaderboardCutoff = 'live',
  stamp = STAMP,
  retrying = false,
) {
  return renderToStaticMarkup(
    <RankingView
      cutoff={cutoff}
      display={display}
      stamp={stamp}
      retrying={retrying}
      onSelect={noop}
      onRetry={noop}
      onLogin={noop}
    />,
  );
}

const board = (b: ReturnType<typeof aBoard>): RankingDisplay => ({
  kind: 'board',
  board: b,
  failureMessage: null,
});

/** La etiqueta de apertura del elemento con ese `data-testid`. */
function tag(html: string, testId: string): string {
  const found = new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`).exec(html)?.[0];
  if (!found) throw new Error(`No hay ningún elemento con data-testid="${testId}"`);
  return found;
}

/** Los `data-testid` de la vista, sin los tres cortes, que están siempre. */
const testIds = (html: string) =>
  [...html.matchAll(/data-testid="([^"]+)"/g)]
    .map((match) => match[1] ?? '')
    .filter((testId) => !testId.startsWith('ranking-cutoff-'));

/** El texto visible, sin etiquetas. */
const text = (html: string) => html.replace(/<[^>]+>/g, '');

describe('RankingView: la lista', () => {
  it('una fila por puesto, en el orden del servidor, y la propia con data-me', () => {
    const html = render(board(aBoard([1, 2, 3], 2)));
    expect(testIds(html)).toEqual([
      'ranking-row-1',
      'ranking-row-2',
      'ranking-row-3',
      'ranking-me',
    ]);
    expect(tag(html, 'ranking-row-2')).toContain('data-me="true"');
    expect(tag(html, 'ranking-row-1')).not.toContain('data-me');
    expect(text(html)).toContain(t('ranking.you'));
  });

  it('"Tu puesto" fuera del top, con su puesto', () => {
    const html = render(board(aBoard([1, 2], 137)));
    expect(tag(html, 'ranking-me')).not.toContain('data-state');
    expect(text(html)).toContain('#137');
    expect(html).not.toContain('data-me="true"');
  });

  it('sin puesto en el corte: ranking-me con no-rank', () => {
    const html = render(board(aBoard([1, 2], null)));
    expect(tag(html, 'ranking-me')).toContain('data-state="no-rank"');
    expect(text(html)).toContain('Todavía no tienes puesto en este corte');
  });

  it('lista vacía: ranking-empty con empty, y "Tu puesto" sigue', () => {
    const html = render(board(aBoard([], null)));
    expect(tag(html, 'ranking-empty')).toContain('data-state="empty"');
    expect(testIds(html)).toContain('ranking-me');
  });

  it('muestra los datos del servidor: nombre, retorno truncado y patrimonio', () => {
    const html = render(
      board({
        ...aBoard([1], null),
        rows: [aRow(1, { displayName: 'Valentina R.', returnPct: 4.8299, equity: 104_823.11 })],
      }),
    );
    expect(text(html)).toContain('Valentina R.');
    expect(text(html)).toContain('+4,82\u00a0%');
    expect(text(html)).toContain('104.823,11\u00a0USD');
  });

  it('las vecinas que coinciden a 2 decimales muestran los 4 del servidor', () => {
    const data = aBoard([1, 2, 3], 2);
    data.rows = [
      aRow(1, { returnPct: 1.2399 }),
      aRow(2, { returnPct: 1.2345, isMe: true }),
      aRow(3, { returnPct: 0.95 }),
    ];
    data.me = { ...aRow(2, { returnPct: 1.2345 }), isMe: true };
    const html = text(render(board(data)));
    expect(html).toContain('+1,2399\u00a0%');
    expect(html).toContain('+1,2345\u00a0%');
    expect(html).toContain('+0,95\u00a0%');
    expect(html).not.toContain('+0,9500\u00a0%');
    // "Tu puesto" lleva los mismos decimales que su fila.
    expect(html.split('+1,2345\u00a0%').length - 1).toBe(2);
  });

  it(`con el top completo avisa que solo se muestran los ${LEADERBOARD_TOP_N} primeros`, () => {
    const ranks = Array.from({ length: LEADERBOARD_TOP_N }, (_, index) => index + 1);
    const notice = t('ranking.topOnly', { n: LEADERBOARD_TOP_N });
    expect(text(render(board(aBoard(ranks, 60))))).toContain(notice);
    expect(text(render(board(aBoard([1], 1))))).not.toContain(notice);
  });

  it('si el último pedido falló, la lista sigue con el aviso y "Reintentar"', () => {
    const html = render({ kind: 'board', board: aBoard([1], 1), failureMessage: 'Sin red.' });
    expect(text(html)).toContain('Sin red.');
    expect(text(html)).toContain(t('ticket.retry'));
    expect(testIds(html)).toContain('ranking-row-1');
    expect(testIds(html)).not.toContain('ranking-empty');
  });
});

describe('RankingView: estados sin lista', () => {
  it('corte aún no tomado: texto claro, no error, y sin "Tu puesto" (B1)', () => {
    const html = render({ kind: 'not-taken' }, 'two_day');
    expect(tag(html, 'ranking-empty')).toContain('data-state="not-taken"');
    expect(text(html)).toContain('El ranking del día 2 aún no se ha tomado.');
    expect(text(html)).toContain(t('ranking.showLive'));
    expect(testIds(html)).not.toContain('ranking-me');
  });

  it('el final dice "El ranking final aún no se ha tomado."', () => {
    const html = render({ kind: 'not-taken' }, 'thirty_day');
    expect(text(html)).toContain('El ranking final aún no se ha tomado.');
  });

  it('falla sin datos: ranking-empty con error y "Reintentar"', () => {
    const html = render({ kind: 'error', message: 'No pudimos cargar el ranking.' });
    expect(tag(html, 'ranking-empty')).toContain('data-state="error"');
    expect(text(html)).toContain(t('ticket.retry'));
    expect(testIds(html)).not.toContain('ranking-me');
  });

  it('al reintentar, el error sigue y la carga se ve en el mismo botón; en un pedido automático, no', () => {
    const updating = { time: null, updating: true };
    const displays: RankingDisplay[] = [
      { kind: 'error', message: 'Sin red.' },
      { kind: 'board', board: aBoard([1], 1), failureMessage: 'Sin red.' },
    ];
    const loadingButton = /<button[^>]*aria-disabled="true"[^>]*>.*Cargando<\/span><\/button>/;
    for (const display of displays) {
      const retried = render(display, 'live', updating, true);
      expect(text(retried)).toContain('Sin red.');
      expect(retried).toMatch(loadingButton);
      expect(render(display, 'live', updating)).not.toMatch(loadingButton);
    }
  });

  it('invitado: "Ingresa para ver el ranking" con el botón', () => {
    const html = render({ kind: 'guest' });
    expect(text(html)).toContain(t('ranking.guest'));
    expect(text(html)).toContain(t('ranking.login'));
    expect(testIds(html)).toEqual([]);
  });

  it('cargando: lo dice, sin números', () => {
    const html = render({ kind: 'loading' });
    expect(html).toContain('role="status"');
    expect(text(html)).toContain(t('ranking.loading'));
    expect(testIds(html)).toEqual([]);
  });
});

describe('RankingView: el corte y la hora', () => {
  it('un botón por corte con aria-pressed en el elegido', () => {
    const html = render({ kind: 'loading' }, 'two_day');
    expect(tag(html, 'ranking-cutoff-live')).toContain('aria-pressed="false"');
    expect(tag(html, 'ranking-cutoff-two_day')).toContain('aria-pressed="true"');
    expect(tag(html, 'ranking-cutoff-thirty_day')).toContain('aria-pressed="false"');
    expect(text(html)).toContain('En vivoDía 2Final');
  });

  it('la hora y, mientras llega lo nuevo, "Actualizando…"', () => {
    const list = board(aBoard([1], 1));
    expect(text(render(list))).toContain('Actualizado 14:32');
    expect(text(render(list))).not.toContain(t('ranking.updating'));
    expect(text(render(list, 'live', { ...STAMP, updating: true }))).toContain(
      `Actualizado 14:32 · ${t('ranking.updating')}`,
    );
  });
});
