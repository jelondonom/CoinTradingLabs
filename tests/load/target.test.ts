import { describe, expect, it } from 'vitest';
import { p95Limit, readCodes, targetUrl } from './target.js';

const STAGING_HOST = 'cointradinglabs-staging.duckdns.org';

describe('a dónde apunta la carga', () => {
  it('en staging arma las tres URL con el dominio', () => {
    const env = { STAGING_HOST };
    expect(targetUrl(env, 'API_URL')).toBe(`https://${STAGING_HOST}/api`);
    expect(targetUrl(env, 'MARKET_URL')).toBe(`https://${STAGING_HOST}/market`);
    expect(targetUrl(env, 'WS_URL')).toBe(`wss://${STAGING_HOST}/ws/market`);
  });

  it.each(['staging.ejemplo.com', 'coin.staging.ejemplo.com', 'staging-coin.ejemplo.com'])(
    'acepta %s',
    (host) => expect(targetUrl({ STAGING_HOST: host }, 'API_URL')).toBe(`https://${host}/api`),
  );

  it.each([
    'cointradinglabs.duckdns.org',
    'api.binance.com',
    'nostaging.ejemplo.com',
    'ejemplo.com/staging',
    'ejemplo.com?staging.x',
    'usuario@staging.ejemplo.com',
    `https://${STAGING_HOST}`,
    'staging',
  ])('se niega a apuntar a %s', (host) => {
    expect(() => targetUrl({ STAGING_HOST: host }, 'API_URL')).toThrow('STAGING_HOST');
  });

  it('en local usa la URL dada', () => {
    const url = 'http://localhost:3100';
    expect(targetUrl({ API_URL: url }, 'API_URL')).toBe(url);
    expect(targetUrl({ WS_URL: 'ws://127.0.0.1:3001/ws/market' }, 'WS_URL')).toContain('3001');
  });

  it.each([
    undefined,
    'https://ejemplo.com',
    'http://localhost.ejemplo.com',
    'http://localhost@x.co',
  ])('sin STAGING_HOST, se niega a usar %s', (url) =>
    expect(() => targetUrl({ API_URL: url }, 'API_URL')).toThrow('API_URL'),
  );

  it('no acepta las dos a la vez: no se sabría a cuál va', () => {
    const env = { STAGING_HOST, API_URL: 'http://localhost:3100' };
    expect(() => targetUrl(env, 'API_URL')).toThrow('no los dos');
  });

  it('el límite de 200 ms es de k6 en local, y del servidor en staging (QA10)', () => {
    expect(p95Limit({})).toEqual(['p(95)<200']);
    expect(p95Limit({ STAGING_HOST })).toEqual([]);
  });
});

describe('códigos de las cuentas', () => {
  it('lee el archivo de setup-load.ts y el de accounts:import', () => {
    expect(readCodes('index,code\n1,AAAAA-BBBBB\n2,CCCCC-DDDDD\n')).toEqual([
      'AAAAA-BBBBB',
      'CCCCC-DDDDD',
    ]);
    const imported = '\uFEFFfullName,displayName,code\r\nQA carga 001,QA carga 001,AAAAA-BBBBB\r\n';
    expect(readCodes(imported)).toEqual(['AAAAA-BBBBB']);
  });

  it.each([
    ['sin la columna', 'accountId,displayName\n1,QA\n', '`code`'],
    ['sin cuentas', 'index,code\n', 'no tiene cuentas'],
    ['con una coma en el nombre', 'displayName,code\n"QA, uno",AAAAA-BBBBB\n', 'fila 1'],
    ['con un código vacío', 'index,code\n1,A\n2,\n', 'fila 2'],
  ])('falla %s', (_name, csv, message) => expect(() => readCodes(csv)).toThrow(message));
});
