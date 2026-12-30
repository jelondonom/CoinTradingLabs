# Plan de QA — pruebas en staging

Fecha: 2026-12-29 · Dueño: Agente QA + Seguridad · Aprobado por el Gerente el 2026-12-29.

**Objetivo:** medir en el servidor de verdad lo que ya pasa en local, antes de invitar a nadie. Van del
**18 al 20 de enero de 2027** (D-42), con el 21 y el 22 de margen. Son unas 5 h 40 repartidas en tres
días; los tiempos son estimados.

**Antes de empezar:** el servidor y el dominio (`cointradinglabs-staging.duckdns.org`) listos con la
[guía P9](../infra/p9-guia-gerente.md), el despliegue del Arquitecto hecho y staging prendido 24 horas
seguidas.

## Pruebas

| N.º | Qué                                                                                                                               | Tiempo | Pasa si                                                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------- |
| 0   | Arranque: certificado, salud, precios, la IP real en el registro y un recorrido en PC y en celular                                | 30 min | Todo responde                                                              |
| 1   | Crear 450 cuentas de prueba y tomar un respaldo limpio                                                                            | 10 min | Quedan las 450                                                             |
| 2   | Ráfaga de ingreso: 450 cuentas en 60 s desde una sola IP, del 10 al 20 % con un código malo antes. Dos veces                      | 10 min | Ningún código bueno recibe 429                                             |
| 3   | Ráfaga de órdenes con las 450 cuentas. Dos veces                                                                                  | 15 min | p95 menor de 200 ms y saldos exactos. Cierra [DEF-005](defectos.md)        |
| 4   | Velas, ranking y resumen de mercado con 450 PC. Dos veces                                                                         | 15 min | p95 menor de 200 ms                                                        |
| 5   | 500 conectados durante 2 horas, con la 3 y la 4 en la mitad                                                                       | 2 h 15 | Sin errores                                                                |
| 6   | Auditoría del ranking contra el libro contable                                                                                    | 10 min | 0 diferencias                                                              |
| 7   | Corte de red real de 2 minutos. Dos veces                                                                                         | 30 min | La web avisa, vuelve sola y no pierde velas                                |
| 8   | Restaurar un respaldo que ya trae los datos de la carga                                                                           | 30 min | En todas las cuentas, el saldo es la suma de su libro                      |
| 9   | Ataque de ingresos y plan B ([runbook](../runbook.md), sección 6)                                                                 | 40 min | De la alerta a que un dispositivo nuevo vuelva a entrar, 5 minutos o menos |
| 10  | 450 stop loss que se disparan juntos: la misma línea en las 450 cuentas, cerca del precio. Solo si SL/TP ya está en `main` (D-42) | 15 min | Una sola venta por cuenta y saldos exactos                                 |

El primer día van de la 0 a la 4 y la 10; el segundo, la 5 y la 6; el tercero, de la 7 a la 9.

## Reglas

- **Si falla la 2, la 3 o la 4,** QA para y avisa antes de las 2 horas de la 5: no tiene sentido medir más.
- **La 9 va de última:** gasta los intentos de ingreso de la IP por 15 minutos.
- **Lo del servidor lo corre el Arquitecto,** por SSH desde el PC del Gerente y con su OK, como dice la
  respuesta S1 en [`docs/infra/plan-v0.1.md`](../infra/plan-v0.1.md).
- **Nada contra producción ni contra terceros.** Las pruebas se niegan a correr contra otro dominio.
- **Solo cuentas sintéticas.** Los códigos van en `*.codes.csv`, fuera del repo, y se borran al final.
- Se mide sin nadie más usando staging. Se anota commit, hora, equipo y valores.
- Al terminar se vuelve al respaldo limpio y queda un informe en esta carpeta.

## Decisiones del Gerente (2026-12-29)

| N.º  | Decisión                                                                                                                                 |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| QA10 | Los 200 ms se miden en el servidor. Se anota aparte lo que ve el usuario, que suma el viaje por internet hasta la región (`sa-bogota-1`) |
| QA11 | Antes del 15 de enero, dos PR: la carga lista para staging, con el dominio en una variable, y la auditoría del ranking a mano            |
