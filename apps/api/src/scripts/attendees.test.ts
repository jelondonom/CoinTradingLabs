import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseAttendees } from './attendees.js';

describe('parseAttendees (D-20)', () => {
  it('lee el fixture de ejemplo, con nombres inventados', () => {
    const text = readFileSync(
      new URL('./fixtures/asistentes.ejemplo.csv', import.meta.url),
      'utf8',
    );
    const list = parseAttendees(text);
    expect(list.errors).toEqual([]);
    expect(list.hasEmail).toBe(true);
    expect(list.attendees.length).toBeGreaterThanOrEqual(5);
    expect(list.attendees[0]).toMatchObject({ line: 2, displayName: expect.any(String) });
  });

  it('recorta, deja el email opcional y permite displayName repetido (G4b)', () => {
    const list = parseAttendees(
      'fullName,displayName,email\n  Ana Pérez  , Ana P. ,\nAndrés Pardo,Ana P.,andres@ejemplo.test\n',
    );
    expect(list.errors).toEqual([]);
    expect(list.warnings).toEqual([]);
    expect(list.attendees).toEqual([
      { line: 2, fullName: 'Ana Pérez', displayName: 'Ana P.', email: undefined },
      { line: 3, fullName: 'Andrés Pardo', displayName: 'Ana P.', email: 'andres@ejemplo.test' },
    ]);
  });

  it('sin columna email también vale', () => {
    const list = parseAttendees('fullName,displayName\nAna Pérez,Ana P.\n');
    expect(list).toMatchObject({ hasEmail: false, errors: [] });
    expect(list.attendees[0]).toEqual({ line: 2, fullName: 'Ana Pérez', displayName: 'Ana P.' });
  });

  it('reporta cada error con su línea', () => {
    const list = parseAttendees(
      [
        'fullName,displayName,email',
        'Ana Pérez,Ana P.,ana@ejemplo.test',
        ',Sin nombre,',
        `Largo,${'x'.repeat(61)},`,
        'Mal correo,Mal C.,no-es-correo',
        'Repetido,Rep R.,ANA@ejemplo.test',
        'Faltan,campos',
      ].join('\n'),
    );
    expect(list.errors).toEqual([
      'línea 3: fullName está vacío',
      'línea 4: displayName pasa de 60',
      'línea 5: email no es un correo válido',
      'línea 6: el email ya está en la línea 2',
      'línea 7: trae 2 campos y la cabecera tiene 3',
    ]);
  });

  it('un fullName repetido es solo un aviso (homónimos)', () => {
    const list = parseAttendees('fullName,displayName\nAna Pérez,Ana P.\nana  pérez,Ana Pé.\n');
    expect(list.errors).toEqual([]);
    expect(list.warnings).toEqual(['línea 3: el mismo fullName que la línea 2 (¿homónimo?)']);
    expect(list.attendees).toHaveLength(2);
  });

  it('cabecera equivocada, archivo vacío y CSV roto', () => {
    expect(parseAttendees('nombre,alias\nAna,A\n').errors).toEqual([
      'línea 1: la cabecera tiene que ser fullName,displayName o fullName,displayName,email',
    ]);
    expect(parseAttendees('fullName,displayName\n').errors).toEqual([
      'el archivo no trae asistentes',
    ]);
    expect(parseAttendees('').errors).toHaveLength(1);
    expect(parseAttendees('fullName,displayName\n"Ana,A\n').errors).toEqual([
      'línea 2: comillas sin cerrar',
    ]);
  });
});
