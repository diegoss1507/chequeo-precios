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

## El rutero se edita en la página

La sección «Rutero» de la página deja editarlo a mano (días de visita, tiendas, promotores). Al guardar:

- **Cambio de ruta**: aplica desde una fecha. El rutero anterior pasa a `ruteroHistorial` con su último día
  (`hasta`) y el cumplimiento de cada día se calcula con el rutero que estaba vigente (`rutasEn` en `js/calculo.js`).
- **Corrección**: reemplaza el rutero vigente sin guardar historial.

La página guarda de dos formas: directo en GitHub (con una llave fine-grained que el usuario crea y pega él
mismo; vive solo en su navegador) o descargando un `base.js` ya cifrado. Consecuencias para este repositorio:

- `datos/base.js` puede cambiar en GitHub sin pasar por aquí. `cargar`, `abrir` y `clave` hacen `git pull`
  antes de tocar la base real. No dejar pasar tiempo entre `abrir` y `guardar`.
- Si el usuario entrega un `base.js` descargado de la página: revisarlo con
  `base.ps1 estado -Base <ese archivo>`, copiarlo a `datos/base.js` y publicar.
- Nunca pedir ni escribir la llave de GitHub del usuario; la pone él en la página. Tampoco la del buzón.
- `datos/buzon.js` también puede cambiar en GitHub sin pasar por aquí (la página lo publica).

## La presentación para el cliente

La sección «Presentación» (`js/presentacion.js`) arma láminas 16:9 con las capturas de un rango de fechas:
portada, lo más relevante, trabajo de acomodo, evidencia de antes y después, exhibiciones, chequeo de
precios dentro y fuera de margen, faltantes, reportes de tienda y siguientes pasos. No muestra nombres de
promotores. Se presenta en la propia página o se imprime a PDF (una lámina por hoja).

- **Fotos**: el usuario las sube en la página y elige tienda, tipo y día. Se guardan reducidas solo en su
  navegador (IndexedDB); no van a la base ni a GitHub. Los chats llegan sin fotos, así que no hay otra fuente.
- **Textos**: título, cliente, puntos relevantes y siguientes pasos se corrigen sobre la lámina y se guardan
  por periodo en ese navegador.
- **Análisis** (lo hace Claude en cada carga): leer los reportes de tienda del periodo, escribir el análisis
  de cada uno (columna 8 de `faltantes`, una frase limpia y sin nombres) y agregar a `analisis` un elemento
  `{ "desde", "hasta", "relevante": [hasta 5 frases], "pasos": [hasta 5 frases] }`. La página usa ese texto
  cuando el periodo elegido coincide exacto; si no hay, redacta los puntos sola con los números.
  Los números de las frases deben salir de la página (periodo exacto), no de memoria.
  Ejemplo de cómo se aplicó: `privado/analisis-20261130.json` (reglas por texto + resumen del periodo).

## El mapa de precios

La sección «Mapa» (`js/mapa.js`) pone cada tienda sobre un mapa (Leaflet y teselas de OpenStreetMap, que se
cargan de internet al abrir la pestaña) con sus siglas. El color sale del precio: con un producto elegido,
contra el margen de la guía (verde dentro, rojos arriba, azules abajo; si el producto no tiene margen, de más
barato a más caro); con «Todos los productos», por la parte de productos fuera de margen. Al abrir una
tienda se ve el último precio de cada producto y la semana en que se capturó, con las semanas anteriores.

- Las ubicaciones están en `ubicaciones` de la base: `siglas → [latitud, longitud, 1 si es aproximada]`.
  Las puso Claude **por localidad, no por dirección** (`privado/ubicaciones-20261201.json`); el usuario las
  corrige en la página («Corregir ubicación»: clic en el mapa o pegar coordenadas) y se guardan igual que el
  rutero. Una tienda nueva del rutero no aparece en el mapa hasta que tenga ubicación.
- Si se agrega una tienda, darle una ubicación aproximada con `abrir` / `guardar` y dejar el 1 al final.

## Las fichas de calidad-precio

La sección «Calidad-precio» (`js/calidad.js`) muestra fichas que comparan un producto nuestro con el de la
competencia: foto de cada lado, precio de cada lado, calificación opcional de 1 a 5 y una frase que resume la
comparación. El usuario las arma en la página; los chats no las alimentan.

- Las fichas viven en `calidad` de la base. `cargar`, `abrir` y `guardar` las conservan porque leen y escriben la
  base completa; no hay que tocarlas en una carga de chats.
- Cada foto es un archivo `datos/fotos/<id>.bin`, cifrado con una llave propia de 64 bytes que va en la ficha
  (`fotos[].k`). Formato: IV (16) + HMAC-SHA256 (32) + AES-256-CBC. Como la llave va dentro de la base, cambiar la
  clave de acceso no deja fotos sin abrir. Nunca subir una foto sin cifrar.
- Con la página conectada a GitHub, guardar una ficha hace un commit por foto y otro por la base. Sin conexión, el
  usuario entrega `base.js` y los `.bin`: revisar la base con `estado -Base`, copiarla a `datos/base.js`, copiar
  los `.bin` a `datos/fotos/` y publicar (`publicar` hace `git add -A`).
- Quitar una ficha la saca de la base; sus `.bin` se quedan en el repositorio. Se pueden borrar a mano los que ya
  no aparezcan en ninguna ficha.
- El precio de nuestro producto sale de `propio.precio` o, si viene vacío, de la última captura de ese código (en
  la tienda de la ficha si tiene siglas).

## El buzón de promotores

Los promotores envían comparativas de calidad-precio desde su teléfono con la página `promotores/` y aparecen
solas en Calidad-precio, sin revisión previa (así lo pidió el usuario). Diseño completo y razones:
`privado/diseno-buzon-20261202.md`.

- Lo que envían va a **otro repositorio** (el buzón, privado). La llave de GitHub que llega a los promotores
  solo alcanza ese repositorio: una llave de GitHub no se puede limitar a una carpeta ni a una pestaña. Nunca
  proponer compartir la llave del repositorio de la página.
- El usuario comparte un enlace `…/promotores/#k=<clave de promotores>`. Esa clave abre `datos/buzon.js` (mismo
  sobre cifrado que la base, variable `BUZON_CIFRADO`), que trae el repositorio y la llave del buzón, la llave
  pública y las listas de productos, tiendas y promotores. Sin precios.
- Cada envío es `envios/<fecha>_<id>.bin` (la ficha, sellada con RSA-OAEP: solo la abre quien tiene la llave
  privada, que va en la base) más `fotos/<id>.bin` por foto (formato de siempre). `js/buzon.js` valida todo lo
  que llega (`Buzon.validar`) y las pantallas lo escapan: es contenido ajeno.
- En la base: `config.buzon` = `{ repo, rama, token, clave, sal, iter, llaves, priv, pub }`. **Son secretos**:
  después de `abrir`, `privado/base.json` los tiene legibles. No imprimirlos, no copiarlos fuera de `privado/`,
  no pegarlos en el chat.
- `datos/buzon.js` se vuelve a escribir cuando cambian el rutero o la guía: lo hace la página al guardar el
  rutero y `base.ps1` cada vez que guarda la base (`EscribirBuzon`, que debe armar lo mismo que
  `Buzon.armarArchivo`). `publicar` lo sube con lo demás.
- Editar en la página una ficha enviada por un promotor la guarda en `calidad` con el mismo `id` (manda la base);
  sus fotos siguen en el buzón (`fotos[].b = 1`). Quitar borra el envío y sus fotos del buzón.
- Cambiar el enlace no deja fuera a nadie por sí solo: el `buzon.js` anterior queda en el historial público y
  trae la llave. Por eso «Cortar el acceso anterior» exige una llave del buzón nueva y comprueba que la
  anterior ya no funcione.

## El centro de llaves

La sección «Llaves» (`js/llaves.js`) lista cada llave o clave con su vencimiento. El registro es
`config.llaves`: solo nombres y fechas, nunca una llave.

| Llave | Quién la repone |
| --- | --- |
| Llaves de GitHub (la de cada dispositivo y la del buzón) | **Solo el usuario**: GitHub pide su contraseña y muestra la llave una vez. La pega en la página con su fecha. Claude no las crea, no las ve y no las pide. |
| Enlace de promotores | El usuario, con un botón de la página. |
| Clave de acceso de la página | Claude, **solo cuando el usuario lo pide en esa conversación**: `base.ps1 clave -Nueva auto` (genera una sin mostrarla; queda en `privado/clave.txt` y la anterior en `privado/clave-anterior.txt`), luego `publicar`. Decirle dónde quedó, no escribirla en el chat. Al cambiarla todos necesitan la nueva. |

- `base.ps1 llaves` imprime el registro con los días que faltan (sin secretos). Es lo que usa la tarea
  programada de los lunes, que solo avisa: no renueva nada por su cuenta.
- El navegador no puede leer de GitHub la fecha en que vence una llave; la escribe el usuario al pegarla.

## Corregir datos a mano (guía, rutero, remitentes, una captura)

`base.ps1 abrir` deja `privado/base.json` legible; se edita y `base.ps1 guardar` lo cifra de vuelta.
Estructura (cada tabla es una lista de renglones, en este orden de columnas):

- `guia`: código, razón social, familia, producto, unidad, mínimo, máximo, nota.
- `rutero`: siglas, tienda, equipo, promotor, días (`L MA MI J V S D` separados por espacio). Sin promotor = tienda sin ruta.
- `ruteroHistorial`: lista de `{ "hasta": "AAAA-MM-DD", "filas": [...] }` con los ruteros anteriores.
- `analisis`: lista de `{ "desde", "hasta", "relevante": [...], "pasos": [...] }`, el resumen escrito de cada periodo reportado.
- `ubicaciones`: `siglas → [latitud, longitud, 1 si es aproximada]`, para el mapa.
- `calidad`: lista de fichas `{ "id", "codigo", "siglas", "fecha", "propio": { "precio", "estrellas" }, "rival": { "cadena", "producto", "precio", "estrellas" }, "fotos": [{ "id", "k", "lado", "kb" }], "nota" }`.
- `precios`: fecha, hora, siglas, promotor, código, menudeo, mayoreo, texto original, nota de la carga.
- `visitas`: fecha, siglas, promotor, entrada, salida, fotos antes, fotos después, precios capturados, precios OK, agotados, sin etiqueta, nota.
- `faltantes`: fecha, hora, siglas, promotor, tipo (`AGOTADO`, `SIN ETIQUETA`, `REPORTE`), código, texto original, análisis, categoría.
- `bitacora`: fecha de carga, archivo, mensajes desde, mensajes hasta, precios, visitas, faltantes y reportes nuevos, avisos.
- `remitentes`: nombre con que aparece en WhatsApp (mayúsculas, sin acentos) → promotor del rutero.
- `config.inicio`: primer día de captura; las visitas programadas no cuentan antes. `config.lideres`: líderes de equipo (no tienen rutero).
- `config.llaves`: registro de llaves, lista de `{ "id", "tipo", "nombre", "creada", "vence", "renovaciones": [], "retirada" }`
  (`tipo`: `acceso`, `github-pagina`, `github-buzon`, `enlace-promotores`; fecha vacía = no vence / no retirada).
- `config.buzon`: el buzón de promotores (secretos; ver arriba). Si no existe, el buzón está desactivado.

Los nombres de promotor deben ser idénticos a los del rutero.

## Piezas

- `herramientas/base.ps1`: lector del formato de seis pasos, mezcla sin duplicar, cifrado. **Solo ASCII**
  (PowerShell 5.1 lee mal los acentos sin BOM): los textos con acento van como `U('...ó...')`.
- `js/calculo.js`: reglas (rango, vigente = última captura de la semana, corte, cumplimiento). `js/app.js`: pantallas.
  `js/cifrado.js`: abre la base con WebCrypto; debe coincidir con el cifrado de `base.ps1`. También cifra y abre las fotos.
- `js/buzon.js`: lo que comparten la página y `promotores/` (hablar con GitHub, sellar y validar envíos).
  `js/promotores.js` + `promotores/`: la página de los promotores, con su service worker (`sw.js`) para abrir sin
  señal y su cola de envíos pendientes en el teléfono. `js/llaves.js`: sección «Llaves».
- `index.html` y `promotores/index.html` llevan una política de contenido (CSP). Si se agrega un script, una
  hoja de estilos o un servicio de otro dominio, hay que sumarlo ahí o el navegador lo bloquea.
- Probar sin tocar la base real: `-Base privado\prueba.js -Clave <clave de prueba> -Json privado\prueba.json`
  y abrir `http://localhost:8765/?prueba=1` (servidor: configuración `chequeo-precios` de `.claude/launch.json`).
  Hay dos chats de ejemplo en `privado/prueba/` (formato Android y iPhone).
- Probar el guardado directo y el buzón sin GitHub: con `?prueba=1` en `localhost` las páginas hablan con la
  imitación de la API que trae `herramientas/servidor.ps1` (`/api-prueba/`; repositorios `prueba/pagina` y
  `prueba/buzon`, llaves de mentira en `privado/api-prueba/_llaves.json`). Las pruebas automáticas están en
  `http://localhost:8765/privado/prueba/pruebas.html?prueba=1` y deben pasar todas antes de publicar un cambio
  en `js/cifrado.js` o `js/buzon.js`. Contra GitHub real solo se prueba con el usuario.
- Al escribir archivos con las herramientas de Claude, un escape Unicode (barra invertida, u y cuatro cifras) puede quedar convertido en el
  carácter real: en `.ps1` usar `[char]0xE1`, y en `.js` `String.fromCharCode` para los caracteres de control.

## Cómo llegan los chats reales (primera carga: 27 al 30 de noviembre de 2026)

- El ZIP trae `chat.txt` y `chat.md` (mismo contenido; se lee el `.txt`). Fechas `[11/27/26, 8:03:12 AM]`
  (mes/día), fotos como `<imagen omitida>`, álbumes como `<Mensaje de album>`.
- Hay dos grupos: el de captura (promotores de norte y sur juntos) y el de las líderes de equipo. Se cargan los dos.
- Los promotores mandan **todos** los precios que revisan (unos cinco productos por visita), no solo los fuera de rango.
- Escriben «Faltantes» (se guarda como `AGOTADO`), «Chequeo» o «Precios», «Reporte», «Saliendo»; ponen las
  siglas antes o después de la palabra, en otro renglón o en otro mensaje; a veces el nombre («zorro Tulyehualco»)
  o una forma corta («Z-C47»). Todo eso lo entiende `Segmentos` / `AnalizaLinea` / `RefTienda`.
- La foto con liga de TimeMark («Ubicación y verificación») es evidencia de llegada o salida, no de anaquel.
- Con mala señal las fotos llegan después del texto de precios; por eso se aceptan hasta 3 minutos después del paso.
- Códigos mal tecleados: se corrigen solos cuando hay un único código de la guía a un dígito de distancia,
  el precio cabe en ese producto y el código no viene ya en el mismo mensaje. Queda anotado en la nota.
- `config.alias` guarda otras siglas con que escriben una tienda del rutero (hoy `ZSU` → `PSU`).

Lo que la carga **no** hace y hay que revisar a ojo:

- Mensajes sin siglas ni nombre de tienda (comentarios sueltos, «Reporte de fulano» con foto) no se cargan.
  `-Ignorados privado\ignorados.txt` los lista para revisarlos.
- Aclaraciones entre personas («perdón, era ZSV») se corrigen a mano con `abrir` / `guardar` y se deja nota
  en la visita. `guardar` vuelve a contar precios y faltantes por visita.
- Volver a cargar un ZIP ya cargado no duplica, pero sí deshace una corrección manual de siglas en esas fechas.
- Cualquier `.ps1` (también los de `privado/`) debe ir en ASCII: un acento escrito tal cual se daña al guardar.
