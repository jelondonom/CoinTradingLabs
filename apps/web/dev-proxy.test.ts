import { describe, expect, it } from 'vitest';
import { devPorts, devProxy } from './dev-proxy.js';

describe('devPorts', () => {
  it('sin variables usa 3000 y 3001', () => {
    expect(devPorts({}, {})).toEqual({ api: 3000, marketData: 3001 });
  });

  it('toma los puertos del .env de la raíz', () => {
    expect(devPorts({}, { API_PORT: '3100', MARKET_DATA_PORT: '3101' })).toEqual({
      api: 3100,
      marketData: 3101,
    });
  });

  it('el entorno del proceso gana sobre el .env', () => {
    const fileEnv = { API_PORT: '3100', MARKET_DATA_PORT: '3101' };
    expect(devPorts({ API_PORT: '3200' }, fileEnv)).toEqual({ api: 3200, marketData: 3101 });
    expect(devPorts({ API_PORT: '3200', MARKET_DATA_PORT: '3201' }, fileEnv)).toEqual({
      api: 3200,
      marketData: 3201,
    });
  });

  it.each(['', 'abc', '0', '65536', '3000.5', '-1'])(
    'un valor inválido (%j) no arranca y nombra la variable',
    (value) => {
      expect(() => devPorts({ MARKET_DATA_PORT: value }, {})).toThrow(/^MARKET_DATA_PORT debe/);
    },
  );

  it('el valor inválido del proceso no se tapa con el del .env', () => {
    expect(() => devPorts({ API_PORT: 'x' }, { API_PORT: '3100' })).toThrow(/^API_PORT debe/);
  });
});

describe('devProxy', () => {
  const proxy = devProxy({ api: 3100, marketData: 3101 });

  it('manda REST y WS de cuenta a la API, y velas y WS de mercado a market-data', () => {
    expect(proxy['/api']?.target).toBe('http://localhost:3100');
    expect(proxy['/ws/account']).toMatchObject({ target: 'ws://localhost:3100', ws: true });
    expect(proxy['^/market/']?.target).toBe('http://localhost:3101');
    expect(proxy['/ws/market']).toMatchObject({ target: 'ws://localhost:3101', ws: true });
  });

  it('quita el prefijo /api y /market antes de reenviar', () => {
    expect(proxy['/api']?.rewrite?.('/api/orders?limit=1')).toBe('/orders?limit=1');
    expect(proxy['^/market/']?.rewrite?.('/market/candles?symbol=BTCUSD')).toBe(
      '/candles?symbol=BTCUSD',
    );
  });
});
