# tests/audit/

Carpeta del Agente QA + Seguridad. Dos cosas, las dos de solo lectura sobre la base: la auditoría
del ranking (R3) y las señales de multicuentas (R8).

## Auditoría del ranking

Reconstruye el ranking desde el libro contable y lo compara con lo que muestra la API (criterio 6
del Go/No-Go).

- `reconstruct-ranking.ts`: reconstrucción propia, sin el código del Backend. Saldo desde
  `ledger_entries`, posiciones desde `fills`, valor de mercado al `bid` redondeado a centavos,
  retorno truncado hacia −∞ y desempate de D-25 (`docs/engine-rules.md` §7 y `GET /leaderboard`).
  También `ledgerMismatches`: cuentas cuyo saldo no es la suma de su libro.
- `leaderboard-audit.integration.test.ts`: la compara con el ranking en vivo y con la foto del día 2
  tomada con `snapshot-cutoff.ts`, en su base propia `coin_qa_audit`. Corre en el CI con
  `pnpm test`; en local, solo este archivo:

```bash
pnpm --filter @coin/qa exec vitest run audit/leaderboard-audit.integration.test.ts
```

Para staging y el evento: `pnpm audit:leaderboard`, de solo lectura, en el paso 5 de
`docs/qa/plan.md`.

## Señales de multicuentas

`signals.ts` busca los patrones de `docs/qa/reglamento-anti-trampa.md` §6 que se ven en las órdenes.
Una señal es un indicio, no una prueba: trae cuentas, órdenes y horas para una revisión manual.
**Ninguna se muestra a los participantes: solo la ve el equipo operador** (Gerente, 2026-12-13).

| Señal | Qué busca                        | Umbral provisional                                                                      |
| ----- | -------------------------------- | --------------------------------------------------------------------------------------- |
| S1    | Dos cuentas con órdenes opuestas | Mismo símbolo, 1 s o menos                                                              |
| S2    | Una cuenta copia a otra          | Mismo símbolo y lado, 60 s o menos después, 5 veces o más                               |
| S3    | Bot o abuso del mínimo           | 20 órdenes o más de 10 a 11 USD; o 30 seguidas con intervalos que varían menos del 10 % |
| S4    | Órdenes tras una caída del feed  | Ejecutadas 60 s o menos después de un rechazo `stale_price` del mismo símbolo           |

- Los umbrales (`PROVISIONAL_THRESHOLDS`) se ajustan con los datos del simulacro, que pasó a V1.0 (Gerente, 2026-12-17): en V0.1 siguen siendo provisionales. Hasta entonces, en
  un símbolo popular S1, S2 y S4 pueden marcar a cuentas que solo coinciden.
- La IP no es señal: casi todos usan el Wi-Fi de EAFIT (D-23). Las señales por dispositivo esperan a
  que el Backend registre `auth.login` en `audit_log`.
- `signals.test.ts` prueba la regularidad y el margen del mínimo, sin base.
- Verificado en local el 2026-12-18 sobre `main` en `3ec5b4b`: los 4 casos de integración y los 5
  sin base en verde. Siete reglas rotas a propósito, una a la vez, dan rojo: S1 sin lado contrario,
  con ventana estricta o sin filtro de competencia; S2 con ventana estricta; S3 sin el margen del
  mínimo o contando solo órdenes ejecutadas; S4 sin filtro de símbolo.
  `signals.integration.test.ts` opera por la API real en su base `coin_qa_signals`, con una cuenta
  inocente del otro lado de cada umbral.
