import { describe, expect, it } from 'vitest';
import { decodeOrderCursor, encodeOrderCursor } from './order-cursor.js';

const id = '7f1c2a9e-3b4d-4e5f-8a6b-1c2d3e4f5a6b';
const b64 = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');

describe('cursor de GET /orders', () => {
  it('ida y vuelta conserva fecha en ms e id', () => {
    const cursor = { createdAt: new Date(1_765_000_000_123), id };
    const encoded = encodeOrderCursor(cursor);
    expect(encoded).toBe(b64(`1765000000123:${id}`));
    expect(decodeOrderCursor(encoded)).toEqual(cursor);
  });

  it.each([
    ['vacío', ''],
    ['no es base64url', '***'],
    ['base64url con relleno', `${b64(`1:${id}`)}=`],
    ['sin dos puntos', b64(`1765000000123${id}`)],
    ['sin fecha', b64(`:${id}`)],
    ['sin id', b64('1765000000123:')],
    ['fecha con letras', b64(`17a:${id}`)],
    ['fecha negativa', b64(`-1:${id}`)],
    ['fecha de más de 15 dígitos', b64(`9999999999999999:${id}`)],
    ['id que no es UUID', b64('1765000000123:abc')],
    ['campos de más', b64(`1:${id}:x`)],
  ])('rechaza un cursor %s', (_name, value) => {
    expect(decodeOrderCursor(value)).toBeNull();
  });
});
