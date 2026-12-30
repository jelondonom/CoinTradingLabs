import { API_ERROR_HTTP_STATUS } from '@coin/shared';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../../apps/api/src/app.js';
import { overLimit, p95, routeTimes } from './server-times.js';

/** Las dos líneas que Fastify escribe por petición. */
function request(id: number, route: string, ms: number, status = 200, hostname = 'api'): string {
  const [method, url] = route.split(' ');
  const common = { level: 30, pid: 1, hostname, reqId: `req-${id}` };
  return [
    JSON.stringify({ ...common, req: { method, url }, msg: 'incoming request' }),
    JSON.stringify({ ...common, res: { statusCode: status }, responseTime: ms }),
  ].join('\n');
}

describe('tiempos del servidor', () => {
  it('p95: de 100 valores, el 95', () => {
    expect(p95(Array.from({ length: 100 }, (_, i) => 100 - i))).toBe(95);
    expect(p95([7])).toBe(7);
  });

  it('junta por ruta, sin los parámetros, y aparta los rechazos', () => {
    const log = [
      'api-1 arrancó',
      request(1, 'GET /candles?symbol=BTCUSD', 10),
      request(2, 'GET /candles?symbol=AAPL', 30),
      request(3, 'POST /orders', 5, API_ERROR_HTTP_STATUS.rate_limited),
      request(4, 'POST /orders', 40, 201),
      '',
    ].join('\n');
    expect(routeTimes(log)).toEqual([
      { route: 'GET /candles', count: 2, errors: 0, p95: 30 },
      { route: 'POST /orders', count: 1, errors: 1, p95: 40 },
    ]);
  });

  it('no confunde dos servicios que usan el mismo número de petición', () => {
    const api = request(1, 'POST /orders', 40, 201, 'api').split('\n');
    const market = request(1, 'GET /summary', 9, 200, 'market-data').split('\n');
    const log = [api[0], market[0], market[1], api[1]].join('\n');
    expect(routeTimes(log).map(({ route, p95: time }) => [route, time])).toEqual([
      ['GET /summary', 9],
      ['POST /orders', 40],
    ]);
  });

  it('el límite es menos de 200 ms, y sin medidas no pasa', () => {
    const limit = (ms: number) => overLimit(routeTimes(request(1, 'POST /orders', ms, 201)));
    expect(limit(199.9)).toEqual([]);
    expect(limit(200)).toEqual(['POST /orders']);
    expect(overLimit(routeTimes(request(1, 'GET /health', 5)))).toBeNull();
    expect(overLimit(routeTimes(request(1, 'POST /orders', 5, 422)))).toBeNull();
  });

  it('entiende el log de verdad de la API', async () => {
    let log = '';
    const logStream = { write: (line: string) => void (log += line) };
    const app = await buildApp({ checks: {}, logLevel: 'info', logStream });
    await app.inject('/health?x=1');
    await app.inject('/no-existe');
    await app.close();
    expect(routeTimes(log)).toEqual([
      { route: 'GET /health', count: 1, errors: 0, p95: expect.any(Number) },
      { route: 'GET /no-existe', count: 0, errors: 1, p95: NaN },
    ]);
  });
});
