import { createHash } from 'node:crypto';
import type { TradingDeps } from '../deps.js';
import { verifyToken, type TokenClaims } from './token.js';

export type Session = { claims: TokenClaims; tokenHash: string };

/** Huella del token para la lista negra y los sockets abiertos: el token en claro nunca se guarda. */
export function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Sesión del valor de la cookie `coin_session` (D-04), o `null` si falta, no es válida, venció o
 * se revocó con logout. La usan las rutas REST y el WS de cuenta, para que las dos decidan igual.
 */
export async function readSession(
  token: string | undefined,
  deps: Pick<TradingDeps, 'tokenSecret' | 'now' | 'rateLimits'>,
): Promise<Session | null> {
  const claims = token ? verifyToken(token, deps.tokenSecret, deps.now()) : null;
  if (!token || !claims) return null;
  const hash = tokenHash(token);
  if (await deps.rateLimits.isSessionRevoked(hash)) return null;
  return { claims, tokenHash: hash };
}
