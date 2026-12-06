import { idSchema } from '@coin/shared';

/** Posición en la lista de órdenes: la última orden de la página anterior. */
export type OrderCursor = { createdAt: Date; id: string };

const CURSOR_PATTERN = /^(\d{1,15}):([^:]+)$/;

/**
 * Cursor opaco de `GET /orders` (A9): `base64url("<createdAt en ms>:<id>")`.
 *
 * Las órdenes van por `createdAt DESC, id DESC` y la página siguiente trae las que quedan antes del
 * cursor, así que una orden nueva no corre las páginas. `orders.created_at` es `timestamptz(3)`
 * (milisegundos), así que el cursor en ms la representa exacta.
 */
export function encodeOrderCursor(cursor: OrderCursor): string {
  return Buffer.from(`${cursor.createdAt.getTime()}:${cursor.id}`, 'utf8').toString('base64url');
}

/**
 * Lee un cursor de `encodeOrderCursor`. `null` si no lo reconoce: no es base64url canónico, le
 * falta un campo, la fecha no es válida o el `id` no es un UUID.
 */
export function decodeOrderCursor(value: string): OrderCursor | null {
  const decoded = Buffer.from(value, 'base64url').toString('utf8');
  // Node ignora los caracteres que no son base64url: se exige que el texto vuelva a dar lo mismo.
  if (Buffer.from(decoded, 'utf8').toString('base64url') !== value) return null;
  const match = CURSOR_PATTERN.exec(decoded);
  if (!match) return null;
  const [, ms, id] = match as unknown as [string, string, string];
  const createdAt = new Date(Number(ms));
  if (Number.isNaN(createdAt.getTime())) return null;
  if (!idSchema.safeParse(id).success) return null;
  return { createdAt, id };
}
