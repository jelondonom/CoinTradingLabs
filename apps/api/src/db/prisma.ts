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

/** Código de Postgres para una violación de índice único. */
const PG_UNIQUE_VIOLATION = '23505';

/**
 * `true` si el error es una violación de índice único: P2002 en las consultas de Prisma, y P2010
 * con el código de Postgres adentro en las de SQL directo (`$queryRaw`).
 */
export function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === 'P2002') return true;
  if (error.code !== 'P2010') return false;
  const meta = error.meta as
    { driverAdapterError?: { cause?: { originalCode?: string } } } | undefined;
  return meta?.driverAdapterError?.cause?.originalCode === PG_UNIQUE_VIOLATION;
}

/**
 * `true` si una transacción interactiva venció (P2028, DEF-006): Prisma no consiguió conexión
 * en `maxWait` o la transacción pasó su `timeout`.
 */
export function isTransactionTimeout(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2028';
}
