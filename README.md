# COIN Trading Labs

Plataforma web de trading demo para el COIN Investment Challenge (COIN 12, EAFIT).

## Requisitos

- Node.js 24
- pnpm 12 (`npm install -g pnpm`)
- Docker Desktop, o Docker Engine con Compose

## Arranque

```bash
pnpm install
```

```bash
pnpm dev
```

`pnpm dev` levanta Postgres y Redis con Compose, compila `packages/shared`, aplica las migraciones
de la base, carga los datos de prueba y arranca las tres apps. Los datos de prueba son los 31
símbolos y tres cuentas para entrar: `DEMO1-AAAAA`, `DEMO2-BBBBB` y `DEMO3-CCCCC`. Se puede correr
las veces que quieras: no duplica nada.

| Servicio    | URL                          |
| ----------- | ---------------------------- |
| Web         | http://localhost:5173        |
| API         | http://localhost:3000/health |
| Market data | http://localhost:3001/health |

No hace falta un archivo `.env` en desarrollo. Para cambiar un valor, copia `.env.example` a `.env`.

### Precios simulados o reales

Sin `.env`, los precios son **simulados** (`FEED=mock`): funcionan sin internet y sirven para
probar. Para ver los precios reales de Binance:

1. En la raíz del repo (junto a este README), crea un archivo `.env` con esta línea. Si ya tienes
   un `.env`, cambia ahí `FEED=mock` por `FEED=live`.

   ```bash
   FEED=live
   ```

2. Detén `pnpm dev` (Ctrl+C) y vuelve a correrlo.

Con precios simulados, al arrancar sale el aviso `precios SIMULADOS: no hay proveedor real
conectado`. Con `FEED=live` ese aviso ya no sale. Hace falta internet y que Binance responda
desde tu red (Binance bloquea Estados Unidos). Producción usa siempre `FEED=live`.

## Comandos

| Comando           | Qué hace                                      |
| ----------------- | --------------------------------------------- |
| `pnpm dev`        | Infraestructura local y todas las apps        |
| `pnpm test`       | Tests de todo el monorepo                     |
| `pnpm lint`       | ESLint, Prettier y `tsc --noEmit`             |
| `pnpm build`      | Compila todo para producción                  |
| `pnpm format`     | Aplica Prettier                               |
| `pnpm infra:up`   | Solo Postgres y Redis                         |
| `pnpm infra:down` | Detiene Postgres y Redis (conserva los datos) |
| `pnpm db:setup`   | Solo migraciones y datos de prueba            |

## Estructura

- `apps/api/`: API REST, motor de trading y WebSocket privado de cuenta.
- `apps/market-data/`: ingesta de precios, velas y WebSocket público de mercado.
- `apps/web/`: aplicación React.
- `docs/web/`: bocetos y notas de interfaz.
- `packages/shared/`: tipos, esquemas Zod y contratos entre módulos.
- `infra/`: Compose y, más adelante, Caddy y los scripts de despliegue y respaldo.
- `docs/adr/`: decisiones de arquitectura.
- `tests/`: pruebas del Agente QA + Seguridad (propiedades, carga, flujo completo, seguridad y
  auditoría). Paquete `@coin/qa`.
- `docs/qa/`: plan de pruebas, defectos y reglamento anti-trampa. Agente QA + Seguridad.

## Estado V0

- Saldo inicial de 100.000 USD, apalancamiento 1:1, solo órdenes market.
- Catálogo de 31 símbolos: 10 cripto, 14 acciones y ETF, 6 materias primas y EURUSD.
- Precios reales de Binance con `FEED=live`, o simulados sin internet (ver "Precios simulados o
  reales").
- Los contratos están en `packages/shared` y sus convenciones en `docs/adr/0002-contratos-v0.md`.

## Convenciones

- camelCase en variables y funciones, PascalCase en tipos, kebab-case en archivos.
- Tests junto al archivo: `foo.ts` y `foo.test.ts`.
- Conventional Commits, ramas cortas y PR pequeños; `main` siempre desplegable.
- Toda variable de entorno se declara en `.env.example` y se valida con Zod al arrancar.
- No se cambia un contrato de `packages/shared` sin avisar a los agentes afectados.
