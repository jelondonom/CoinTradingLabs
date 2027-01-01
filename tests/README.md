# tests/

Carpeta del **Agente QA + Seguridad**. Paquete `@coin/qa` del monorepo. Ningún otro agente
escribe aquí sin avisar a QA; QA no escribe en `apps/` ni en `packages/`.

| Carpeta       | Contenido                                                | Herramienta         | Estado                                                                                                                                               |
| ------------- | -------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `properties/` | Invariantes contables del motor y orden por monto (D-09) | Vitest y fast-check | 26 propiedades, con las de stop loss y take profit (D-42)                                                                                            |
| `indicators/` | Fórmulas de control y valores de TA-Lib 0.8.4 (D-40)     | Vitest y fast-check | 50 pruebas a las fórmulas de control y 71 a los ocho indicadores de `apps/web` (`docs/qa/indicadores-referencia.md`)                                 |
| `load/`       | Escenarios de carga                                      | k6                  | `ws-market-500.js` corrido en local (PR #25); ráfagas de órdenes y de login corridas en local (DEF-005)                                              |
| `e2e/`        | Flujos completos en navegador, escritorio y móvil        | Playwright          | Los 7 pasos del flujo, casos del ticket, cambio de símbolo, reglas de pantalla y caída del feed (Q10, `pnpm e2e:q10`); ver `e2e/README.md`           |
| `security/`   | Autorización, validación de entradas y abuso             | Vitest y fast-check | Payloads v2, R17, sesión (PR #69), concurrencia y R5 del ranking                                                                                     |
| `protection/` | Stop loss y take profit (D-42) contra la API real        | Vitest              | La ruta y el disparo, sus 19 casos con `it.fails` hasta que la API lo tenga; ver `protection/README.md`                                              |
| `audit/`      | Consultas y scripts de auditoría del ranking y el libro  | SQL sobre Postgres  | Reconstrucción del ranking desde el libro, contra `GET /leaderboard` y la foto del día 2, también a mano (`audit:leaderboard`); señales S1 a S4 (R8) |

Los reportes viven en `docs/qa/`: plan de pruebas, defectos y reglamento anti-trampa.

## Comandos

```bash
pnpm --filter @coin/qa test
```

`pnpm test` en la raíz también corre este paquete.

## Convenciones

- Deterministas: semilla fija, sin reloj ni red. Dos excepciones: los `*.integration.test.ts`
  usan el Postgres local (`pnpm infra:up`) o el del CI, cada uno con su propia base; y el disparo de
  `protection/` usa además Redis y el reloj de verdad.
- Un defecto demostrado va en un caso `it.fails` con su ID (`DEF-001`). Pasa mientras el defecto
  existe y se pone en rojo cuando se corrige; ahí QA vuelve a probar y lo cierra.
- En los E2E, lo mismo se hace con una línea `test.fail(…)` dentro del caso, justo antes de lo que
  falla: si algo se rompe antes, el caso sale en rojo. Playwright lo marca con una `x` y lo cuenta
  como `passed`. Quien corrige el defecto borra solo esa línea (D-21).
- Las pruebas importan el código de `apps/` por ruta relativa (por ejemplo
  `../../apps/api/src/engine/`) y nunca lo modifican.
- El CI falla si un test queda omitido: un test que necesite Postgres no puede depender de nada
  que el CI no tenga.
