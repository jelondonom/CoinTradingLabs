# Plan de ejecución del Arquitecto — V1.0

Fecha: 2026-12-23 · Dueño: Agente Arquitecto + DevOps · Fase: interfaz (D-38, D-39).

| Paso | Qué                             | Depende de                                     | Estado                |
| ---- | ------------------------------- | ---------------------------------------------- | --------------------- |
| V1   | Propiedad de la web y división  | Nada                                           | Hecho (#131)          |
| V2   | Regresión visual con Playwright | Tokens y componentes base de Diseño UI en main | Aprobado, sin activar |
| V3   | Contrato 2.2 (ADR-0007)         | Nada                                           | Hecho                 |
| V4   | Contrato 2.3, SL/TP (ADR-0008)  | Nada                                           | Hecho                 |

Staging y el simulacro vuelven a esta versión (D-42); Telegram y el ruleset de `main` siguen para la
siguiente (D-38). Su plan está en `docs/infra/plan-v0.1.md`.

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
