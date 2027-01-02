import { describe, expect, it } from 'vitest';
import { isMessage, pickCode } from './enrollment-code.js';

describe('pickCode', () => {
  it.each([
    'ABCDE-FGHJK',
    'Hola, tu código es ABCDE-FGHJK y es solo tuyo: no lo compartas.',
    'Tu código:\nABCDE-FGHJK\nNos vemos el sábado 23 de 3 a 5.',
    '[23/1/27, 3:05 p. m.] COIN: ABCDE-FGHJK',
    'Entra con *ABCDE-FGHJK*.',
    'Entra con _ABCDE-FGHJK_.',
    '(ABCDE-FGHJK)',
    'https://ejemplo.test/ingreso?codigo=ABCDE-FGHJK',
    'Código ABCDE–FGHJK',
    'ABCDE-FGHJK. Repito: ABCDE-FGHJK',
  ])('saca el código de "%s"', (text) => {
    expect(pickCode(text)).toBe('ABCDE-FGHJK');
  });

  it('deja las minúsculas como se escribieron', () => {
    expect(pickCode('abcde-fghjk')).toBe('abcde-fghjk');
  });

  it.each([
    '',
    'ABCDE-FGH',
    'ABCDEFGHJK',
    'ABCDE-FGHJKM',
    'ÁABCDE-FGHJK',
    'Hola, mañana te mandamos tu código.',
    'ABCDE-FGHJK y MNPQR-STUVW',
  ])('sin un solo código, no toca "%s"', (text) => {
    expect(pickCode(text)).toBe(text);
  });
});

describe('isMessage', () => {
  it.each(['', 'ABCDE-FGHJK', ' abcde - fghjk ', 'A B C D E - F G H J K', 'DEMO1-AAAAA'])(
    '"%s" puede ser un código',
    (text) => {
      expect(isMessage(text)).toBe(false);
    },
  );

  it.each(['ABCDE-FGHJK y MNPQR-STUVW', 'Este es tu código para entrar:'])(
    '"%s" es más que un código',
    (text) => {
      expect(isMessage(text)).toBe(true);
    },
  );
});
