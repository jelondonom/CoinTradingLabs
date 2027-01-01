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

### A mano: staging y antes de premiar

`audit-leaderboard.ts` hace la misma comparación contra un servidor, sin escribir en la base: abre una
transacción de solo lectura. Dice cuántas cuentas revisó y cada diferencia, y sale con 1 si hay alguna. No
muestra nombres ni códigos.

- **Un corte** (`two_day`, `thirty_day`): la foto entera, con los precios que quedaron en `audit_log`. Es la
  de antes de premiar (D-19).
- **En vivo** (`live`): lo que ve cada cuenta del archivo de códigos: el top 50 y su puesto. Solo con cuentas
  de prueba, porque inicia sesión con ellas, y sin nadie operando.

En el servidor lo corre el Arquitecto con el OK del Gerente. Va dentro de la imagen de las migraciones, que
trae el repo entero, así que ninguna clave sale de ahí:

```sh
/srv/coin/bin/compose.sh run --rm -w /repo/tests migrate \
  ../node_modules/.bin/tsx audit/audit-leaderboard.ts --competition <id> --cutoff two_day

/srv/coin/bin/compose.sh run --rm -w /repo/tests -v /srv/coin/private:/private:ro \
  -e REDIS_URL=redis://redis:6379 -e API_URL=http://api:3000 migrate \
  ../node_modules/.bin/tsx audit/audit-leaderboard.ts --competition <id> --cutoff live \
  --codes /private/carga.codes.csv
```

En local, con `DATABASE_URL` (y en vivo, `REDIS_URL` y `API_URL`) definidas:
`pnpm --filter @coin/qa audit:leaderboard --competition <id> --cutoff two_day`.

`audit-leaderboard.integration.test.ts` le pone daños a propósito, en su base `coin_qa_audit_cli`: un
centavo, un puesto o un retorno de más, una cuenta que falta o que sobra, un saldo sin su libro, un corte
movido y una respuesta mala de la API.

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

- Las cuatro miran solo las órdenes que envió una persona. Los cierres por stop loss y take profit (D-42) no
  cuentan: si el precio cruza una línea popular, muchas cuentas venden a la vez sin ponerse de acuerdo.
  `automaticCloses` los da aparte, por símbolo y por línea.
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
