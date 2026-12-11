import { readFileSync, readdirSync } from 'node:fs';
import pg from 'pg';

/**
 * Bases de Postgres desechables para los tests de integración de market-data (D-28: ayudante
 * propio, no el de `apps/api`). Solo para tests: el build excluye `src/testing/`. Los nombres
 * empiezan por `coin_md_test_`: nunca tocan las bases `coin_api_test*` del Backend.
 */
const ADMIN_URL =
  process.env.TEST_DATABASE_ADMIN_URL ?? 'postgresql://coin:coin@localhost:5432/coin';
/** Migraciones del Backend (`apps/api/prisma/migrations`), aplicadas en orden. */
const MIGRATIONS = new URL('../../../api/prisma/migrations/', import.meta.url);

/**
 * Recrea la base `name` con todas las migraciones. Devuelve su URL, o `null` si no hay Postgres.
 * En el CI siempre hay Postgres (`ci.yml`) y ningún test puede quedar saltado.
 */
export async function prepareTestDatabase(name: string): Promise<string | null> {
  // El nombre va dentro de SQL sin parámetros (DROP/CREATE DATABASE no los admiten).
  if (!/^coin_md_test_[a-z0-9_]+$/.test(name)) throw new Error(`Nombre de base inválido: ${name}`);

  const admin = new pg.Client({ connectionString: ADMIN_URL, connectionTimeoutMillis: 1500 });
  try {
    await admin.connect();
  } catch {
    return null;
  }
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }

  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  try {
    const folders = readdirSync(MIGRATIONS, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const folder of folders) {
      await client.query(readFileSync(new URL(`${folder}/migration.sql`, MIGRATIONS), 'utf8'));
    }
  } finally {
    await client.end();
  }
  return url.href;
}
