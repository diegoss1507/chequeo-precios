# Chequeo de precios (página + base de datos madre)

Página estática publicada con GitHub Pages. Sustituye a la Hoja de Google del chequeo de precios por
WhatsApp; la hoja ya no se alimenta. Este repositorio es público: **ningún dato legible va fuera de
`privado/`** (ni nombres de promotores, ni precios, ni la clave). Tampoco en mensajes de commit.

## Cuando el usuario entrega un ZIP de WhatsApp

1. Guardar el ZIP en `privado/chats/` (no extraerlo).
2. `powershell -NoProfile -ExecutionPolicy Bypass -File herramientas\base.ps1 cargar "<ruta del zip>"`
   Acepta varios ZIP en la misma orden y también el `.txt` suelto.
3. Leer los avisos que imprime: remitentes que se asignaron «por el nombre» o «por las tiendas que
   reporta», remitentes sin identificar, siglas nuevas, mensajes de PRECIOS que no se pudieron leer.
   Si algo quedó mal, corregirlo con `abrir` / `guardar` (abajo) antes de publicar.
4. Reportes de tienda: la carga pone la categoría por palabras clave y deja el análisis vacío. Si se
   quiere el análisis en una frase, escribirlo con `abrir` / `guardar` (columna 8 de `faltantes`).
5. `... base.ps1 publicar` (commit y push). La página se actualiza sola en uno o dos minutos.

No hay Python ni Node en esta computadora: todo corre con Windows PowerShell 5.1 y el navegador.

## Corregir datos a mano (guía, rutero, remitentes, una captura)

`base.ps1 abrir` deja `privado/base.json` legible; se edita y `base.ps1 guardar` lo cifra de vuelta.
Estructura (cada tabla es una lista de renglones, en este orden de columnas):

- `guia`: código, razón social, familia, producto, unidad, mínimo, máximo, nota.
- `rutero`: siglas, tienda, equipo, promotor, días (`L MA MI J V S D` separados por espacio). Sin promotor = tienda sin ruta.
- `precios`: fecha, hora, siglas, promotor, código, menudeo, mayoreo, texto original, nota de la carga.
- `visitas`: fecha, siglas, promotor, entrada, salida, fotos antes, fotos después, precios capturados, precios OK, agotados, sin etiqueta, nota.
- `faltantes`: fecha, hora, siglas, promotor, tipo (`AGOTADO`, `SIN ETIQUETA`, `REPORTE`), código, texto original, análisis, categoría.
- `bitacora`: fecha de carga, archivo, mensajes desde, mensajes hasta, precios, visitas, faltantes y reportes nuevos, avisos.
- `remitentes`: nombre con que aparece en WhatsApp (mayúsculas, sin acentos) → promotor del rutero.
- `config.inicio`: primer día de captura; las visitas programadas no cuentan antes. `config.lideres`: líderes de equipo (no tienen rutero).

Los nombres de promotor deben ser idénticos a los del rutero.

## Piezas

- `herramientas/base.ps1`: lector del formato de seis pasos, mezcla sin duplicar, cifrado. **Solo ASCII**
  (PowerShell 5.1 lee mal los acentos sin BOM): los textos con acento van como `U('...ó...')`.
- `js/calculo.js`: reglas (rango, vigente = última captura de la semana, corte, cumplimiento). `js/app.js`: pantallas.
  `js/cifrado.js`: abre la base con WebCrypto; debe coincidir con el cifrado de `base.ps1`.
- Probar sin tocar la base real: `-Base privado\prueba.js -Clave <clave de prueba> -Json privado\prueba.json`
  y abrir `http://localhost:8765/?prueba=1` (servidor: configuración `chequeo-precios` de `.claude/launch.json`).
  Hay dos chats de ejemplo en `privado/prueba/` (formato Android y iPhone).

## Pendiente conocido

El lector se escribió con el formato de la guía y chats de ejemplo. Con los primeros chats reales hay
que revisar cómo escriben los promotores (sobre todo fotos sin texto y productos sin código) y ajustar.
