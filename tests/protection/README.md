# tests/protection/

Stop loss y take profit (D-42). La regla está en `docs/engine-rules.md` §13.

| Archivo                       | Qué prueba                                                                                                                                           | Necesita         |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `route.integration.test.ts`   | `PUT /positions/:id/protection`: el borde exacto con 2, 3 y 4 decimales, cualquier número del contrato y cambios a la vez desde dos instancias       | Postgres         |
| `trigger.integration.test.ts` | El disparo, de punta a punta: qué precio dispara, qué se vende y a qué precio, reinicios, carreras con el participante y 450 cuentas al mismo tiempo | Postgres y Redis |
| `api-process.ts`              | Arranca la API en su propio proceso y la corta de golpe                                                                                              | —                |
| `tick-feed.ts`                | Manda precios por Redis, por donde los manda market-data                                                                                             | —                |

Las propiedades del cálculo están en `tests/properties/protection.test.ts`; las del contrato y la
sesión, en `tests/security/`.

## Mientras la API no dispare

Los 19 casos del disparo van con `it.fails`. El primero que corre cruza una línea y espera 10 s: si nadie
vende, los 19 fallan ahí mismo, con «la API todavía no vende sola». El PR que trae el disparo cambia los 19
por `it` (D-21); no debe quedar ninguno.

## En local

```bash
pnpm --filter @coin/qa exec vitest run protection
```

Con `pnpm infra:up`, y con `pnpm dev` y el E2E apagados. Redis separa las llaves por número de base, pero no
los avisos de precio: dos entornos en el mismo Redis se mezclan los precios, y uno podría disparar las líneas
del otro. Si otro programa manda precios, `trigger.integration.test.ts` se detiene y lo dice. Para usar otro
Redis: `TRIGGER_REDIS_URL`.
