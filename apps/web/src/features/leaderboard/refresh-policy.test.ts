import { describe, expect, it } from 'vitest';
import type { CutoffEntry } from '../../stores/leaderboard-store.js';
import {
  LIVE_JITTER_MS,
  LIVE_REFRESH_MS,
  LIVE_REUSE_MS,
  SNAPSHOT_RETRY_MS,
  delayOnOpen,
  nextLiveDelay,
} from './refresh-policy.js';
import { aBoard } from './test-data.js';

const NOW = 1_000_000;

const entry = (change: Partial<CutoffEntry> = {}): CutoffEntry => ({
  data: null,
  notTaken: false,
  failure: null,
  loading: false,
  requestedAt: null,
  ...change,
});

describe('nextLiveDelay', () => {
  it('30 s más 0 a 5 s al azar', () => {
    expect(nextLiveDelay(0)).toBe(LIVE_REFRESH_MS);
    expect(nextLiveDelay(1)).toBe(LIVE_REFRESH_MS + LIVE_JITTER_MS);
    expect(LIVE_REFRESH_MS).toBe(30_000);
    expect(LIVE_JITTER_MS).toBe(5_000);
  });
});

describe('delayOnOpen: live', () => {
  const requested = (ago: number, change: Partial<CutoffEntry> = {}) =>
    delayOnOpen('live', entry({ requestedAt: NOW - ago, ...change }), NOW);

  it('nunca pedido: enseguida', () => {
    expect(delayOnOpen('live', entry(), NOW)).toBe(0);
  });

  it('el último pedido tiene 6 s o más: enseguida', () => {
    expect(LIVE_REUSE_MS).toBe(6_000);
    expect(requested(LIVE_REUSE_MS)).toBe(0);
    expect(requested(3_600_000)).toBe(0);
  });

  it('pedido hace menos, por ejemplo para el puesto de la barra: cuando cumpla 6 s', () => {
    expect(requested(4_000)).toBe(2_000);
    expect(requested(0)).toBe(LIVE_REUSE_MS);
    expect(requested(1_000, { loading: true })).toBe(5_000);
  });

  it('si el reloj del equipo se atrasó: enseguida', () => {
    expect(requested(-3_600_000)).toBe(0);
  });
});

describe('delayOnOpen: two_day y thirty_day', () => {
  for (const cutoff of ['two_day', 'thirty_day'] as const) {
    it(`${cutoff}: se pide una vez y con la foto ya no se vuelve a pedir`, () => {
      expect(delayOnOpen(cutoff, entry(), NOW)).toBe(0);
      const taken = entry({ data: aBoard([1], 1, { cutoff }), requestedAt: NOW - 3_600_000 });
      expect(delayOnOpen(cutoff, taken, NOW)).toBeNull();
    });

    it(`${cutoff}: tras un 404, otra vez solo si pasó un minuto`, () => {
      const just = entry({ notTaken: true, requestedAt: NOW - SNAPSHOT_RETRY_MS + 1 });
      expect(delayOnOpen(cutoff, just, NOW)).toBeNull();
      const minute = entry({ notTaken: true, requestedAt: NOW - SNAPSHOT_RETRY_MS });
      expect(delayOnOpen(cutoff, minute, NOW)).toBe(0);
    });

    it(`${cutoff}: tras una falla, igual que tras un 404`, () => {
      const failure = { kind: 'network', reason: 'offline' } as const;
      expect(delayOnOpen(cutoff, entry({ failure, requestedAt: NOW - 1_000 }), NOW)).toBeNull();
      expect(
        delayOnOpen(cutoff, entry({ failure, requestedAt: NOW - SNAPSHOT_RETRY_MS }), NOW),
      ).toBe(0);
    });

    it(`${cutoff}: con un pedido en camino no se pide otro`, () => {
      expect(delayOnOpen(cutoff, entry({ loading: true, requestedAt: NOW }), NOW)).toBeNull();
    });
  }
});
