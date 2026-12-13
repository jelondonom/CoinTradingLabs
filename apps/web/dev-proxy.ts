import type { ProxyOptions } from 'vite';

// Proxy de Vite (`pnpm dev` y `vite preview`): el navegador habla con un solo origen, igual que con
// Caddy en staging y producción. Los puertos salen de las mismas variables que leen los servidores.

export type EnvSource = Readonly<Record<string, string | undefined>>;

export type DevPorts = { api: number; marketData: number };

const DEFAULT_PORTS: DevPorts = { api: 3000, marketData: 3001 };

/**
 * Puerto de una variable, con la misma regla que la API y market-data (`z.coerce.number().int()`,
 * de 1 a 65535). El entorno del proceso gana sobre el `.env`: así Playwright fija sus puertos aunque
 * exista un `.env`. Sin la variable en ninguno de los dos, vale `fallback`.
 */
function readPort(
  name: string,
  processEnv: EnvSource,
  fileEnv: EnvSource,
  fallback: number,
): number {
  const raw = processEnv[name] ?? fileEnv[name];
  if (raw === undefined) return fallback;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} debe ser un entero de 1 a 65535 (vale "${raw}").`);
  }
  return port;
}

/** Puertos de la API (`API_PORT`) y de market-data (`MARKET_DATA_PORT`); 3000 y 3001 por defecto. */
export function devPorts(processEnv: EnvSource, fileEnv: EnvSource): DevPorts {
  return {
    api: readPort('API_PORT', processEnv, fileEnv, DEFAULT_PORTS.api),
    marketData: readPort('MARKET_DATA_PORT', processEnv, fileEnv, DEFAULT_PORTS.marketData),
  };
}

export function devProxy({ api, marketData }: DevPorts): Record<string, ProxyOptions> {
  return {
    '/api': {
      target: `http://localhost:${api}`,
      rewrite: (path) => path.replace(/^\/api/, ''),
    },
    // REST de market-data (velas). Contrato v2, ADR-0004.
    '^/market/': {
      target: `http://localhost:${marketData}`,
      rewrite: (path) => path.replace(/^\/market/, ''),
    },
    '/ws/account': { target: `ws://localhost:${api}`, ws: true },
    '/ws/market': { target: `ws://localhost:${marketData}`, ws: true },
  };
}
