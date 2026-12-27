import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.js';
import type { CutoffEntry } from '../../stores/leaderboard-store.js';
import { rankingDisplay, rankingStamp } from './ranking-display.js';
import { aBoard } from './test-data.js';

const entry = (change: Partial<CutoffEntry> = {}): CutoffEntry => ({
  data: null,
  notTaken: false,
  failure: null,
  loading: false,
  requestedAt: null,
  ...change,
});
const offline = { kind: 'network', reason: 'offline' } as const;

describe('rankingDisplay', () => {
  it('sin sesión: invitar a ingresar, aunque haya datos guardados', () => {
    expect(rankingDisplay('anonymous', entry({ data: aBoard([1], 1) }))).toEqual({
      kind: 'guest',
    });
  });

  it('primer pedido en camino, o sesión aún sin comprobar: cargando', () => {
    expect(rankingDisplay('authenticated', entry({ loading: true })).kind).toBe('loading');
    expect(rankingDisplay('checking', entry()).kind).toBe('loading');
  });

  it('404: el corte aún no se ha tomado', () => {
    expect(rankingDisplay('authenticated', entry({ notTaken: true }))).toEqual({
      kind: 'not-taken',
    });
  });

  it('falla sin datos: error con el motivo', () => {
    const display = rankingDisplay('authenticated', entry({ failure: offline }));
    expect(display.kind).toBe('error');
    expect(display.kind === 'error' && display.message).toContain(t('ranking.error'));
  });

  it('falla sin datos: el error sigue mientras se vuelve a pedir', () => {
    const retrying = entry({ failure: offline, loading: true });
    expect(rankingDisplay('authenticated', retrying).kind).toBe('error');
    expect(rankingStamp('live', retrying).updating).toBe(true);
  });

  it('falla con datos: se conserva la lista y el aviso va arriba', () => {
    const board = aBoard([1, 2], 2);
    const display = rankingDisplay('authenticated', entry({ data: board, failure: offline }));
    expect(display).toMatchObject({ kind: 'board', board });
    expect(display.kind === 'board' && display.failureMessage).toContain(t('ranking.error'));
  });

  it('datos al día: la lista sin aviso', () => {
    const board = aBoard([1], 1);
    expect(rankingDisplay('authenticated', entry({ data: board }))).toEqual({
      kind: 'board',
      board,
      failureMessage: null,
    });
  });
});

describe('rankingStamp', () => {
  const asOf = new Date(2027, 1, 10, 14, 32).getTime();
  const now = new Date(2027, 1, 10, 15, 0).getTime();

  it('en vivo dice "Actualizado"; una foto, "Tomado"', () => {
    const data = aBoard([1], 1, { asOf });
    expect(rankingStamp('live', entry({ data }), now).time).toBe('Actualizado 14:32');
    expect(rankingStamp('two_day', entry({ data }), now).time).toBe('Tomado 14:32');
  });

  it('"Actualizando…" solo mientras llega lo nuevo y se ve algo anterior', () => {
    expect(rankingStamp('live', entry({ loading: true }), now).updating).toBe(false);
    const data = aBoard([1], 1, { asOf });
    expect(rankingStamp('live', entry({ data, loading: true }), now).updating).toBe(true);
    expect(rankingStamp('two_day', entry({ notTaken: true, loading: true }), now).updating).toBe(
      true,
    );
    expect(rankingStamp('live', entry({ data }), now).updating).toBe(false);
  });

  it('sin datos no hay hora', () => {
    expect(rankingStamp('live', entry(), now).time).toBeNull();
  });
});
