import { describe, expect, it } from 'vitest';
import { CsvError, parseCsv, toCsv } from './csv.js';

describe('parseCsv', () => {
  it('lee comas, comillas, comillas dobles y saltos dentro de comillas', () => {
    const rows = parseCsv(
      'fullName,displayName\r\n"Pérez, Ana",Ana P.\n"Luis ""Lucho"" Gómez",Lucho G.\n"Dos\nlíneas",X\n',
    );
    expect(rows).toEqual([
      { line: 1, fields: ['fullName', 'displayName'] },
      { line: 2, fields: ['Pérez, Ana', 'Ana P.'] },
      { line: 3, fields: ['Luis "Lucho" Gómez', 'Lucho G.'] },
      { line: 4, fields: ['Dos\nlíneas', 'X'] },
    ]);
  });

  it('quita el BOM, salta las líneas vacías y cuenta bien las líneas', () => {
    const rows = parseCsv('﻿a,b\n\n\r\nc,d\n,\n');
    expect(rows).toEqual([
      { line: 1, fields: ['a', 'b'] },
      { line: 4, fields: ['c', 'd'] },
      { line: 5, fields: ['', ''] },
    ]);
    expect(parseCsv('a,b')).toEqual([{ line: 1, fields: ['a', 'b'] }]);
    expect(parseCsv('')).toEqual([]);
  });

  it('rechaza comillas sin cerrar o mal puestas, con la línea', () => {
    expect(() => parseCsv('a,b\n"sin cerrar,b\n')).toThrow(CsvError);
    expect(() => parseCsv('a,b\n"sin cerrar,b\n')).toThrow('línea 2: comillas sin cerrar');
    expect(() => parseCsv('a,b\nab"c,d\n')).toThrow('línea 2: comillas en medio');
    expect(() => parseCsv('a,b\n"ab"c,d\n')).toThrow('línea 2: después de cerrar');
  });
});

describe('toCsv', () => {
  it('pone comillas donde hace falta y desactiva fórmulas', () => {
    expect(toCsv([['a', 'b,c', 'd"e', ' f', 'g\nh']])).toBe('a,"b,c","d""e"," f","g\nh"\r\n');
    expect(toCsv([['=SUMA(A1)', '+1', '-x', '@y', 'ok']])).toBe("'=SUMA(A1),'+1,'-x,'@y,ok\r\n");
  });

  it('lo que escribe se vuelve a leer igual (sin fórmulas)', () => {
    const rows = [
      ['fullName', 'displayName', 'code'],
      ['Pérez, Ana', 'Ana "P."', 'ABCDE-FGHJK'],
    ];
    expect(parseCsv(toCsv(rows)).map((row) => row.fields)).toEqual(rows);
  });
});
