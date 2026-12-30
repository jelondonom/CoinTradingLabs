/**
 * A dónde apunta la carga y con qué cuentas entra. Lo usan los escenarios de k6, que leen
 * TypeScript sin compilar; por eso no importa nada.
 *
 * En local cada escenario recibe su URL. En staging basta con el dominio, en `STAGING_HOST`: las rutas
 * son las de Caddy (`infra/Caddyfile`).
 */
export type LoadEnv = Readonly<Record<string, string | undefined>>;

const PATHS = { API_URL: '/api', MARKET_URL: '/market', WS_URL: '/ws/market' } as const;

const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/[a-z/]*)?$/i;
/** Un dominio cuyo nombre dice que es de staging: así una errata no lleva la carga a producción. */
const STAGING = /^([a-z0-9-]+\.)*([a-z0-9]+-)*staging(-[a-z0-9]+)*(\.[a-z0-9-]+)+$/i;

export function isStaging(env: LoadEnv): boolean {
  return Boolean(env.STAGING_HOST);
}

/** La URL de `name`. Falla si no es local ni el dominio de staging: nunca producción ni terceros. */
export function targetUrl(env: LoadEnv, name: keyof typeof PATHS): string {
  const { STAGING_HOST: host, [name]: url } = env;
  if (host) {
    if (url) throw new Error(`Usa ${name} o STAGING_HOST, no los dos.`);
    if (!STAGING.test(host)) {
      throw new Error(`STAGING_HOST debe ser el dominio de staging, sin https://, no ${host}.`);
    }
    return `${name === 'WS_URL' ? 'wss' : 'https'}://${host}${PATHS[name]}`;
  }
  if (!url || !LOCAL.test(url)) {
    throw new Error(`${name} debe ser local, no ${url}. Para staging, usa STAGING_HOST.`);
  }
  return url;
}

/**
 * El límite de 200 ms. En staging no se pone aquí: k6 mide también el viaje por internet, y el
 * criterio es el tiempo del servidor (QA10). Ese lo saca `server-times.ts` de los logs.
 */
export function p95Limit(env: LoadEnv): string[] {
  return isStaging(env) ? [] : ['p(95)<200'];
}

/**
 * Los códigos, en el orden del archivo. Sirve el de `setup-load.ts` (`index,code`) y el de
 * `accounts:import` (`fullName,displayName,code`): la columna se busca por su nombre.
 */
export function readCodes(csv: string): string[] {
  const [header = [], ...rows] = csv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line !== '')
    .map((line) => line.split(','));
  const column = header.indexOf('code');
  if (column < 0) throw new Error('El archivo de códigos no tiene la columna `code`.');
  if (rows.length === 0) throw new Error('El archivo de códigos no tiene cuentas.');
  return rows.map((row, i) => {
    const code = row[column];
    // Un nombre con comas correría las columnas, y la prueba mandaría otra cosa como código.
    if (row.length !== header.length || !code) {
      throw new Error(`Archivo de códigos: la fila ${i + 1} no tiene las columnas de la cabecera.`);
    }
    return code;
  });
}

/** Código con el formato de uno real, que no existe. */
export function inventedCode(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 10; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}
