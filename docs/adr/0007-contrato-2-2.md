# ADR-0007: Contrato 2.2

- Estado: aceptada
- Fecha: 2026-12-24
- Decisión del Gerente: propuesta de Datos de Mercado aprobada el 2026-12-23

## Contexto

La lista de Seguimiento muestra, de los 31 símbolos, el cambio, el máximo, el mínimo y el volumen de
24 h, y una mini-gráfica. Con el contrato 2.1, la web tendría que pedir las velas símbolo por
símbolo: 31 peticiones por persona.

## Decisión

**Solo agrega.** Un archivo nuevo, `market-summary.ts`; nada existente cambia. `CONTRACT_VERSION`
sigue en 2, porque solo sube con un cambio incompatible (ADR-0002).

**`GET /market/summary`.** La sirve `market-data` (ruta interna `/summary`), sin parámetros ni
sesión. Responde
`{ ts, symbols: [{ symbol, open24h, high24h, low24h, volumeUsd24h, closes }] }`:

- `ts`: momento del cálculo.
- `symbols`: uno por símbolo, sin repetir. Un símbolo sin velas no viene; la lista puede ir vacía.
- Todo sale de las velas de 15 min, las mismas de la gráfica: desde la de hace 24 h hasta la vela en
  curso. Si al historial le faltan velas, solo cuentan las que hay.
- `open24h`: apertura de la vela más vieja. El cambio de 24 h no viaja: la web lo calcula contra el
  precio en vivo, para que se mueva con él.
- `high24h` y `low24h` contienen a `open24h` y a todos los `closes`.
- `volumeUsd24h`: aproximado, suma de volumen × cierre de cada vela. La web lo muestra con "≈".
- `closes`: cierres para la mini-gráfica, del más viejo al más nuevo. Hasta 97: 96 velas en 24 h y
  la vela en curso (`MARKET_SUMMARY_MAX_CLOSES`).

## Consecuencias

- Ninguna app deja de compilar.
- Datos de Mercado publica la ruta en su PR 3 y la calcula como mucho cada 10 s. Hasta entonces
  responde 404.
- Frontend Terminal la pide al entrar, cada 60 s y al reconectar (G10).
- Nada cambia en el WebSocket ni en Caddy: `/market/*` ya llega a `market-data`.
