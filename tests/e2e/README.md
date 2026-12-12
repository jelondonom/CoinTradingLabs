# tests/e2e/

E2E con Playwright del flujo del participante (paso 6 de QA, D-30). Se corre en local y en staging,
**no en el CI** (Gerente, 2026-12-12). Chromium, a 360×740 (`mobile`) y 1280×800 (`desktop`),
con los nombres de `docs/qa/data-testid.md`.

## Qué prueba

| Archivo          | Casos                                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `flow.spec.ts`   | Pasos 1 a 6 del flujo: entrar, gráfica y precio en vivo, comprar por monto, P&L vivo, cerrar y cuadrar con `GET /account` |
|                  | Un código que no existe da `login-error` con `unauthorized`                                                               |
| `ticket.spec.ts` | Monto bajo el mínimo: bloqueado en el ticket, rechazado por el servidor (`below_minimum`) y visible en el historial       |
|                  | Venta parcial: la posición queda abierta y más pequeña                                                                    |
|                  | Invitado: gráfica y precio en vivo, `no-session`, botones deshabilitados y `ticket-login` lleva al ingreso                |

El paso 7 (ranking) entra con la tarea 9 del Backend. La caída del feed (Q10) queda para después.

- **Cómo encuentran las pruebas cada elemento:** con los `data-testid` de
  [`docs/qa/data-testid.md`](../../docs/qa/data-testid.md): reglas, nombres por pantalla y el flujo
  paso a paso. El alcance está en `docs/qa/plan.md` (riesgo R14 y paso 6).
- **Tamaños de pantalla:** los dos en Chromium; el celular es táctil. WebKit en celular se suma en la
  fase 2.

## Cómo correrlo

Una vez por máquina, baja Chromium (unos 150 MB, fuera del repo):

```bash
pnpm --filter @coin/qa exec playwright install chromium
```

Con Postgres y Redis arriba (`pnpm infra:up`):

```bash
pnpm --filter @coin/qa e2e
```

El `globalSetup` arma un entorno propio y lo borra al terminar, aunque una prueba falle:

1. `prepare-e2e.ts`: base `coin_qa_e2e`, una cuenta sintética por proyecto y por caso
   ("QA E2E mobile-flow", sin datos personales), 2 horas de velas de BTCUSD y Redis `/8` vacío.
   Los códigos van a `coin-qa-e2e.codes.csv`, ignorado por git (G6).
2. La API en el puerto 3100, market-data en el 3101 con `FEED=mock` y semilla fija, y la web con
   Vite en el 5273. No choca con `pnpm dev` (3000, 3001 y 5173).
3. `cleanup-e2e.ts`: borra la base, vacía Redis `/8` y borra los códigos.

Si una corrida se corta a la fuerza, limpia a mano:

```bash
pnpm --filter @coin/api exec tsx ../../tests/e2e/cleanup-e2e.ts
```

**Requisito:** el proxy de Vite (`apps/web/vite.config.ts`) lee los puertos de `API_PORT` y
`MARKET_DATA_PORT` (P1 del Gerente, 2026-12-12; lo cambia el Frontend). Sin ese cambio, la web
hablaría con la API y market-data de `pnpm dev` (3000 y 3001), así que el `globalSetup` se
detiene antes de arrancar nada.

Las trazas y capturas de una prueba que falla quedan en la carpeta temporal del sistema
(`coin-qa-e2e-results`), fuera del repo.
