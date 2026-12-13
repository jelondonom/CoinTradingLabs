# tests/audit/

Carpeta del Agente QA + Seguridad. Reconstruye el ranking desde el libro contable y lo compara con
lo que muestra la API (R3, criterio 6 del Go/No-Go).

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
