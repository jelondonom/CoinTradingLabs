import pg from 'pg';

/** Máximo de conexiones: la base se comparte con la API (`apps/api/prisma/README.md`, regla 4). */
export const POOL_MAX_CONNECTIONS = 5;

export type PoolLogger = { error: (details: object, message: string) => void };

/**
 * Pool de Postgres de market-data. Con base caída, conectar o consultar falla en 5 s como mucho,
 * en vez de colgar al lector de `tradable` o a la escritura de velas.
 */
export function createPool(connectionString: string, logger: PoolLogger): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    max: POOL_MAX_CONNECTIONS,
    connectionTimeoutMillis: 5_000,
    query_timeout: 5_000,
    idleTimeoutMillis: 30_000,
    application_name: 'market-data',
  });
  // Sin este manejador, el corte de una conexión inactiva tumbaría el proceso.
  pool.on('error', (error) =>
    logger.error({ err: error }, 'error en una conexión inactiva de Postgres'),
  );
  return pool;
}
