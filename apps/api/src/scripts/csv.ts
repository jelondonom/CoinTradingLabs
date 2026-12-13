/** Una fila del CSV con la línea del archivo donde empieza (para los mensajes de error). */
export type CsvRow = { line: number; fields: string[] };

export class CsvError extends Error {
  constructor(
    readonly line: number,
    message: string,
  ) {
    super(`línea ${line}: ${message}`);
    this.name = 'CsvError';
  }
}

/**
 * CSV de RFC 4180, lo justo para la lista de asistentes (D-20): separado por comas, comillas dobles
 * para un campo con comas, comillas o saltos de línea (`""` es una comilla), fin de línea LF o
 * CRLF y BOM de UTF-8 opcional. Las líneas vacías se saltan.
 */
export function parseCsv(text: string): CsvRow[] {
  const source = text.startsWith('﻿') ? text.slice(1) : text;
  const rows: CsvRow[] = [];
  let fields: string[] = [];
  let field = '';
  let quoted = false;
  let fieldStarted = false;
  let line = 1;
  let rowLine = 1;

  const endField = (): void => {
    fields.push(field);
    field = '';
    fieldStarted = false;
  };
  const endRow = (): void => {
    endField();
    // Una línea vacía es un solo campo vacío: no es una fila.
    if (!(fields.length === 1 && fields[0] === '')) rows.push({ line: rowLine, fields });
    fields = [];
  };

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i] as string;
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
          const next = source[i + 1];
          if (next !== undefined && next !== ',' && next !== '\n' && next !== '\r') {
            throw new CsvError(line, 'después de cerrar las comillas tiene que venir una coma');
          }
        }
      } else {
        if (char === '\n') line += 1;
        field += char;
      }
      continue;
    }
    if (char === '"') {
      if (fieldStarted) throw new CsvError(line, 'comillas en medio de un campo sin comillas');
      quoted = true;
      fieldStarted = true;
    } else if (char === ',') {
      endField();
    } else if (char === '\r' && source[i + 1] === '\n') {
      // CRLF: el salto lo cuenta el `\n`.
    } else if (char === '\n') {
      endRow();
      line += 1;
      rowLine = line;
    } else {
      field += char;
      fieldStarted = true;
    }
  }
  if (quoted) throw new CsvError(rowLine, 'comillas sin cerrar');
  endRow();
  return rows;
}

/**
 * Arma un CSV con fin de línea CRLF (el que esperan las hojas de cálculo). Un campo que empieza
 * con `=`, `+`, `-`, `@`, tabulación o retorno lleva delante un apóstrofo, para que una hoja de
 * cálculo no lo ejecute como fórmula (OWASP, CSV injection).
 */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => row.map(csvField).join(',')).join('\r\n') + '\r\n';
}

function csvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]|^\s|\s$/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
