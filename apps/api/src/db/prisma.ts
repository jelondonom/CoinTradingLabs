import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../generated/prisma/client.js';

export type Db = PrismaClient;
/** Cliente dentro de una transacción. */
export type Tx = Prisma.TransactionClient;

/** Conexiones del pool de Prisma si no se indica otra cosa: el valor por defecto de `pg`. */
export const DEFAULT_POOL_MAX = 10;

/**
 * Cliente de Prisma con su propio pool de `pg`. `poolMax` es `DATABASE_POOL_MAX` en la API
 * (DEF-006); los tests y los scripts usan el valor por defecto.
 */
export function createDb(connectionString: string, poolMax: number = DEFAULT_POOL_MAX): Db {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, max: poolMax }) });
}

/** `true` si el error es una violación de índice único (código P2002 de Prisma). */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/**
 * `true` si una transacción interactiva venció (P2028, DEF-006): Prisma no consiguió conexión
 * en `maxWait` o la transacción pasó su `timeout`.
 */
export function isTransactionTimeout(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2028';
}
