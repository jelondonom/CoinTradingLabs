/**
 * El p95 de cada ruta medido en el servidor (QA10): sale del `responseTime` que la API y market-data
 * escriben en su log al terminar cada petición. No incluye a Caddy ni el viaje por internet.
 *
 *   node tests/load/server-times.ts <archivo>
 *
 * El archivo es la salida de `compose.sh logs --no-log-prefix --since <hora> api market-data`, con
 * `LOG_LEVEL=info`. Sale con 1 si una ruta con límite pasa de 200 ms, o si no hay ninguna.
 */
import { readFileSync } from 'node:fs';

const LIMIT_MS = 200;
/** Las rutas del criterio, como las ven los servidores: Caddy les quita `/api` y `/market`. */
const LIMITED = new Set(['POST /orders', 'GET /leaderboard', 'GET /candles', 'GET /summary']);

export type RouteTimes = { route: string; count: number; errors: number; p95: number };

type LogLine = {
  pid?: number;
  hostname?: string;
  reqId?: string;
  req?: { method: string; url: string };
  res?: { statusCode: number };
  responseTime?: number;
};

/** El menor valor que no supera el 5 % de los demás. */
export function p95(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? NaN;
}

function parse(line: string): LogLine | null {
  try {
    return JSON.parse(line) as LogLine;
  } catch {
    // Prisma, Node y Docker también escriben líneas que no son JSON.
    return null;
  }
}

/**
 * Tiempos por ruta, de más a menos peticiones. Un rechazo (4xx o 5xx) se cuenta aparte: responde más
 * rápido que el trabajo de verdad y bajaría el p95.
 */
export function routeTimes(log: string): RouteTimes[] {
  const pending = new Map<string, string>();
  const routes = new Map<string, { times: number[]; errors: number }>();
  for (const line of log.split('\n')) {
    const entry = parse(line);
    if (!entry?.reqId) continue;
    // Cada servicio numera sus peticiones desde 1: el contenedor las distingue.
    const id = `${entry.hostname}:${entry.pid}:${entry.reqId}`;
    if (entry.req) {
      pending.set(id, `${entry.req.method} ${entry.req.url.split('?')[0]}`);
    } else if (entry.res && entry.responseTime !== undefined) {
      const route = pending.get(id);
      // Su comienzo quedó antes del archivo.
      if (!route) continue;
      pending.delete(id);
      const seen = routes.get(route) ?? { times: [], errors: 0 };
      if (entry.res.statusCode >= 400) seen.errors += 1;
      else seen.times.push(entry.responseTime);
      routes.set(route, seen);
    }
  }
  return [...routes]
    .map(([route, { times, errors }]) => ({ route, count: times.length, errors, p95: p95(times) }))
    .sort((a, b) => b.count - a.count);
}

/** Las rutas con límite que no lo cumplen. `null` si no se midió ninguna. */
export function overLimit(routes: readonly RouteTimes[]): string[] | null {
  const measured = routes.filter(({ route, count }) => LIMITED.has(route) && count > 0);
  if (measured.length === 0) return null;
  return measured.filter((route) => !(route.p95 < LIMIT_MS)).map(({ route }) => route);
}

if (import.meta.main) {
  const path = process.argv[2];
  if (!path) throw new Error('Falta el archivo con los logs.');
  const routes = routeTimes(readFileSync(path, 'utf8'));
  for (const { route, count, errors, p95: time } of routes) {
    const limit = LIMITED.has(route) ? ` (límite: ${LIMIT_MS})` : '';
    console.log(
      `${route}: ${count} respuestas, p95 ${time.toFixed(1)} ms${limit}, ${errors} errores`,
    );
  }
  const slow = overLimit(routes);
  if (slow === null) {
    console.error(
      'No hay ninguna ruta con límite en el archivo: ¿LOG_LEVEL=info y la hora correcta?',
    );
    process.exitCode = 1;
  } else if (slow.length > 0) {
    console.error(`Pasan de ${LIMIT_MS} ms: ${slow.join(', ')}`);
    process.exitCode = 1;
  } else {
    console.log('Pasa.');
  }
}
