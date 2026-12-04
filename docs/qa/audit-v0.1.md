# Auditoría de dependencias — V0.1

- Responsable: Agente QA + Seguridad. Primera medición el 2026-11-21 sobre `main` en `7986425`.
  Vuelta a medir el 2026-11-22 sobre `main` en `de42884`, después del override de `effect`
  (PR #30), y el 2026-12-03 sobre `main` en `5ae0594`.
- Comandos: `pnpm audit --json` (todas las dependencias) y `pnpm audit --prod` (solo las que se
  instalan en producción).
- Documentos hermanos: [`plan.md`](plan.md) (riesgo R15) y [`defectos.md`](defectos.md).

## Resumen al 2026-12-03

| Alcance                          | Críticas | Altas | Moderadas | Bajas |
| -------------------------------- | -------- | ----- | --------- | ----- |
| Todo el monorepo                 | 1        | 1     | 2         | 0     |
| Producción (`pnpm audit --prod`) | 0        | 0     | 0         | 0     |

**La casilla "`pnpm audit` sin vulnerabilidades altas" del checklist ya no se cumple** y queda
desmarcada hasta el override de D-30. Las cuatro alertas son de desarrollo: ninguna llega a lo que
se instala en producción. No cambió el lockfile: cambiaron los avisos. `cross-spawn` (crítica) no
salía el 2026-11-25, salió el 2026-12-02, y su alerta alta salió por primera vez el 2026-12-03.

## Alertas abiertas

### `cross-spawn` — crítica y alta

| Campo             | Valor                                                                                                                                                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Avisos            | [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) (crítica): inyección de comandos en Windows al lanzar archivos `.bat`. [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh) (alta, nueva el 2026-12-03): inyección de argumentos en Windows con barras antes de una comilla |
| Versión instalada | 7.0.6                                                                                                                                                                                                                                                                                                                    |
| Versión corregida | ≥ 7.1.0 (las dos), publicada el 2026-11-28 (`pnpm view cross-spawn time`; ya hay 7.1.2)                                                                                                                                                                                                                                  |
| Rutas             | 17: 15 por `eslint` (por ejemplo `eslint-config-prettier > eslint > cross-spawn`) y 2 por `prisma` (`apps/api > prisma > @prisma/dev > foreground-child > cross-spawn`)                                                                                                                                                  |
| Tipo              | Desarrollo: lo usan `pnpm lint` y la CLI de Prisma                                                                                                                                                                                                                                                                       |
| ¿Explotable aquí? | Poco probable: los comandos y sus argumentos los escribe el equipo, no un participante. El equipo sí trabaja en Windows                                                                                                                                                                                                  |
| Dueño             | Arquitecto (D-30)                                                                                                                                                                                                                                                                                                        |
| Cómo se cierra    | D-30: un override que cubra las dos rutas (Prisma y ESLint), aplicado cuando la 7.1.0 cumpla dos semanas (2026-12-12). La misma versión cierra las dos alertas. Se verifica con `pnpm audit` sin críticas ni altas                                                                                                       |

### `minimatch` — dos moderadas

| Campo             | Valor                                                                                                                                                                                                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Avisos            | [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249): denegación de servicio con patrones glob que se multiplican. [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4): `minimatch.escape()` no escapa exactamente la entrada |
| Versión instalada | 10.2.6                                                                                                                                                                                                                                                                 |
| Versión corregida | ≥ 11.0.8 cierra las dos (la primera se cierra desde 11.0.1)                                                                                                                                                                                                            |
| Ruta              | `typescript-eslint` 8.72.2 `> @typescript-eslint/typescript-estree > minimatch` (7 rutas, todas desde la raíz)                                                                                                                                                         |
| Tipo              | Desarrollo: solo lo usa `pnpm lint`                                                                                                                                                                                                                                    |
| ¿Explotable aquí? | No: los patrones glob salen de la configuración del linter, que escribe el equipo                                                                                                                                                                                      |
| Dueño             | Arquitecto (dependencias de desarrollo de la raíz)                                                                                                                                                                                                                     |
| Recomendación     | Actualizar `typescript-eslint` a una versión cuyo `@typescript-eslint/typescript-estree` pida `minimatch` ≥ 11.0.8 [SIN VERIFICAR qué versión es]                                                                                                                      |

## Alertas cerradas

### `effect` — alta (cerrada el 2026-11-22)

- Aviso [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw): ReDoS en la
  expresión regular que compila `Schema.TemplateLiteral`. Llegaba con `effect` 3.20.0 por la CLI de
  Prisma (`apps/api > prisma > @prisma/config > effect`), solo en desarrollo.
- Cómo se cerró: el Arquitecto agregó en `pnpm-workspace.yaml` el override
  `'@prisma/config>effect': ~3.22.1` (PR #30, `69a25cd`). Prisma todavía no publicaba una versión
  con la corrección.
- Verificación de QA sobre `main` en `de42884`: `pnpm audit` ya no muestra la alerta,
  `pnpm why effect -r` da `effect@3.22.5` y `pnpm test` pasa. El Backend revisó además
  `prisma validate` y `prisma generate`.
- Si el lockfile cambia la versión de `effect`, hay que volver a correr `prisma validate` (está
  anotado junto al override).

### `picomatch` — alta (dejó de aparecer)

`picomatch` (GHSA-fc5q-39xc-vjpf), reportada por QA el 2026-11-18 por la ruta
`apps/web > @tailwindcss/vite > vite`, ya no sale en `pnpm audit`. Sin embargo, no cambió ninguna
dependencia: `picomatch@4.0.7` sigue en `pnpm-lock.yaml`. Lo que cambió fue el aviso, que dejó de
marcar esa versión. Por eso D-15 (actualizar `vite`) no constaba como hecha cuando se midió.

## Cómo repetir la medición

```bash
pnpm audit                   # resumen de todo el monorepo
pnpm audit --prod            # solo dependencias de producción
pnpm audit --json            # detalle: avisos, versiones y rutas
pnpm why effect -r           # de dónde viene un paquete
```

`pnpm audit` sale con código 1 si encuentra cualquier alerta, aunque sea moderada. Cuando el override
de D-30 deje 0 críticas y 0 altas, el CI puede correr `pnpm audit --audit-level high` para que una
alerta alta nueva lo ponga en rojo (pedido al Arquitecto en `plan.md` §6). Los avisos cambian sin
tocar el lockfile: cada medición se cita con su fecha y su commit.
