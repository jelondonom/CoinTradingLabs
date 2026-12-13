import { z } from 'zod';
import { CsvError, parseCsv } from './csv.js';

/** Un asistente de la lista (G3a, G4). `fullName` y `email` nunca entran a la base (G4a). */
export type Attendee = {
  /** Línea del archivo, para los mensajes. */
  line: number;
  fullName: string;
  /** Nombre del ranking; lo llenan los organizadores (G4c). */
  displayName: string;
  email?: string;
};

export type AttendeeList = {
  attendees: Attendee[];
  /** `true` si el archivo trae la columna `email`: entonces va también en los de salida. */
  hasEmail: boolean;
  /** Con alguno, no se crea nada. */
  errors: string[];
  /** No frenan la corrida: salen en el resumen. */
  warnings: string[];
};

const HEADERS = [
  ['fullName', 'displayName'],
  ['fullName', 'displayName', 'email'],
] as const;

const attendeeSchema = z.object({
  fullName: z.string().trim().min(1, 'fullName está vacío').max(120, 'fullName pasa de 120'),
  displayName: z.string().trim().min(1, 'displayName está vacío').max(60, 'displayName pasa de 60'),
  email: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().pipe(z.email('email no es un correo válido')).optional(),
  ),
});

/** Para comparar nombres y correos sin que cuenten mayúsculas ni espacios de más. */
function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Lee y valida la lista de asistentes (D-20). Cabecera exacta `fullName,displayName[,email]`.
 * - Un correo repetido es error.
 * - Un `displayName` repetido se permite (G4b): cada quien ve su fila resaltada.
 * - Un `fullName` repetido es solo un aviso, porque hay homónimos.
 */
export function parseAttendees(text: string): AttendeeList {
  const errors: string[] = [];
  const warnings: string[] = [];
  let rows;
  try {
    rows = parseCsv(text);
  } catch (error) {
    if (error instanceof CsvError)
      return { attendees: [], hasEmail: false, errors: [error.message], warnings };
    throw error;
  }

  const [header, ...data] = rows;
  const headerFields = header?.fields.map((field) => field.trim());
  const expected = HEADERS.find(
    (candidate) => JSON.stringify(candidate) === JSON.stringify(headerFields),
  );
  if (!header || !expected) {
    return {
      attendees: [],
      hasEmail: false,
      errors: [
        'línea 1: la cabecera tiene que ser fullName,displayName o fullName,displayName,email',
      ],
      warnings,
    };
  }
  const hasEmail = expected.length === 3;
  if (data.length === 0) errors.push('el archivo no trae asistentes');

  const attendees: Attendee[] = [];
  const emailLines = new Map<string, number>();
  const nameLines = new Map<string, number>();
  for (const row of data) {
    if (row.fields.length !== expected.length) {
      errors.push(
        `línea ${row.line}: trae ${row.fields.length} campos y la cabecera tiene ${expected.length}`,
      );
      continue;
    }
    const parsed = attendeeSchema.safeParse(
      Object.fromEntries(expected.map((name, index) => [name, row.fields[index]])),
    );
    if (!parsed.success) {
      for (const issue of parsed.error.issues) errors.push(`línea ${row.line}: ${issue.message}`);
      continue;
    }
    const attendee: Attendee = { line: row.line, ...parsed.data };
    if (attendee.email) {
      const key = normalize(attendee.email);
      const first = emailLines.get(key);
      if (first) errors.push(`línea ${row.line}: el email ya está en la línea ${first}`);
      else emailLines.set(key, row.line);
    }
    const nameKey = normalize(attendee.fullName);
    const firstName = nameLines.get(nameKey);
    if (firstName) {
      warnings.push(`línea ${row.line}: el mismo fullName que la línea ${firstName} (¿homónimo?)`);
    } else {
      nameLines.set(nameKey, row.line);
    }
    attendees.push(attendee);
  }
  return { attendees, hasEmail, errors, warnings };
}
