# Plan de QA — piloto y simulacro

Fecha: 2026-12-29 · Dueño: Agente QA + Seguridad · Aprobado por el Gerente el 2026-12-29.

**Objetivo:** que personas de verdad usen la plataforma antes del congreso y digan qué falla o qué no se
entiende. Solo se invita si pasó todo el [plan de staging](plan-staging.md).

| Ronda     | Fecha                      | Personas | Cómo                     |
| --------- | -------------------------- | -------- | ------------------------ |
| Piloto    | Sábado 23 de enero de 2027 | 10       | 45 minutos, con una guía |
| Simulacro | Sábado 30 de enero de 2027 | 20 a 30  | 2 horas, sin ayuda       |

Cada ronda tiene su propia competencia corta, para probar también las fotos del ranking. Si staging se
atrasa, todo se corre una semana. Si stop loss y take profit no están en `main` con la carga en verde el
20 de enero, el simulacro va sin ellos (D-42).

## Invitación

Invita el dueño (QA12), con dos mensajes en privado a cada persona (QA17):

1. **La invitación:** es una prueba privada y no oficial, con dinero ficticio, y al final se borran los datos.
   Dice la **hora de inicio**: antes de esa hora se puede entrar y mirar, pero no comprar.
2. **El código, solo, en un mensaje aparte.** Así se copia sin más texto.

Cada persona usa un apodo. En las 20 a 30 debe haber por lo menos 3 iPhone y 3 Android.

## Misión

1. Entrar con el código.
2. Comprar un símbolo, vender una parte y cerrar la posición.
3. Buscar su puesto en el ranking.
4. Recargar la página.
5. Pasar de Wi-Fi a datos.
6. Bloquear la pantalla 2 minutos y volver.

El día 30, además, el Arquitecto corta los precios 2 minutos, sin avisar. Si ya está en la web: poner un stop
loss y moverlo.

## Formulario

Uno por problema. La captura de pantalla se manda aparte, por WhatsApp.

1. ¿Cuál es tu apodo? (Nunca tu código)
2. ¿Qué nos cuentas? Algo falló · No entendí · Se ve mal · Tengo una idea
3. ¿En qué parte? Ingreso · Gráfica · Comprar o vender · Posiciones · Ranking · Otra
4. ¿Qué hacías y qué pasó?
5. ¿Qué esperabas que pasara?
6. ¿Pudiste seguir? Sí · Al recargar · No
7. ¿Con qué entraste? iPhone · Android · PC, y Wi-Fi · Datos
8. ¿A qué hora pasó, más o menos?

## Qué mide QA

- **Durante la ronda:** tiempo de las órdenes, errores del servidor, códigos buenos rechazados, quién termina
  la misión, órdenes rechazadas y por qué, reconexiones, CPU y memoria.
- **Al cerrar:** saldo contra libro, ranking y señales de multicuentas. Dos o tres voluntarios usan dos
  cuentas a propósito, para ajustar los umbrales de [`tests/audit/`](../../tests/audit/README.md).
- Los errores dentro del celular de cada persona solo se conocen por el formulario.

## "Listo para el congreso"

Se cumple todo. Si algo falla, se arregla y se repite la ronda.

- El plan de staging en verde.
- Ningún defecto Crítico ni Alto abierto, y cada hallazgo clasificado en 24 horas.
- El 95 % entra sin ayuda en 2 minutos y el 90 % termina la misión. Con 25 personas, fallan como máximo 1 y 2.
- Después del corte de precios, todos siguen sin recargar.
- En todas las cuentas, el saldo es la suma de su libro, y el ranking no tiene diferencias.
- p95 de las órdenes menor de 200 ms, 0 errores del servidor y ningún código bueno rechazado.
- El [reglamento](reglamento-anti-trampa.md) aprobado y el servidor de producción decidido. Los dos son del
  Gerente.

## Decisiones del Gerente

| N.º  | Fecha      | Decisión                                                                                                                                                  |
| ---- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| QA12 | 2026-12-29 | Las dos fechas. Invita el dueño                                                                                                                           |
| QA13 | 2026-12-29 | Las pruebas automáticas corren también en WebKit, el motor de Safari, antes del piloto. El Arquitecto lo suma al CI                                       |
| QA16 | 2026-12-31 | Antes del piloto se corrigen DEF-014 a DEF-021. Después: que el buscador entienda "google" o "gold", y un botón para ingresar en la "Cuenta" del invitado |
| QA17 | 2026-12-31 | El código va solo, en un mensaje aparte, y la invitación dice la hora de inicio                                                                           |
