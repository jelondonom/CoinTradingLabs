import { LEADERBOARD_TOP_N, type LeaderboardCutoff } from '@coin/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.js';
import type { RankingDisplay } from './ranking-display.js';
import { RankingContentView, RankingControlsView } from './ranking-view.js';
import { aBoard, aRow } from './test-data.js';

const noop = () => undefined;

function render(display: RankingDisplay, isDesktop = false, cutoff: LeaderboardCutoff = 'live') {
  return renderToStaticMarkup(
    <RankingContentView
      isDesktop={isDesktop}
      cutoff={cutoff}
      display={display}
      onRetry={noop}
      onShowLive={noop}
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

const testIds = (html: string) => [...html.matchAll(/data-testid="([^"]+)"/g)].map((m) => m[1]);

/** El texto visible, sin etiquetas. */
const text = (html: string) => html.replace(/<[^>]+>/g, '');

describe('RankingContentView: la lista', () => {
  for (const isDesktop of [false, true]) {
    const width = isDesktop ? 'escritorio' : 'celular';

    it(`una fila por puesto, en el orden del servidor, y la propia con data-me (${width})`, () => {
      const html = render(board(aBoard([1, 2, 3], 2)), isDesktop);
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

    it(`"Tu puesto" fuera del top, con su puesto (${width})`, () => {
      const html = render(board(aBoard([1, 2], 137)), isDesktop);
      expect(tag(html, 'ranking-me')).not.toContain('data-state');
      expect(text(html)).toContain('#137');
      expect(html).not.toContain('data-me="true"');
    });

    it(`sin puesto en el corte: ranking-me con no-rank (${width})`, () => {
      const html = render(board(aBoard([1, 2], null)), isDesktop);
      expect(tag(html, 'ranking-me')).toContain('data-state="no-rank"');
      expect(text(html)).toContain('Todavía no tienes puesto en este corte');
    });

    it(`lista vacía: ranking-empty con empty, y "Tu puesto" sigue (${width})`, () => {
      const html = render(board(aBoard([], null)), isDesktop);
      expect(tag(html, 'ranking-empty')).toContain('data-state="empty"');
      expect(testIds(html)).toContain('ranking-me');
    });
  }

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
    for (const isDesktop of [false, true]) {
      expect(text(render(board(aBoard(ranks, 60)), isDesktop))).toContain(
        t('ranking.topOnly', { n: LEADERBOARD_TOP_N }),
      );
    }
    expect(text(render(board(aBoard([1], 1))))).not.toContain(
      t('ranking.topOnly', { n: LEADERBOARD_TOP_N }),
    );
  });

  it('si el último pedido falló, la lista sigue con el aviso y "Reintentar"', () => {
    const html = render({ kind: 'board', board: aBoard([1], 1), failureMessage: 'Sin red.' });
    expect(text(html)).toContain('Sin red.');
    expect(text(html)).toContain(t('ticket.retry'));
    expect(testIds(html)).toContain('ranking-row-1');
    expect(testIds(html)).not.toContain('ranking-empty');
  });
});

describe('RankingContentView: estados sin lista', () => {
  it('corte aún no tomado: texto claro, no error, y sin "Tu puesto" (B1)', () => {
    const html = render({ kind: 'not-taken' }, false, 'two_day');
    expect(tag(html, 'ranking-empty')).toContain('data-state="not-taken"');
    expect(text(html)).toContain('El ranking del día 2 aún no se ha tomado.');
    expect(text(html)).toContain(t('ranking.showLive'));
    expect(testIds(html)).not.toContain('ranking-me');
  });

  it('el final dice "El ranking final aún no se ha tomado."', () => {
    const html = render({ kind: 'not-taken' }, true, 'thirty_day');
    expect(text(html)).toContain('El ranking final aún no se ha tomado.');
  });

  it('falla sin datos: ranking-empty con error y "Reintentar"', () => {
    const html = render({ kind: 'error', message: 'No pudimos cargar el ranking.' });
    expect(tag(html, 'ranking-empty')).toContain('data-state="error"');
    expect(text(html)).toContain(t('ticket.retry'));
    expect(testIds(html)).not.toContain('ranking-me');
  });

  it('invitado: "Ingresa para ver el ranking" con el botón', () => {
    const html = render({ kind: 'guest' });
    expect(text(html)).toContain(t('ranking.guest'));
    expect(text(html)).toContain(t('ranking.login'));
    expect(testIds(html)).toEqual([]);
  });

  it('cargando: relleno sin números', () => {
    const html = render({ kind: 'loading' });
    expect(html).toContain('aria-busy="true"');
    expect(testIds(html)).toEqual([]);
  });
});

describe('RankingControlsView', () => {
  const controls = (isDesktop: boolean, stamp = { time: 'Actualizado 14:32', updating: false }) =>
    renderToStaticMarkup(
      <RankingControlsView
        isDesktop={isDesktop}
        selected="two_day"
        stamp={stamp}
        onSelect={noop}
      />,
    );

  it('un botón por corte con aria-pressed en el elegido', () => {
    const html = controls(false);
    expect(tag(html, 'ranking-cutoff-live')).toContain('aria-pressed="false"');
    expect(tag(html, 'ranking-cutoff-two_day')).toContain('aria-pressed="true"');
    expect(tag(html, 'ranking-cutoff-thirty_day')).toContain('aria-pressed="false"');
    expect(text(html)).toContain('En vivo');
    expect(text(html)).toContain('Día 2');
    expect(text(html)).toContain('Final');
  });

  it('el título solo en celular; en escritorio lo dice la pestaña', () => {
    expect(text(controls(false))).toContain(t('ranking.title'));
    expect(text(controls(true))).not.toContain(t('ranking.title'));
  });

  it('la hora y, mientras llega lo nuevo, "Actualizando…"', () => {
    expect(text(controls(false))).toContain('Actualizado 14:32');
    expect(text(controls(false))).not.toContain(t('ranking.updating'));
    expect(text(controls(false, { time: 'Actualizado 14:32', updating: true }))).toContain(
      t('ranking.updating'),
    );
  });
});
