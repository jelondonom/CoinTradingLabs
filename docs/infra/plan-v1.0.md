# Plan de ejecución del Arquitecto — V1.0

Fecha: 2026-12-23 · Dueño: Agente Arquitecto + DevOps · Fase: interfaz (D-38, D-39).

| Paso | Qué                             | Depende de                                     | Estado                |
| ---- | ------------------------------- | ---------------------------------------------- | --------------------- |
| V1   | Propiedad de la web y división  | Nada                                           | Hecho (#131)          |
| V2   | Regresión visual con Playwright | Tokens y componentes base de Diseño UI en main | Aprobado, sin activar |
| V3   | Contrato 2.2 (ADR-0007)         | Nada                                           | Hecho                 |
| V4   | Contrato 2.3, SL/TP (ADR-0008)  | Nada                                           | Hecho                 |
| V5   | Staging, 7 al 14 de enero       | La guía P9, que hace el dueño del 4 al 6       | Aprobado              |
| V6   | E2E con el motor de Safari      | Nada                                           | Aprobado              |
| V7   | Alerta por feed de precios      | La salud por feed, de Datos                    | Hecho                 |

Staging y el simulacro vuelven a esta versión (D-42): son el paso V5. Telegram y el ruleset de `main`
siguen para la siguiente (D-38); el plan de esos dos está en `docs/infra/plan-v0.1.md`.

## V2 — Regresión visual (plan aprobado por el Gerente, 2026-12-23)

- **Cuándo se activa:** cuando los tokens y los componentes base de Diseño UI estén en `main`. Antes,
  el rediseño rompería las capturas a diario.
- **Objetivo:** que un cambio visual no buscado se vea en el PR.
- **Costo:** 0 USD en un repo público y ninguna dependencia nueva: `toHaveScreenshot` viene en
  `@playwright/test` 1.65.2, ya instalado.
- **Capturas:** ingreso, terminal, ticket, posiciones y ranking, a 360×740 y 1280×800, en tema claro
  y oscuro: 20 en total.
- **Reparto:** QA escribe las pruebas en `tests/visual/`; el Arquitecto, un trabajo aparte en
  `.github/workflows/ci.yml`. No cambian los nombres "Lint, test y build" ni "E2E (Playwright)".
- **Para que no falle al azar:**
  - respuestas de la API y del WebSocket simuladas en el navegador, sin base ni feed;
  - reloj fijo y animaciones apagadas;
  - imagen Docker de Playwright con la misma versión del paquete: Windows y Linux dibujan distinto
    las letras.
- **Capturas base:** salen del CI, nunca de un PC. Si un cambio es buscado, su autor sube las nuevas
  en el mismo PR y el Gerente las aprueba al revisarlo.
- **Bloqueo:** al principio informa sin bloquear. Pasa a bloquear tras 10 corridas seguidas en verde.
- **Prueba de cierre:** cambiar un color a propósito y ver el trabajo en rojo.

## V5 — Staging, 7 al 14 de enero de 2027 (plan aprobado por el Gerente, 2026-12-29)

- **Objetivo:** `https://cointradinglabs-staging.duckdns.org` igual a producción y sin tocarse desde el
  14, para las pruebas de QA del 18 al 20 (`docs/qa/plan-staging.md`). Costo: 0 USD.
- **Antes del 7:**
  - Arquitecto, antes del 6: `deploy.sh` completo, con precios simulados, en una máquina Arm de GitHub,
    gratis en repos públicos (ST1). El servidor es Arm y ahí nunca se ha probado.
  - Dueño, del 4 al 6: `docs/infra/p9-guia-gerente.md`, partes A, B, C, E y G.1.
- **En el servidor,** por SSH desde el PC del dueño y con su OK de ese día (S1). Los días los confirma el
  dueño (ST2):

  | Día | Qué                                                                             | Listo cuando                                                                                                |
  | --- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
  | 7   | Docker, swap de 4 GB, firewall, carpetas y secretos, creados ahí sin mostrarlos | La prueba de Binance repite 5 líneas bien                                                                   |
  | 8   | Primer despliegue                                                               | Certificado válido, IP real en el registro, precio fresco de BTCUSD y XAUUSD, y las 3 conexiones sin caídas |
  | 12  | Otro despliegue, volver atrás, restaurar un respaldo y reiniciar la máquina     | Todo vuelve solo; respaldos y alertas programados                                                           |
  | 13  | Corte de Binance de 2 minutos (prueba 7 de QA y simulacro) y plan B del ingreso | Los precios vuelven solos; plan B en 5 minutos o menos                                                      |
  | 14  | Último despliegue, con `main` en verde, y el runbook corregido con lo aprendido | QA recibe dirección, commit y comandos                                                                      |

- **Las 3 conexiones a Binance:** spot (`/stream`), precios de futuros (`/public/stream`) y velas de
  futuros (`/market/stream`). Se ven en el registro de market-data ("mercado conectado"), sin caídas en 10
  minutos.
- **Después:** del 15 al 17, margen. Si el stop loss y el take profit entran a `main` antes del 14, van en
  el último despliegue; si entran después, el 21 (D-42). El 22 ya no se despliega nada: el 23 es el piloto.
- **Fuera de estas fechas:** copia externa (parte F de la guía), Telegram y protección de `main`.
- **Riesgos:**
  - Oracle sin máquinas libres ("Out of capacity"): se reintenta cada día. Si el 14 no hay, se avisa al
    Gerente y todo se corre una semana.
  - Oracle puede quitar una máquina quieta 7 días (CPU, red y memoria bajo 20 % a la vez). Se mide el 8; si
    pasa, se rehace con la guía y `deploy.sh`.
  - Si 4 GB no alcanzan, la máquina sube a 8 GB y sigue gratis (el tope es 12).
  - La rotación borra también los respaldos manuales a los 3 días. El respaldo limpio de QA va en otra
    carpeta.

## V6 — E2E con el motor de Safari (QA13; plan aprobado por el Gerente, 2026-12-29)

- **Objetivo:** que cada PR corra las mismas pruebas E2E en WebKit, el motor de Safari, en verde antes del
  piloto del 23 de enero. Costo: 0 USD y ninguna dependencia nueva.
- **Cómo:** un trabajo aparte en `.github/workflows/ci.yml`, "E2E en Safari (WebKit)", en paralelo. Los
  nombres "Lint, test y build" y "E2E (Playwright)" no cambian. Tamaños: iPhone (375×667) y Mac (1280×800).
- **Reparto:** el Arquitecto, el trabajo y `tests/e2e/playwright.webkit.config.ts` (WK1); QA, los casos y sus
  ajustes.
- **Bloqueo (WK2):** al principio informa sin bloquear. Pasa a bloquear tras 10 corridas seguidas en verde.
- **Límite:** no es el Safari exacto del iPhone. El piloto lleva al menos 3 iPhone.

## V7 — Alerta por feed de precios (ST3, aprobada por el Gerente, 2026-12-29)

- **Problema:** con un solo precio vivo, `/market/health` dice `"feed":"up"`. Si caen solo los futuros (20 de
  los 31 símbolos), no sale ninguna alerta.
- **Reparto:** Datos informa cada feed por separado en `/market/health`; el Arquitecto lo suma a
  `infra/scripts/alert-check.sh`.
- **Despliegue (G7, Gerente, 2026-12-30):** si market-data queda `degraded`, `deploy.sh` avisa y sigue. Solo
  vuelve atrás si falla la API o si market-data no responde.
- **Fecha:** antes de las pruebas de QA del 18 de enero. El corte de red de la prueba 7 debe verse en la
  alerta (hasta junio de 2027, en el registro del servidor: D-35).
