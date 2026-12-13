import { describe, expect, it } from 'vitest';
import type { CutoffEntry } from '../../stores/leaderboard-store.js';
import {
  LIVE_JITTER_MS,
  LIVE_REFRESH_MS,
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
  it('nunca pedido: enseguida', () => {
    expect(delayOnOpen('live', entry(), NOW, 0.5)).toBe(0);
  });

  it('el último pedido tiene 30 s o más: enseguida', () => {
    const old = entry({ data: aBoard([1], 1), requestedAt: NOW - LIVE_REFRESH_MS });
    expect(delayOnOpen('live', old, NOW, 0.5)).toBe(0);
  });

  it('pedido hace 10 s: espera lo que le falta, con el margen al azar', () => {
    const recent = entry({ data: aBoard([1], 1), requestedAt: NOW - 10_000 });
    expect(delayOnOpen('live', recent, NOW, 0)).toBe(20_000);
    expect(delayOnOpen('live', recent, NOW, 1)).toBe(25_000);
  });

  it('con un pedido en camino, la siguiente vuelta', () => {
    expect(delayOnOpen('live', entry({ loading: true, requestedAt: NOW }), NOW, 0)).toBe(
      LIVE_REFRESH_MS,
    );
  });
});

describe('delayOnOpen: two_day y thirty_day', () => {
  for (const cutoff of ['two_day', 'thirty_day'] as const) {
    it(`${cutoff}: se pide una vez y con la foto ya no se vuelve a pedir`, () => {
      expect(delayOnOpen(cutoff, entry(), NOW, 0)).toBe(0);
      const taken = entry({ data: aBoard([1], 1, { cutoff }), requestedAt: NOW - 3_600_000 });
      expect(delayOnOpen(cutoff, taken, NOW, 0)).toBeNull();
    });

    it(`${cutoff}: tras un 404, otra vez solo si pasó un minuto`, () => {
      const just = entry({ notTaken: true, requestedAt: NOW - SNAPSHOT_RETRY_MS + 1 });
      expect(delayOnOpen(cutoff, just, NOW, 0)).toBeNull();
      const minute = entry({ notTaken: true, requestedAt: NOW - SNAPSHOT_RETRY_MS });
      expect(delayOnOpen(cutoff, minute, NOW, 0)).toBe(0);
    });

    it(`${cutoff}: tras una falla, igual que tras un 404`, () => {
      const failure = { kind: 'network', reason: 'offline' } as const;
      expect(delayOnOpen(cutoff, entry({ failure, requestedAt: NOW - 1_000 }), NOW, 0)).toBeNull();
      expect(
        delayOnOpen(cutoff, entry({ failure, requestedAt: NOW - SNAPSHOT_RETRY_MS }), NOW, 0),
      ).toBe(0);
    });

    it(`${cutoff}: con un pedido en camino no se pide otro`, () => {
      expect(delayOnOpen(cutoff, entry({ loading: true, requestedAt: NOW }), NOW, 0)).toBeNull();
    });
  }
});
