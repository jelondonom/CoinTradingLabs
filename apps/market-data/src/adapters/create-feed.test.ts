import { describe, expect, it } from 'vitest';
import { loadEnv } from '../env.js';
import { BinanceFeedAdapter } from './binance.js';
import { createFeed } from './create-feed.js';
import { MockFeedAdapter } from './mock.js';
import { DEFAULT_REPLAY_FILE, ReplayFeedAdapter } from './replay.js';

describe('createFeed', () => {
  it('construye el feed simulado', () => {
    const feed = createFeed(loadEnv({}));
    expect(feed).toBeInstanceOf(MockFeedAdapter);
    expect(feed.simulated).toBe(true);
  });

  it('construye el feed real de Binance sin abrir conexiones', () => {
    const feed = createFeed(loadEnv({ FEED: 'live' }));
    expect(feed).toBeInstanceOf(BinanceFeedAdapter);
    expect(feed.simulated).toBe(false);
  });

  it('construye el feed de repetición, que no son precios reales actuales', () => {
    const feed = createFeed(loadEnv({ FEED: 'replay' }));
    expect(feed).toBeInstanceOf(ReplayFeedAdapter);
    expect(feed.simulated).toBe(true);
    expect(feed.name).toBe('replay');
    expect(DEFAULT_REPLAY_FILE).toMatch(/recordings[\\/]binance-2026-12-12\.jsonl\.gz$/);
  });
});
