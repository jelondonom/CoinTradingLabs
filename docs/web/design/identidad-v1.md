# Identidad visual — V1.0

Fecha: 2026-12-23 · Decisiones: D-38, D-39 y respuestas del Gerente a la tarea 2 · Dueño: Diseño UI.

Esta guía fija color, logo, letra, espacio y piezas. Se ve funcionando en
[`docs/web/bocetos/identidad-v1.html`](../bocetos/identidad-v1.html): ábrela en el navegador, sin
instalar nada. El orden de la pantalla lo define el boceto de la terminal,
[`docs/web/bocetos/terminal-v2.html`](../bocetos/terminal-v2.html), que el dueño del proyecto aprobó el
2026-12-26. Los valores están en `apps/web/src/index.css`; el logo, los íconos y las piezas, en
`apps/web/src/components/ui/`.

Con `pnpm --filter @coin/web dev`, todas las piezas se ven en
`http://localhost:5173/src/components/ui/muestra.html`. Esa página no llega a producción.

## La idea

Una terminal oscura y densa, con **un color para cada significado**:

| Color          | Qué dice                                             |
| -------------- | ---------------------------------------------------- |
| Naranja        | Esto es COIN, aquí estás y estas son tus líneas      |
| Verde y rojo   | El precio sube o baja. Siempre con flecha y signo    |
| Azul claro     | Aquí está el teclado (foco)                          |
| Amarillo       | Atención: un aviso o un error, con ícono y texto     |
| Los otros seis | Líneas de indicadores, siempre con su nombre y valor |

## Qué tomamos de la referencia y qué no

Las capturas del dueño del proyecto no están en el repo, porque son de un tercero. Esto es lo que
pidió, con nuestras palabras, y cómo queda en lo nuestro.

| Pedido                                 | Cómo queda aquí                                                                                                                       | Lo construye                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| R1 Todo crece igual con el zoom        | Medidas en `rem`; en `px` solo las líneas de 1 px y el trazo de la gráfica. La gráfica ocupa lo que sobra al abrir o cerrar el panel  | Frontend Terminal                                 |
| R2 Logo grande arriba a la izquierda   | Logo propio de 34 px de alto en escritorio y 30 px en celular                                                                         | Diseño UI (dibujo), Frontend Terminal (lugar)     |
| R3 Máximo y mínimo visibles escritos   | Número en `--text` unido a la vela por una línea de 20 px. Se pone del lado donde haya espacio                                        | Gráficas                                          |
| R4 Paneles de cualquier alto           | Divisor con agarradera, más un botón de ampliar que deja el panel solo                                                                | Gráficas                                          |
| R5 Cada indicador con su eje Y         | Un panel, un eje, a la derecha. Si dos comparten panel, el segundo eje va a la izquierda                                              | Gráficas                                          |
| R6 Ojo, engranaje y X                  | En cada fila de la leyenda. “Indicadores N” pliega y despliega la lista. En celular salen al abrirla; en un panel, al tocar el nombre | Gráficas                                          |
| R7 Barra derecha con íconos y pestañas | Carril de 52 px con un ícono por pestaña y panel de 320 px. En celular es la barra de abajo, con ícono y nombre                       | Frontend Terminal                                 |
| R8 Seguimiento                         | Categorías arriba. Cada fila: símbolo, nombre, mini-gráfica de 24 h, precio y cambio                                                  | Frontend Terminal; los datos, Datos de Mercado    |
| R9 Árbol de objetos                    | Grupos “Gráfica principal”, “Dibujos” y “Panel N”. Su ojo es el mismo de la leyenda                                                   | Gráficas (contenido), Frontend Terminal (pestaña) |

No tomamos su nombre, logo, textos, íconos, ilustraciones ni colores: ningún valor de esta guía es
igual a uno suyo. Tampoco sus barras en celular, que se cortan a 360 px. No entran ahora el libro de
órdenes, las alertas, el editor de scripts ni los mapas de liquidez.

## Color

El número entre paréntesis es el contraste más bajo sobre los tres fondos; en los indicadores, sobre
`--surface`. El texto pide 4,5 y los bordes, líneas e íconos piden 3. Ninguna variable que ya existía
cambia de nombre. En el código, cada una tiene su clase: `bg-brand`, `text-brand-text`, `border-line`.

**Los valores van siempre como `#rrggbb`.** A `--accent`, `--line`, `--up` y `--down` la gráfica les agrega
la transparencia al final: `#93bbfb` pasa a `#93bbfb55`. Con otro formato pinta un color equivocado y el
navegador no da ningún error; por eso lo vigila `index.css.test.ts`. En esos cuatro tampoco sirve uno que
se pueda acortar, como `#3355ff`: al compilar queda en `#35f`.

### Fondos y texto

| Variable    | Uso                                 | Oscuro            | Claro             | Frente a V0.1    |
| ----------- | ----------------------------------- | ----------------- | ----------------- | ---------------- |
| `--bg`      | Fondo de la página                  | `#090c11`         | `#f4f5f7`         | cambia en oscuro |
| `--surface` | Paneles, gráfica, menús y diálogos  | `#10141b`         | `#ffffff`         | cambia en oscuro |
| `--raised`  | Fila u opción elegida, y al pasar   | `#1b212b`         | `#eaedf1`         | cambia en oscuro |
| `--line`    | Separa paneles; no bordea controles | `#2a313d`         | `#d5d9e0`         | cambia en oscuro |
| `--control` | Borde de campos y botones           | `#707a8a` (3,72)  | `#7a8391` (3,26)  | igual            |
| `--text`    | Texto principal y cifras            | `#e8ebf0` (13,52) | `#14181f` (15,15) | igual            |
| `--muted`   | Texto secundario y ejes             | `#9aa4b2` (6,41)  | `#566070` (5,41)  | igual            |

### Marca, precio y avisos

| Variable       | Uso                                        | Oscuro           | Claro            | Frente a V0.1    |
| -------------- | ------------------------------------------ | ---------------- | ---------------- | ---------------- |
| `--brand`      | Logo, botón principal y marca de selección | `#ff9020` (7,13) | `#d86702` (3,05) | nueva            |
| `--brand-text` | Naranja para texto                         | `#ff9020` (7,13) | `#aa4d0a` (4,73) | nueva            |
| `--on-brand`   | Texto encima del naranja                   | `#10141b` (8,13) | `#10141b` (5,15) | nueva            |
| `--up`         | Sube, ganancia, Comprar                    | `#3ddc97` (9,14) | `#00644c` (6,10) | cambia           |
| `--down`       | Baja, pérdida, Vender                      | `#f65b72` (5,12) | `#9e0412` (7,21) | cambia           |
| `--accent`     | Foco del teclado y línea de precio         | `#93bbfb` (8,26) | `#0844b0` (7,25) | cambia           |
| `--warn-bg`    | Fondo de un aviso                          | `#3a2e0a`        | `#fdf0d5`        | cambia en oscuro |
| `--warn-text`  | Texto de un aviso                          | `#f4dc8c` (9,81) | `#7a4b00` (6,56) | cambia en oscuro |

`--on-brand` no estaba en el plan. Hace falta porque el texto blanco sobre el naranja no se lee: da
2,26 en oscuro y 3,58 en claro.

El botón de un aviso (“Reintentar”) va sobre `--warn-bg`. Ahí su borde da 3,07 en oscuro y 3,39 en
claro, con poco margen sobre el 3 que se pide: `index.css.test.ts` lo vigila.

En claro, el verde y el rojo son más oscuros que en V0.1. El naranja ocupa el tono medio, y la forma de
separarlos es bajarlos a ellos. Además se leen mejor a pleno sol.

### Dónde va el naranja

- **Sí:** la C del logo, el botón principal que no compra ni vende (“Entrar”), y la marca de
  selección: una línea de 2 o 3 px en la pestaña activa, la fila elegida y tu puesto en el ranking.
- **En la gráfica,** solo las líneas de stop loss y take profit: son tu posición, y nada más ahí es naranja.
- **Nunca:** velas, ganancias y pérdidas, Comprar, Vender, avisos, errores ni líneas de indicadores.
- En el tema claro, `--brand-text` no se pone junto a cifras: con el rojo solo se separa 11,3.

### Indicadores

| Variable    | Oscuro            | Claro             | Tono     |
| ----------- | ----------------- | ----------------- | -------- |
| `--chart-1` | `#0a9dc4` (5,82)  | `#008fb5` (3,75)  | Cian     |
| `--chart-2` | `#f5e424` (14,06) | `#866200` (5,58)  | Amarillo |
| `--chart-3` | `#a243d3` (3,76)  | `#7d0ad4` (7,32)  | Violeta  |
| `--chart-4` | `#fa86f8` (8,63)  | `#ec02a4` (4,10)  | Rosa     |
| `--chart-5` | `#1464ff` (3,77)  | `#485ffb` (4,87)  | Azul     |
| `--chart-6` | `#e3e7ec` (14,85) | `#1e242d` (15,60) | Neutro   |

- Se asignan en orden: el primer indicador usa el 1, el segundo el 2. Si se quita uno, los demás
  conservan su color.
- Son para líneas de 1,5 a 2 px, no para rellenar áreas ni para texto.
- El color nunca va solo: cada línea lleva su nombre y su valor en la leyenda, y su etiqueta en el
  eje.
- El histograma del MACD usa `--up` y `--down` al 75 %.

### Qué tan distintos son

Distancia entre colores: visión normal / la peor entre no ver bien el rojo o el verde / no ver bien
el azul. Con 15 se distinguen de un vistazo. Con 8 alcanza para daltonismo, y con 6 también si hay
nombre y valor al lado.

| Se comparan                              | Oscuro             | Claro              |
| ---------------------------------------- | ------------------ | ------------------ |
| Verde y rojo                             | 35,6 / 10,5 / 38,9 | 25,4 / 8,2 / 26,9  |
| Naranja y rojo                           | 15,5 / 11,8 / 8,9  | 21,0 / 20,1 / 17,3 |
| Naranja y verde                          | 26,3 / 11,0 / 31,3 | 29,4 / 13,0 / 33,4 |
| Naranja contra dibujos y cursor          | 19,9 / 16,7 / 18,8 | 24,5 / 16,3 / 27,3 |
| Indicadores contra verde, rojo y naranja | 18,6 / 12,0 / 7,8  | 15,2 / 7,1 / 6,6   |
| Los seis indicadores entre sí            | 18,5 / 7,0 / 6,6   | 15,1 / 6,7 / 6,2   |

Con los colores de V0.1, verde y rojo daban 7,9 en oscuro y 6,5 en claro para quien no ve bien el rojo
o el verde. Los nuevos mejoran a 10,5 y 8,2.

## Logo

La C es una moneda abierta y la I es una vela. En espacios pequeños queda el símbolo: la vela cierra
la moneda. Son dibujos propios en SVG y no dependen de ninguna fuente.

- Solo la C es naranja; lo demás va en `--text`.
- Alrededor queda libre, como mínimo, el ancho de la vela.
- Alto mínimo: 20 px el logo y 16 px el símbolo.
- No se estira, no lleva sombra ni degradado, y no va sobre una foto.
- “Trading Labs” va al lado, en la letra del sistema. En celular va solo el logo.
- No es un logo oficial del congreso ni de EAFIT (D-07).

En el código son `<Logo full className="h-8.5" />` en escritorio, `<Logo className="h-7.5" />` en
celular y `<LogoMark />` para el símbolo. Quien lo monta pone el alto, y el ancho sale solo.

## Letra

La del sistema, sin descargar nada. Dos pesos: 400 y 600. Toda cifra lleva `tabular-nums`, para que
no baile al cambiar.

| Tamaño             | Clase       | Uso                                                           |
| ------------------ | ----------- | ------------------------------------------------------------- |
| 0,6875 rem (11 px) | `text-11`   | Ejes, horas y etiquetas de la gráfica                         |
| 0,75 rem (12 px)   | `text-xs`   | Texto secundario, leyendas y cambios en %                     |
| 0,8125 rem (13 px) | `text-13`   | Texto base en escritorio                                      |
| 0,875 rem (14 px)  | `text-sm`   | Texto base en celular y títulos de panel                      |
| 1 rem (16 px)      | `text-base` | Campos (con menos, el iPhone hace zoom solo) y símbolo activo |
| 1,25 rem (20 px)   | `text-xl`   | Último precio y títulos de pantalla                           |
| 1,75 rem (28 px)   | `text-28`   | Patrimonio                                                    |

Cada clase trae su interlineado, en múltiplos de 4 px. `text-lg` y `text-2xl` no son de esta escala:
salen al rehacer cada pantalla.

## Espacio, esquinas y alturas

- **Espacio:** múltiplos de 4 px. 8 dentro de una fila (`gap-2`), 12 en los bordes de un panel
  (`p-3`), 32 entre secciones (`mt-8`).
- **Esquinas:** 4 px en botones y campos (`rounded-control`), 8 px en menús y diálogos
  (`rounded-overlay`). Los paneles no se redondean ni flotan: se separan con una línea `--line` de
  1 px.
- **Alturas:** solo estas. La V0.1 usaba siete, de 32 a 56 px.

| Control                                    | Escritorio | Celular |
| ------------------------------------------ | ---------- | ------- |
| Ícono dentro de una fila                   | 24 px      | 44 px   |
| Pestaña, temporalidad e ícono de una barra | 32 px      | 44 px   |
| Opción de un menú                          | 32 px      | 44 px   |
| Botón y campo                              | 36 px      | 44 px   |
| Comprar y Vender (llevan el precio)        | 48 px      | 48 px   |
| Ícono del carril de la derecha             | 48 px      | no está |

## Íconos

Son dibujos propios en una cuadrícula de 20, con trazo de 1,5 y puntas rectas, como el corte de la C.
Se ponen con `<Icon name="eye" />`, toman el color del texto y miden 14, 16, 18, 20 o 22 px (`size`).

El ícono es solo dibujo. Un botón que no tiene más que un ícono lleva su nombre para el lector de
pantalla y al pasar el cursor.

| Dónde                       | Nombres                                                                                               |
| --------------------------- | ----------------------------------------------------------------------------------------------------- |
| Leyenda y paneles           | `eye` (visible), `eye-off` (oculto), `settings`, `close`, `expand`, `shrink`, `indicators`, `candles` |
| Barra lateral de escritorio | `watchlist` (Seguimiento), `objects`, `ranking`, `panel-hide`, `panel-show`                           |
| Barra de abajo, en celular  | `candles` (Terminal), `watchlist`, `ranking`, `account`                                               |
| Lista de símbolos           | `star` y `star-filled` (favorito)                                                                     |
| Dibujo                      | `cursor`, `trend`, `horizontal`, `rectangle`, `fibonacci`, `lock`, `trash`, `broom`                   |
| Generales                   | `search`, `chevron-down`, `plus`, `sun`, `moon`, `warning`, `info`, `check`                           |

Reemplazan los caracteres que hacían de ícono en V0.1 (⚠, ⓘ, ✓, ✕ y ▾). ▲ y ▼ siguen como texto,
pegados a la cifra.

Para borrar dibujos hay dos: `trash` borra el elegido y `broom`, todos los de la gráfica. En el boceto solo
está la papelera, y borra todos. Se separaron porque la barra lleva los dos botones (`drawing-delete` y
`drawings-clear`), y con dos papeleras iguales un error los borraría todos.

## Estados

| Estado        | Cómo se ve                                                                                     |
| ------------- | ---------------------------------------------------------------------------------------------- |
| Al pasar      | El relleno se aclara un 14 % hacia blanco. Sin relleno, el fondo pasa a `--raised`             |
| Foco          | Borde de 2 px en `--accent`, a 2 px del control. Nunca se quita                                |
| Deshabilitado | Fondo `--raised`, texto `--muted` y borde punteado. Sin transparencia: se tiene que poder leer |
| Cargando      | Anillo y verbo (“Enviando”). El botón no cambia de ancho ni acepta otro toque                  |
| Error         | Borde de 2 px en `--warn-text`, ícono y una frase que dice qué pasó                            |
| Elegido       | Línea en `--brand`, de 2 px en las pestañas y 3 px en lo demás, y `aria-pressed`               |

Al pasar se aclara, no se oscurece: oscurecido, el botón naranja del tema claro bajaba a 4,12. En las
pestañas y en el carril de la derecha el fondo no cambia: solo el texto o el ícono, a `--text`.

Una opción de menú deshabilitada no lleva fondo ni borde: basta el texto en `--muted` y el motivo a la
derecha (“Máximo 3”). Con la caja punteada, varias seguidas se verían más que las elegidas.

**El texto de ejemplo de un campo vacío va en `--muted`.** Si nadie le pone color, Tailwind usa el del
texto a la mitad, y en claro da 3,37 sobre `--surface`: no llega a 4,5.

**Un error no va en rojo, y un “todo bien” no va en verde.** Verde y rojo son solo para el precio, las
ganancias, Comprar y Vender. Las pantallas de V0.1 que aún lo hacen cambian al rehacerlas.

## Piezas

Están en `components/ui/` y todas se ven en la muestra. Los textos los pone, con `t()`, la pantalla que
las usa.

| Pieza                                        | Para qué                                                               |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| `<Button variant="brand">`                   | La acción principal que no compra ni vende: “Entrar”. Una por pantalla |
| `<Button>`                                   | Las demás acciones: “Cancelar”                                         |
| `<Button variant="buy">` y `"sell"`          | Comprar y Vender, con el precio en `detail`                            |
| `<Button variant="option">`                  | Uno de varios valores, como los montos rápidos                         |
| `<Button variant="plain">`                   | Sin borde, para barras de herramientas y enlaces                       |
| `<IconButton icon="eye" label="Ver SMA 20">` | Solo ícono, con su nombre. `size="row"` en una fila o en la leyenda    |
| `<Tooltip text="…">`                         | El nombre de un botón sin texto. `IconButton` ya lo trae               |
| `<Field label="Monto">`                      | Campo, con `icon`, `unit`, `help`, `error` y botones en la misma línea |
| `<Tabs label="Corte">` con `<Tab>`           | Pestañas y temporalidades. Cada una lleva `aria-pressed`               |
| `<Toolbar variant="rail" groups={…}>`        | Barra de íconos: `rail`, `vertical` y `horizontal`                     |
| `<Panel title="Ranking">`                    | Panel con título, `actions`, `tabs` y `footer`. Solo baja el contenido |
| `<Notice variant="error">`                   | Lo que dice un panel: `loading`, `empty` o `error`, con su `action`    |
| `<Menu label="Indicadores" anchor={button}>` | Lista pegada al botón que la abre, con `search` si lleva buscador      |
| `<MenuOption detail="En la gráfica">`        | Una opción, con su `description` y un `detail` a la derecha            |
| `<Dialog title="Ajustes de SMA 20">`         | Ventana que pide algo antes de seguir, con `actions` y `error` al pie  |

- **Cargando:** `loading` y `loadingText` (“Enviando”) van juntos. El botón aparta desde el principio el
  ancho de ese texto, y conserva el foco.
- **Tooltip:** solo repite el nombre del botón. Con el dedo no aparece, así que nunca lleva algo que no
  esté en otra parte. En una barra vertical va al lado, con `tooltipSide`.
- **Dónde no va un tooltip:** dentro de un contenedor con `transform`, `filter` o `backdrop-filter`, porque
  sale lejos de su botón. Una leyenda sobre la gráfica lleva fondo translúcido, sin desenfoque.
- **Favorito:** `IconButton` con `star` o `star-filled`, y `aria-pressed`. El nombre es el mismo en los
  dos (“Favorito: BTCUSD”). Llena va en `--text`, sin naranja ni amarillo: esos ya dicen otra cosa.
- **Ojo:** el nombre tampoco cambia (“Ver SMA 20”). Con `aria-pressed`, el indicador se ve.
- **Botón de ícono deshabilitado:** conserva el foco. El que borra un dibujo se apaga justo al usarlo, y
  quien va con el teclado no pierde el lugar.
- **Error de un campo:** dice qué pasó y cómo se arregla. Ocupa el lugar de la ayuda.
- **Pestañas:** a cada una se llega con Tab. El texto es uno solo, con la cantidad incluida (“Posiciones
  4”). Al elegir otra, las demás no se mueven.
- **Barras:** `rail` es el carril de la derecha; `vertical`, la barra de dibujo en escritorio, y
  `horizontal`, la de celular. Tab entra una sola vez, al elegido; adentro se va con las flechas, Inicio y
  Fin. Adentro solo van botones de ícono: una lista desplegable usa las mismas flechas.
- **Panel:** `screen` si en celular ocupa toda la pantalla (título de 20 px), `hideTitle` si las pestañas ya
  dicen qué es, y `focusable` si adentro no hay ningún botón, como en el ranking: sin eso, en Safari no se
  puede bajar con el teclado.
- **Aviso de un panel:** si la carga falla y hay datos de antes, el error va encima y los datos siguen a la
  vista. “Reintentar” muestra la carga en el mismo botón.
- **Menú y diálogo:** están abiertos mientras están en la página: `{open && <Menu …>}`. Esc, la X y un
  toque afuera llaman a `onClose`, y la pantalla los quita. El botón que los abre lleva `aria-expanded`
  y al cerrar recupera el foco. En Safari, solo si se abrió con el teclado: con el dedo o el ratón,
  Safari no les da el foco a los botones.
- **Dónde salen:** en celular los dos son una hoja pegada abajo, con título y X, y la página se oscurece
  detrás. En escritorio, el menú sale a 6 px de su botón, del lado con más espacio, y el diálogo al
  centro.
- **Foco al abrir:** en un menú, el buscador o la primera opción; en un diálogo, lo que diga
  `initialFocus` o, si falta, la ventana misma. Con el dedo, siempre la ventana: un campo sacaría el
  teclado.
- **Opciones de un menú:** se recorren con Tab o con ↓ y ↑. La elegida lleva `aria-pressed`. La
  deshabilitada conserva el foco y dice por qué en `detail`. La pantalla decide si al elegir se cierra.
- **Diálogo que envía algo:** el botón lleva `loading`. Si falla, `error` sale encima de los botones y la
  ventana sigue abierta. Si lo que está mal es un campo, el error va en el campo.
- **Probar una pantalla que abre uno:** con `mountWithDialogs` (`components/ui/fake-dialog.ts`) en vez de
  `mount`.
- **`className`** es para el lugar (`w-full`, `flex-1`). El color, el alto y los estados los pone la
  pieza.

## Reglas de la gráfica

- **Etiqueta de valor en el eje:** fondo `--raised`, texto `--text` y un borde de 3 px con el color
  de la línea. La del último precio va rellena con `--up` o `--down` y el texto en `--surface`.
- **No sirve la etiqueta automática de Lightweight Charts.** Elige sola blanco o negro, y da 3,15
  sobre `--down` en oscuro, 3,16 y 3,75 sobre `--chart-1`, y 4,10 sobre `--chart-4` en claro. Se
  dibuja con `priceAxisPaneViews()`: `priceAxisViews()` no deja poner el borde de 3 px.
- **Paneles:** la librería ya trae `enableResize`, `separatorColor`, `separatorHoverColor` y
  `setHeight()`. En celular, la zona para arrastrar el divisor mide 44 px aunque se vea más delgada.
- **Leyenda:** con fondo, para que se lea encima de las velas. En celular empieza plegada en
  “Indicadores N”.
- **En celular,** los paneles de indicadores y la barra de dibujo salen solo con la gráfica ampliada. En un
  panel, el ojo, el engranaje y la X aparecen al tocar el nombre del indicador.
- **Oculto:** ojo tachado y nombre en `--muted`, igual en la leyenda y en el árbol.
- **Cambio de 0,00 %:** en `--muted` y sin flecha.
- **Logo de TradingView:** la librería lo pone abajo a la izquierda del último panel, con 35 × 19 px.
  No se quita ni se tapa.

## Líneas de stop loss y take profit

Salen de la decisión D-42 y las construye Gráficas. Se ven, con todos sus momentos, en
[`docs/web/bocetos/lineas-sl-tp-v1.html`](../bocetos/lineas-sl-tp-v1.html). Es la propuesta del 2027-01-01:
se construye cuando el dueño del proyecto apruebe el boceto.

| Parte                 | Guardada                                                  | Sin guardar                         |
| --------------------- | --------------------------------------------------------- | ----------------------------------- |
| Línea                 | `--brand`, 2 px, continua, de lado a lado                 | `--brand`, 2 px, a rayas de 8 y 4   |
| Precio, en el eje     | Fondo `--brand`, texto `--on-brand` en 600, 18 px de alto | Igual, con el precio nuevo          |
| Nombre, en la gráfica | Fondo `--surface`, texto `--text` en 600, 22 px de alto   | Fondo `--brand`, texto `--on-brand` |

- **El mismo naranja para las dos.** Verde y rojo ya dicen ganancia y pérdida, y un stop loss más arriba del
  precio de compra protege ganancia. Se distinguen por el nombre completo, nunca “SL” ni “TP”, y por el lado:
  el stop loss va debajo del precio y el take profit, encima.
- **El nombre** va pegado al eje y del lado de afuera: debajo del stop loss y encima del take profit. Así,
  entre la línea y el precio no tapa nada. Las flechas de mover salen solo donde se puede mover.
- **Dónde se agarra:** en escritorio, del nombre o de cualquier punto de la línea, con 6 px de margen arriba y
  abajo. Con el dedo, solo del nombre, en una zona de 44 px, y con la gráfica ampliada.
- **Al arrastrar,** la guardada sigue en su lugar, continua, de 1 px y sin etiquetas: la que vale es siempre
  la continua. El nombre crece a dos renglones, “Stop loss 97.200,00” y “Precio actual (bid) 101.351,20”. Va
  encima de la línea y, con el dedo, a su izquierda, donde la mano no lo tapa. Si arriba no cabe, va debajo.
- **Qué precio toma:** de 50 en 50, de 20 en 20, de 0,005 en 0,005: 1, 2 o 5 por una potencia de diez, el paso
  más pequeño que avance al menos un píxel. Se detiene un paso antes del bid y de la otra línea. El precio
  exacto se escribe en Posiciones; es también el camino de quien no puede arrastrar.
- **Al soltar,** un recuadro pregunta “¿Mover el stop loss de BTCUSD?”. Dice de qué precio a cuál, el bid, el
  resultado estimado (línea menos precio de entrada, por la cantidad) con flecha y signo, y “Si el bid baja
  hasta ahí, se vende toda la posición al precio de ese momento”; en el take profit, “Si el bid sube”. Los
  botones son “Cancelar” y “Mover”, que es `brand`.
- **Dónde va el recuadro:** centrado en la gráfica, a 14 px de la línea o de su nombre, del lado con más
  espacio. No tapa ninguno de los dos ni oscurece lo de atrás. Mide 320 px de ancho y en celular deja 8 px a
  cada lado. Si la gráfica es baja, puede salirse de ella, nunca de la ventana.
- **Mientras pregunta,** la línea y la gráfica se pueden mover. Esc cancela. Si el bid pasa la línea nueva,
  “Mover” se deshabilita y un aviso dice por qué.
- **Al enviar,** el botón dice “Guardando” y la línea sigue a rayas hasta que el servidor responde. Si falla,
  el aviso dice qué precio sigue valiendo y el botón pasa a “Reintentar”.
- **Si no cabe en la escala,** la escala no cambia. Queda el nombre en el borde, con el precio, una flecha
  (↑ o ↓) y un trazo naranja de 2 px. No va en el eje, porque ahí parecería el precio de ese lugar. Suele
  pasar en velas de 1 minuto.
- **Si queda pegada al último precio,** en el eje se corre la etiqueta de la línea, hacia afuera.
- **Con el precio sin actualizar** no se pueden mover, y el nombre pierde las flechas.
- **No son dibujos:** “Borrar todos los dibujos” y los ojos no las tocan. Se ponen y se quitan en Posiciones.

## Tema oscuro y claro

Se entra en oscuro, y un botón pasa a claro (#153). El tema del sistema operativo no cuenta.

- `index.css`: los valores oscuros van en `:root` y los claros en `[data-theme='light']`, cada uno
  con su `color-scheme`.
- `<html>` lleva siempre `data-theme="dark"` o `data-theme="light"`. El `dark` va escrito en
  `index.html`, y un script pone ahí el tema guardado antes de pintar.
- El botón cambia `data-theme` y guarda la elección en `localStorage`, con la clave `coin.theme`. Si
  el almacenamiento falla, queda en oscuro.
- Al cambiar de tema, la gráfica cambia de colores sin crearse de nuevo: conserva el zoom y las velas
  (#158).

## Qué hace cada agente con esta guía

| Agente            | Qué necesita de aquí                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------------------------- |
| Diseño UI         | Mantiene esta guía, los valores, el logo, los íconos y las piezas                                     |
| Gráficas          | R3 a R6, contenido de R9, `--chart-1` a `--chart-6`, etiquetas del eje y repintado al cambiar el tema |
| Frontend Terminal | R1, R2, R7, R8 y errores sin rojo                                                                     |
| Datos de Mercado  | Cambio de 24 h y puntos de la mini-gráfica (R8)                                                       |
| Arquitecto        | Contrato de esos dos datos en `packages/shared/`                                                      |
| QA                | Nombres `data-testid` de las piezas nuevas, y repetir estas medidas con la app real                   |

## Cómo se midió

- **Contraste:** fórmula de WCAG 2.x, truncado a dos decimales.
- **Distancia:** OKLab × 100. Daltonismo simulado con Machado, Oliveira y Fernandes (2009), severidad
  completa.
- **La página de muestra, en Chromium y WebKit a 1280 × 800 y 360 × 740, en los dos temas:** todo el
  texto visible da 4,5 o más; de 50 a 400 % de zoom no hay scroll horizontal; en celular ningún control
  mide menos de 44 px; y el foco se ve en cada parada del teclado. QA lo repite en el CI, menos el zoom
  (`tests/e2e/screen-rules.spec.ts`): en Chromium, que bloquea el PR, y en WebKit, que por ahora solo
  informa.
- **La app con estos valores (2026-12-25), en los mismos anchos y temas:** en 44 capturas, el texto con
  menos contraste da 5,85 en oscuro y 5,41 en claro. Con los de V0.1 daba 5,65 y 4,62. En el CI,
  `index.css.test.ts` vigila el contraste de cada variable.

Límites que conviene saber:

- Es una simulación. No se probó con personas con daltonismo.
- El sexto color es un neutro a propósito. El otro tono libre era un verde lima, y el verde es solo
  para subir.
- En oscuro, los colores 2, 4 y 6 son más claros de lo recomendado para áreas grandes. Por eso son
  solo para líneas.
- El contraste de las líneas de la gráfica sale de estos valores, no de la pantalla: van en un `canvas`,
  y las pruebas no leen adentro.
- Nada se probó en un iPhone real, en Firefox ni con el alto contraste de un Windows real.
