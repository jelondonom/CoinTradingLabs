# Go/No-Go de V0.1 — borrador

- **Estado:** borrador del 2026-12-12, sobre `main` en `b4d1c0e`; al día el 2026-12-17 (`e0859c8`)
  con el cierre de DEF-007 y la salida del simulacro; el 2026-12-18 (`3ec5b4b`) con DEF-005 en local. Lo pidió el Gerente para ver lo ya medido y lo
  que falta. La decisión final sale después de las pruebas en staging (paso 7 de `plan.md`).
- **Responsable:** Agente QA + Seguridad. Decide el Gerente.
- **Regla:** cada criterio se marca con evidencia que QA midió o volvió a probar. Lo que midió otro
  agente y QA todavía no repitió lleva [SIN VERIFICAR POR QA].

## Veredicto provisional: No-Go

Hoy no se cumple ningún criterio completo. Faltan staging (D-34, P9 del Arquitecto), la carga en
staging, la recuperación del feed y la auditoría del ranking en staging.

## Criterios (`plan.md` §5)

| #   | Criterio                                                                                      | Estado     | Evidencia hoy                                                                                                                                                                                                                                                                                                                                   | Falta                                                                                                                                                              |
| --- | --------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | 500 usuarios simulados 2 horas sin errores                                                    | Parcial    | Local: 500 conexiones WS de mercado, 1.000/1.000 sesiones y 0 errores, conexión en 11 ms p95 (`k6-ws-local.md`)                                                                                                                                                                                                                                 | Las 2 horas en staging (paso 5)                                                                                                                                    |
| 2   | Confirmación de orden en menos de 200 ms (p95) con carga                                      | Parcial    | Local, 450 cuentas, con el arreglo de DEF-005 (PR #116): p95 de 14,4 y 16,9 ms en dos corridas del 2026-12-18, 0 respuestas inesperadas y la base cuadra (`k6-rafagas-local.md`). Antes: 2,56 s                                                                                                                                                 | Medir en staging (2 vCPU / 4 GB, D-34) y cerrar DEF-005                                                                                                            |
| 3   | Cero defectos Críticos o Altos abiertos                                                       | No cumple  | DEF-005 (Alta) por confirmar en staging: en local cumple desde el 2026-12-18. DEF-001, DEF-006 y DEF-007 cerrados con nueva prueba (`defectos.md`)                                                                                                                                                                                              | Cerrar DEF-005 con la corrida de staging                                                                                                                           |
| 4   | Restauración de respaldo verificada                                                           | Parcial    | Prueba local del Arquitecto del 2026-12-05: respaldo, volumen borrado, restauración que cuadra y reconciliación que frena un saldo alterado (`checklist-v0.md`) [SIN VERIFICAR POR QA]                                                                                                                                                          | QA la repite en staging, con cuentas de la prueba de carga                                                                                                         |
| 5   | Recuperación tras caída del feed verificada                                                   | Sin probar | Los nombres para leerla están acordados (Q10 en `data-testid.md`). Casos del runbook reproducidos en local por el Arquitecto [SIN VERIFICAR POR QA]                                                                                                                                                                                             | E2E de Q10 (WS caído y proveedor sin precios), corte real de red en staging y el arreglo de DEF-008 (Media: un intento de conexión colgado demora 5 min la vuelta) |
| 6   | Auditoría del ranking sin diferencias                                                         | Parcial    | En local, 2026-12-13: la reconstrucción propia desde el libro (`tests/audit/`) es igual a `GET /leaderboard` en vivo (60 cuentas, empates de D-25) y a la foto del día 2 tomada con `snapshot-cutoff.ts`. E2E paso 7 en verde en local (2026-12-13): la fila propia, "Tu puesto" y `me` coinciden, y los cortes sin foto no muestran lista (B1) | Correrla en staging y antes de cada premiación con `pnpm audit:leaderboard` (paso 5)                                                                               |
| 8   | Ráfaga de apertura: 450 logins desde una IP, 10–20 % de errores, ningún código válido con 429 | Parcial    | Local, 2026-12-12: 450/450 válidos sin 429 y los 79 códigos inventados con 401; p95 de 14,3 ms (`k6-rafagas-local.md`)                                                                                                                                                                                                                          | Repetirla en staging, detrás de Caddy                                                                                                                              |
| 9   | Ráfaga hostil: de la alerta del 50 % al reingreso de dispositivos nuevos en 5 min o menos     | Parcial    | Prueba local del Arquitecto: plan B en 8 s (`runbook.md`) [SIN VERIFICAR POR QA]                                                                                                                                                                                                                                                                | QA la corre en staging                                                                                                                                             |

El criterio 7, el simulacro con usuarios reales, salió de V0.1 y pasa a V1.0 (Gerente, 2026-12-17).
Los demás conservan su número.

## Riesgos P0 (`plan.md` §3)

| Riesgo                                  | Estado                                                                                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| R1 Dinero creado por redondeo           | Cerrado: DEF-001 y 23 propiedades en verde (`tests/properties/`)                                                                         |
| R2 Saldo distinto del libro             | Motor y concurrencia en verde; `verify-orders.ts` cuadra 450 cuentas después de cada ráfaga. Falta la reconciliación en staging          |
| R3 Ranking distinto del reconstruido    | Sin diferencias en local (criterio 6); falta staging                                                                                     |
| R4 Órdenes a precio obsoleto            | DEF-002 cerrado; la caída del feed sigue sin probar (criterio 5)                                                                         |
| R5 Una cuenta lee datos de otra         | REST, WS de cuenta y `GET /leaderboard` en verde (2026-12-13). DEF-007 (Baja, `Cache-Control`) cerrado el 2026-12-17                     |
| R6 Órdenes duplicadas                   | Cubierto: 7 casos de concurrencia con dos instancias (paso 3) y 0 respuestas distintas en 893 reintentos bajo carga                      |
| R7 Caída con 500 usuarios               | Abierto: criterios 1 y 2                                                                                                                 |
| R8 Multicuentas                         | Reglamento en borrador; señales S1–S4 en `tests/audit/` con umbrales provisionales (el simulacro pasó a V1.0); faltan las de dispositivo |
| R17 Bloqueo del login por IP compartida | Cerrado en local (D-23); falta la ráfaga en staging (criterio 8)                                                                         |

## Otras casillas de QA

- E2E con Playwright: casilla marcada el 2026-12-13. Los 7 pasos, invitado, monto mínimo y venta
  parcial en verde a 360×740 y 1280×800. Falta la caída del feed (criterio 5).
- `pnpm audit`: 0 críticas y 0 altas el 2026-12-12 con el override de D-30 (`audit-v0.1.md`).
  Queda una baja de desarrollo.

## Orden propuesto para cerrar

1. Staging (P9 del Arquitecto, D-34).
2. En staging: ráfagas de órdenes y de login (criterios 2, 3 y 8), 500 usuarios 2 horas (criterio 1),
   restauración (criterio 4), caída del feed (criterio 5) y plan B (criterio 9).
3. Auditoría del ranking (criterio 6).
4. Este reporte en su versión final.
