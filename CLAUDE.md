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
   Los avisos no bastan: hacer también la «Revisión de cada carga» (más abajo), primero en un ensayo.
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
- Nunca pedir ni escribir la llave de GitHub del usuario; la pone él en la página. Si pega una en el chat, no
  usarla ni repetirla: pedirle que la borre o la regenere en GitHub.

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
  Los números de las frases deben salir de la página (periodo exacto), no de memoria: en la copia de práctica,
  `Calculo.periodo(Calculo.preparar(db), desde, hasta)`. Sin escribir ninguna clave: con el servidor de práctica
  abierto en `http://localhost:8765/?prueba=1`, en la consola `db = await (await fetch('/privado/prueba.json')).json()`
  (el JSON que deja el ensayo). Para ver las láminas sí hay que entrar, con la clave de prueba.
  Ejemplo de cómo se aplicó: `privado/analisis-20261208.json` (reglas por texto + resumen de cada periodo). Se
  escribe un resumen **por semana del año** (de lunes a domingo, con esas fechas exactas aunque la semana vaya a
  medias) para cada semana que la carga toca, y otro para todo lo cargado (del primer al último día con datos).
  Si el último día viene incompleto, decirlo en la primera frase; en la carga siguiente esos resúmenes se rehacen
  (`quitar` en el JSON borra los periodos que ya no se reportan).
  Cada frase de «relevante» debe ser corta (unos 200 caracteres): con cinco frases largas la lámina se desborda.
  Después de escribirlas, medir en la copia de práctica que ninguna lámina se salga (`scrollHeight` contra `clientHeight`).
- **Semana del año**: el usuario pidió (8-dic-2026) que los periodos se nombren siempre por la semana del año, sin
  importar cada cuándo exporte los chats. `Calculo.semanaDelAnio` da el número (ISO: 30-nov al 6-dic-2026 = semana 49).
  Lo muestran el selector de semana, el renglón de contexto de cada pestaña, el mapa y la presentación, que trae un
  botón por semana y se abre en la más reciente.

## El mapa de precios

La sección «Mapa» (`js/mapa.js`) pone cada tienda sobre un mapa (Leaflet y teselas de OpenStreetMap, que se
cargan de internet al abrir la pestaña) con sus siglas. El color sale del precio: con un producto elegido,
contra el margen de la guía (verde dentro, rojos arriba, azules abajo; si el producto no tiene margen, de más
barato a más caro); con «Todos los productos», por la parte de productos fuera de margen. Al abrir una
tienda se ve el último precio de cada producto y la semana en que se capturó, con las semanas anteriores.

- **Colores de precios o de faltantes** (22-dic-2026, a pedido del usuario): los botones «Ver colores de» cambian
  entre «Precios» y «Faltantes», y los de «Razón social» (Todas y las de la guía) limitan las dos vistas a los
  productos de esa razón social; la lista «Producto» trae solo los suyos.
  - Faltantes con todos los productos: semáforo según cuántos productos tiene agotados la tienda en la semana
    (verde fuerte = ninguno, verde claro, amarillo, naranja, rojo). Los cortes están en `CORTES` de `js/mapa.js`:
    con una razón social 1-2, 3-5, 6-9 y 10 o más; con todas juntas 1-4, 5-9, 10-14 y 15 o más. Si el usuario pide
    otros cortes, se cambian ahí y la leyenda se ajusta sola.
  - Faltantes con un producto: verde = sin aviso, amarillo = se avisó pero ya no venía en la última lista de la
    tienda, naranja = agotado, rojo = agotado dos semanas seguidas o más (la marca dice cuántas).
  - Gris = la tienda no tuvo visita ni mandó faltantes esa semana. Los faltantes van siempre por semana: sin
    semana elegida se usa la más reciente.
  - La cuenta sale de `Calculo.semana(...).faltantes.porRazon` (`datosFal` en `js/mapa.js`), así que da los mismos
    números que la pestaña «Faltantes y reportes» (comprobado ese día para las tres razones sociales y las cuatro
    semanas). Al abrir una tienda se ven sus productos agotados, el día del último aviso, si siguen y cuántas
    semanas seguidas llevan.
- Las ubicaciones están en `ubicaciones` de la base: `siglas → [latitud, longitud, 1 si es aproximada]`.
  Las puso Claude **por localidad, no por dirección** (`privado/ubicaciones-20261201.json`); el usuario las
  corrige en la página («Corregir ubicación»: clic en el mapa o pegar coordenadas) y se guardan igual que el
  rutero. Una tienda nueva del rutero no aparece en el mapa hasta que tenga ubicación.
- Si se agrega una tienda, darle una ubicación aproximada con `abrir` / `guardar` y dejar el 1 al final.
- **Directorio de tiendas** (14-dic-2026): el usuario entregó el directorio en Excel con dirección y coordenadas
  (`privado/directorio-tiendas-20261214.xlsx`, volcado en el `.tsv` de junto). Con `privado/directorio-20261214.ps1`
  (`-Ensayo` primero) se agregaron al rutero, sin promotor ni equipo, las tiendas del directorio que no estaban, y
  quedaron en el mapa con las coordenadas del directorio (0 = confirmada) o por localidad (1) cuando el directorio no
  las trae. Después pidió mover también las que ya estaban (`-Mover`): pasaron a las coordenadas del directorio las
  que seguían como aproximadas. No se movieron las de `noMover` del JSON de junto (coordenadas del directorio que no
  cuadran con su dirección) ni las que el directorio trae sin coordenadas; `-Mover` tampoco toca una tienda que ya
  no esté como aproximada (corregida a mano en la página). Las coordenadas del directorio no están comprobadas
  contra la dirección: si llega un directorio nuevo, comparar cada una con la localidad antes de mover una tienda.
  Para leer un Excel sin Excel: es un ZIP con XML (`xl/sharedStrings.xml`, `xl/worksheets/`).
- OpenStreetMap niega las teselas (devuelve una imagen de «acceso bloqueado») cuando la petición no lleva
  `Referer`. No poner en la página `<meta name="referrer" content="no-referrer">` ni nada parecido: el 2-dic-2026
  eso dejó el mapa bloqueado. Al tocar la página, mirar el mapa en una captura, no solo contar teselas cargadas.

## Las fichas de calidad-precio

La sección «Calidad-precio» (`js/calidad.js`) muestra fichas que comparan un producto nuestro con el de la
competencia: foto de cada lado, precio de cada lado, calificación opcional de 1 a 5 y una frase que resume la
comparación. El usuario las arma en la página, y desde el 8-dic-2026 la carga de chats también crea fichas **sin
fotos** para que él les agregue las imágenes con «Editar».

- Las fichas viven en `calidad` de la base. `cargar`, `abrir` y `guardar` las conservan porque leen y escriben la
  base completa.
- **Fichas desde el chat**: un mensaje «ZTL CALIDAD» seguido de bloques (código, «Nuestro» con nuestro precio, la marca
  rival con su precio y el comentario) crea una ficha por código (`FichasCalidad` en `base.ps1`). Las marcas rivales
  que se reconocen están en `config.marcas`. El id es `c` + fecha + siglas + código y queda anotado en
  `config.fichasCargadas`: si el usuario quita la ficha, la carga siguiente no la vuelve a crear. Tampoco la crea si
  ya hay una ficha del mismo producto, tienda y día (la que él armó en la página). Si el mensaje no trae precios
  legibles (solo texto y fotos), la ficha se agrega a mano en la lista `calidad` del JSON de ajustes de la carga.
- Cada foto es un archivo `datos/fotos/<id>.bin`, cifrado con una llave propia de 64 bytes que va en la ficha
  (`fotos[].k`). Formato: IV (16) + HMAC-SHA256 (32) + AES-256-CBC. Como la llave va dentro de la base, cambiar la
  clave de acceso no deja fotos sin abrir. Nunca subir una foto sin cifrar.
- Con la página conectada a GitHub, guardar una ficha hace un commit por foto y otro por la base. Sin conexión, el
  usuario entrega `base.js` y los `.bin`: revisar la base con `estado -Base`, copiarla a `datos/base.js`, copiar
  los `.bin` a `datos/fotos/` y publicar (`publicar` hace `git add -A`).
- **Si el usuario manda las fotos y los datos por el chat** (o no logra guardar desde la página): escribir un
  `privado/comparativa-AAAAMMDD.json` como `privado/prueba/comparativa-prueba.json` (datos y rutas de las fotos) y
  correr `base.ps1 comparativa <ese json>`: reduce y cifra las fotos igual que la página, las deja en `datos/fotos/`
  y agrega la ficha. Luego `publicar`. Sirven JPG y PNG (no HEIC).
- Sin llave, o con una llave que GitHub rechaza, la página no puede guardar: la ficha queda solo en esa pantalla,
  marcada «Sin publicar», con un aviso rojo y los botones «Guardar ahora en la página» y «Cambiar la llave de este
  dispositivo». Si el usuario dice que algo «no se guardó», revisar `git log origin/main`: los guardados de la
  página dejan commits («Agrega una foto de calidad-precio…», «Actualiza comparativas…»). El error «no puede
  escribir en la página» casi siempre es una llave creada sin elegir el repositorio en «Only select repositories».
- Quitar una ficha la saca de la base; sus `.bin` se quedan en el repositorio. Se pueden borrar a mano los que ya
  no aparezcan en ninguna ficha.
- El precio de nuestro producto sale de `propio.precio` o, si viene vacío, de la última captura de ese código (en
  la tienda de la ficha si tiene siglas).

## La pestaña de competencias

La sección «Competencias» (`vCompetencia` en `js/app.js`, estilos `.vs-*`) compara los precios que los promotores
levantan en otras cadenas contra los de Zorro. Trae un botón por cadena (Xalapeño y Scorpion siempre; las demás que
haya en la base, como Tiendas 3B, aparecen solas) y sigue la semana elegida arriba. Sin nombres de promotores.

- **Positivo / negativo** (así lo pidió el usuario el 8-dic-2026): «positivo» es a favor de Zorro (vende más barato
  que la cadena) y «negativo» en contra (Zorro vende más caro). La diferencia es Zorro menos la cadena; se compara el
  menudeo y, si no lo hay de los dos lados, el mayoreo.
- **Precio de Zorro** (`competencia` dentro de `periodo`, `js/calculo.js`): si el chequeo quedó ligado a una tienda de
  Zorro (columna `siglas`), el de esa tienda ese día o su vigente de la semana; si no, el precio más común de la
  semana entre las tiendas que capturaron ese producto; si nadie lo capturó esa semana, la captura anterior más reciente.
- **Cómo lo lee la carga** (`LineaCompetencia`, `ProductosCompetencia`, `AgregaCompetencia` en `base.ps1`): un renglón
  con el nombre de la cadena y «precios» o «chequeo» («Precios Scorpion Ixtapaluca», «ZTL precios xalapeño») abre la
  lista; debajo va un producto por renglón, con código o solo con nombre. Las cadenas están en `$Cadenas`. La sucursal
  sale del encabezado o de la entrada que ese remitente avisó ese día en esa cadena; las siglas de Zorro, del
  encabezado o de la lista de precios de Zorro que mandó cinco minutos antes o después.
- Los nombres sin código se resuelven con `config.productos` (nombre como lo escriben → código de la guía). Lo que no
  tiene producto igual en la guía (marcas empaquetadas de otra cadena) se guarda sin código y la pestaña lo lista
  aparte, sin comparar. No adivinar equivalencias: preguntarle al usuario.
- En cada carga, revisar en el ensayo: chequeos sin sucursal o sin tienda de Zorro (se completan en la lista
  `competencia` del JSON de ajustes con `sucursal` y `siglas`; también deja poner una nota «por confirmar» que la
  pestaña muestra en amarillo), nombres nuevos sin código y códigos corregidos. Cuando el usuario aclara la duda,
  `quitaNota` en ese mismo JSON retira la nota (guion con `-SoloAnalisis`, primero en ensayo) y se corrigen los
  resúmenes que la mencionan. Un renglón mal leído se arregla con `competenciaCambia` (quitar, o cambiar producto,
  precios y código).
- Otras formas que la carga entiende desde el 14-dic-2026: «Precios ZSV vs xalapeño» con las siglas a media frase y
  cada renglón como `código precioZorro xalapeño precioXalapeño` (el precio de la cadena va a `competencia` y el de
  Zorro a `precios`, con su nota); un aviso sin lista («Chequeo de precio neto valle de Chalco») seguido, hasta 15
  minutos después, de un mensaje «Precios chequeo de precios» con la lista; un empaquetado de marca («SOS arroz tp
  Sinaloa rojo 1kg») ya no se toma por el arroz Sinaloa a granel. Tiendas Neto quedó en `$Cadenas`.
- Si alguien vuelve a mandar al día siguiente una comparación idéntica, no es un chequeo nuevo: se deja fuera con la
  corrección `omitir` (ver `config.correcciones`).

## El registro de llaves

La sección «Llaves» (`js/llaves.js`) lista cada llave o clave con su vencimiento. El registro es
`config.llaves`: solo nombres y fechas, nunca una llave.

| Llave | Quién la repone |
| --- | --- |
| Llave de GitHub de un dispositivo (para guardar desde la página) | **Solo el usuario**: GitHub pide su contraseña y muestra la llave una vez. La pega en la página con su fecha. Claude no las crea, no las ve y no las pide. |
| Clave de acceso de la página | Claude, **solo cuando el usuario lo pide en esa conversación**: `base.ps1 clave -Nueva auto` (genera una sin mostrarla; queda en `privado/clave.txt` y la anterior en `privado/clave-anterior.txt`), luego `publicar`. Decirle dónde quedó, no escribirla en el chat. Al cambiarla todos necesitan la nueva. |

- `base.ps1 llaves` imprime el registro con los días que faltan (sin secretos).
- **Con una sola llave de GitHub basta** para todo lo que la página guarda (rutero, mapa, calidad-precio y este
  registro). El usuario la llama «la del rutero». Si pregunta si necesita otra para otra sección: no.
- El navegador no puede leer de GitHub la fecha en que vence una llave; la escribe el usuario al pegarla.
- Una llave de GitHub vale para todo un repositorio; no se puede limitar a una carpeta ni a una pestaña. Por
  eso la llave de la página no se comparte con nadie más. (En diciembre de 2026 se construyó y se retiró, a
  pedido del usuario, un «buzón» para que los promotores enviaran fotos a un repositorio aparte: está en el
  historial, commit `869f4eb`, y su diseño en `privado/diseno-buzon-20261202.md`.)

## Faltantes por razón social

**En la página.** La pestaña «Faltantes y reportes» trae una fila de botones «Razón social» (las de la guía; «Todas»
deja la vista general). Con una elegida muestra el resumen de la semana seleccionada: tiendas con algún producto
agotado, faltantes (uno por producto y tienda), los que «siguen» en la lista de faltantes más reciente de su tienda,
una tabla por producto, otra por tienda y las notas (sin etiqueta, códigos por confirmar). Sin nombres de promotores
ni precios. El botón «Imprimir o guardar en PDF» imprime esa vista. No hay que hacer nada en cada carga: se calcula
con lo que haya en la base para la semana elegida.

- Sale de `faltantes.porRazon(razon)` dentro de `periodo` (`js/calculo.js`); lo pintan `barraRazon` y
  `faltantesRazon` (`js/app.js`, estilos `.fr-*`). El botón elegido vive en `estado.f.razonFal`.
- Cuenta como el resto de la pestaña: vale el último aviso de cada producto por tienda. Si ese último aviso fue
  «sin etiqueta», el producto no cuenta como agotado y sale en la nota de sin etiqueta.
- Una razón social nueva en la guía aparece sola como botón; el orden de las tres actuales está en `ORDEN_RAZON`.

**En PDF, para un periodo que no sea una semana** (o cuando el usuario pide «los faltantes de Granos del País» como
archivo): `base.ps1 abrir` y luego
`powershell -NoProfile -ExecutionPolicy Bypass -File privado\reportes\reporte-faltantes.ps1 -Razon 'GRANOS DEL PAIS' -Corte 11:39 -Pdf`
(`-Desde` / `-Hasta` para un periodo; `-Corte` solo si el último día viene incompleto). Deja un HTML y un PDF en
`privado/reportes/` con el mismo formato y la misma cuenta que la página (comprobado el 4-dic-2026 contra
`Calculo.periodo` para las tres razones sociales). La plantilla es `privado/reportes/plantilla-faltantes.html`. Se
entrega el PDF; no se sube al repositorio.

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
- `competencia`: fecha, hora, cadena, sucursal, siglas de la tienda de Zorro con que se compara (o vacío), promotor,
  código de la guía (vacío si no hay producto igual), producto como lo escribieron, menudeo, mayoreo, renglón original, nota.
- `visitas`: fecha, siglas, promotor, entrada, salida, fotos antes, fotos después, precios capturados, precios OK, agotados, sin etiqueta, nota.
- `faltantes`: fecha, hora, siglas, promotor, tipo (`AGOTADO`, `SIN ETIQUETA`, `REPORTE`), código, texto original, análisis, categoría.
- `bitacora`: fecha de carga, archivo, mensajes desde, mensajes hasta, precios, visitas, faltantes y reportes nuevos, avisos.
- `remitentes`: nombre con que aparece en WhatsApp (mayúsculas, sin acentos) → promotor del rutero.
- `config.inicio`: primer día de captura; las visitas programadas no cuentan antes. `config.lideres`: líderes de equipo (no tienen rutero).
- `config.alias`: otras siglas o nombres con que escriben una tienda → siglas del rutero (`ZSU` → `PSU`, `VILLADA 2` → `ZVI`).
- `config.correcciones`: correcciones que la carga vuelve a aplicar cada vez, porque el chat trae otra vez el mensaje
  original. Dos formas: `{ "fecha", "promotor", "de", "a", "desde", "hasta", "nota" }` cambia las siglas de lo que ese
  promotor mandó ese día (entre esas horas, si se ponen) y junta las dos visitas;
  `{ "fecha", "promotor", "siglas", "entrada", "salida", "nota" }` fija el horario de una visita;
  `{ "fecha", "promotor", "siglas", "codigo", "decia", "menudeo", "mayoreo", "nota" }` corrige un precio mal tecleado
  (`decia` es el número como vino en el mensaje; `codigoBien` cambia además el código, para un código pegado al precio).
  La de horario también fija la cuenta de fotos con `antes` y `despues` (fotos rotuladas con las siglas de otra tienda).
  `{ "fecha", "promotor", "omitir": siglas, "desde", "hasta", "nota" }` deja fuera lo que ese promotor mandó de esa
  tienda entre esas horas (precios, faltantes y la lista de otra cadena ligada a esa tienda): una lista repetida.
- `config.codigos`: código que alguien teclea mal una y otra vez → código de la guía (`9205049` → `9205040`). Solo
  cuando el chat lo deja claro (el mismo promotor manda el mismo producto y precio con el código bueno en otra tienda).
- `config.productos`: nombre con que escriben un producto sin código (mayúsculas, sin acentos) → código de la guía.
  Vale para las listas de Zorro y para las de la competencia.
- `config.marcas`: marcas rivales que se reconocen en los mensajes de CALIDAD. `config.fichasCargadas`: ids de las
  fichas de calidad-precio que ya creó la carga.
- `config.llaves`: registro de llaves, lista de `{ "id", "tipo", "nombre", "creada", "vence", "renovaciones": [], "retirada" }`
  (`tipo`: `acceso` o `github-pagina`; fecha vacía = no vence / no retirada; `vence` = `"?"` = fecha todavía sin
  anotar; `"suelta": 1` = anotada a mano y aún sin ligar a un dispositivo: el que se conecte la toma).

Los nombres de promotor deben ser idénticos a los del rutero.

## Piezas

- `herramientas/base.ps1`: lector del formato de seis pasos, mezcla sin duplicar, cifrado. **Solo ASCII**
  (PowerShell 5.1 lee mal los acentos sin BOM): los textos con acento van como `U('...ó...')`.
- `js/calculo.js`: reglas (rango, vigente = última captura de la semana, corte, cumplimiento). `js/app.js`: pantallas.
  `js/cifrado.js`: abre la base con WebCrypto; debe coincidir con el cifrado de `base.ps1`. También cifra y abre las fotos.
- `js/entorno.js`: dónde están los datos y con quién habla la página (lo real, o lo de prueba en `localhost`).
  `js/llaves.js`: sección «Llaves».
- `index.html` lleva una política de contenido (CSP). Si se agrega un script, una hoja de estilos o un servicio
  de otro dominio, hay que sumarlo ahí o el navegador lo bloquea.
- Probar sin tocar la base real: `-Base privado\prueba.js -Clave <clave de prueba> -Json privado\prueba.json`
  y abrir `http://localhost:8765/?prueba=1` (servidor: configuración `chequeo-precios` de `.claude/launch.json`).
  Hay dos chats de ejemplo en `privado/prueba/` (formato Android y iPhone).
- Probar el guardado directo sin GitHub: con `?prueba=1` en `localhost` la página habla con la imitación de la
  API que trae `herramientas/servidor.ps1` (`/api-prueba/`; repositorio `prueba/pagina`, llaves de mentira en
  `privado/api-prueba/_llaves.json`, por ejemplo `llave-pagina`). Contra GitHub real el guardado directo funciona
  desde el 3-dic-2026: ese día el usuario registró su llave y guardó una comparativa con dos fotos desde la página.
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
- `config.alias` guarda otras siglas o nombres con que escriben una tienda del rutero (`ZSU` → `PSU`, `ZVV2` → `ZVI`).
- «Antes y después» en un solo mensaje cuenta la foto para los dos pasos. Un «Antes» sin siglas toma la tienda de la
  entrada que ese remitente dio en los 15 minutos anteriores. Las siglas pegadas a la palabra («ZQASaliendo») se
  entienden. Unas siglas solas seguidas de códigos continúan la lista que se acaba de mandar de esa tienda.
- Los chats se exportan completos: cada ZIP trae otra vez los días ya cargados. Volver a cargarlos no duplica (un
  precio se reconoce por su valor y no por cómo está escrito; un reporte, sin contar su análisis) y solo puede
  agregar datos a una visita, nunca quitarlos.

Lo que la carga **no** hace y hay que revisar a ojo:

- Mensajes sin siglas ni nombre de tienda (comentarios sueltos, «Reporte de fulano» con foto) no se cargan.
  `-Ignorados privado\ignorados.txt` los lista para revisarlos.
- Aclaraciones entre personas («perdón, era ZSV») se corrigen con `config.correcciones`. Cambiar las siglas solo con
  `abrir` / `guardar` no dura: en la carga siguiente el renglón original vuelve a entrar junto al corregido. Los
  renglones agregados a mano (un reporte, un agotado) sí se conservan. `guardar` vuelve a contar precios y
  faltantes por visita.
- Comparaciones con la competencia escritas en texto libre, sin lista de precios («casi al mismo precio»): quedan
  como reporte de tienda con categoría `COMPETENCIA`. Las listas de precios sí se cargan (ver «La pestaña de competencias»).
- Cualquier `.ps1` (también los de `privado/`) debe ir en ASCII: un acento escrito tal cual se daña al guardar.

## Revisión de cada carga (segunda carga: 27 de noviembre al 4 de diciembre de 2026)

Cada carga deja su guion en `privado/carga-AAAAMMDD.ps1`, con los ajustes a mano en `privado/carga-AAAAMMDD.json` y
el análisis en `privado/analisis-AAAAMMDD.json` (copiar los del 27-dic-2026; los del 14-dic-2026 traen ejemplos de competencia y fichas). `-Ensayo` lo corre sobre una copia de la
base real con la clave de prueba (`privado\prueba.js`); `-SoloAnalisis` no vuelve a cargar los chats. Orden: ensayo,
comparar contra lo publicado, revisar en `?prueba=1`, y solo entonces la base real.

Qué mirar en el ensayo, además de los avisos:

- **Días ya publicados**: sus renglones no deben cambiar (una visita puede ganar un dato que antes no se leía).
- **Siglas que no están en el rutero**: casi siempre es una tienda del rutero mal escrita. Ver la ruta de ese
  promotor ese día y sus mensajes de junto. Si es una tienda de verdad nueva (una apertura), agregarla al rutero
  sin promotor, con nombre y ubicación aproximada, y decírselo al usuario.
- **Visita sin entrada ni salida, con precios, en una tienda que no toca ese día**: suele ser una lista rotulada
  con las siglas de otra tienda (copian y pegan la lista). Si a esa hora el promotor estaba en otra tienda,
  corregir las siglas.
- **Entrada o salida repetida más tarde** («disculpa, no había puesto la clave de tienda»): la visita queda con la
  hora del segundo aviso. Corregir el horario.
- **Reportes sin siglas** entre dos mensajes de la misma tienda: agregarlos a mano (lista `reportes` del JSON).
- **Lo que no se puede saber**: se deja como lo escribieron y se le avisa al usuario; no adivinar.
- **Precios partidos en dos renglones** (el mayoreo, o los dos precios, en el renglón siguiente): la carga los junta.
  Un precio sin punto («23073») se corrige con la forma de precio de `config.correcciones`.
- **Dos listas de precios de la misma tienda con minutos de diferencia y valores distintos**: vale la última, como
  siempre; avisarle al usuario, porque una de las dos puede ser de otra tienda o de la competencia.
- Desde la tercera carga (8-dic-2026) la exportación ya no trae el chat completo: empezó el 3 de diciembre. Los días
  anteriores siguen en la base; la carga solo agrega.
- Cuarta carga (14-dic-2026; el guion y el JSON de ese día son la plantilla más completa): la exportación empieza
  en el último día de la anterior, que estaba incompleto, y sus visitas ganan datos. El nombre de WhatsApp de una
  persona puede cambiar: se da de alta en `remitentes` del JSON de ajustes. Una frase de trabajo pegada al final de
  la lista de agotados («se acomodó en pasillo… y labor de venta») ya no entra como producto: queda como reporte.
  El JSON también lleva `nombres` (tienda «Por confirmar» cuyo nombre aparece en el chat) y `codigos`.
- Quinta carga (15-dic-2026): el JSON de ajustes trae **solo lo nuevo**; el
  guion conserva los alias, productos y correcciones que ya están en la base. Claves nuevas del JSON: `visitasNuevas`
  (una llegada avisada solo con la foto de ubicación y el nombre de la tienda, sin la palabra «entrada»). Desde ese
  día la carga también guarda como reporte la frase escrita en el pie de foto del «antes» o del «después», y lee un
  código con diagonal («920/001») si en la guía hay uno solo que coincida. Lo que eso recuperó de semanas anteriores
  se agregó una vez con `privado/recuperados-20261215.json`; no volver a cargar los ZIP viejos para buscar más.
- Sexta carga (20-dic-2026; su guion y su JSON son ahora la plantilla): la exportación trajo la semana completa, del
  martes al sábado, y el resumen de la semana ya no dice «en curso». Claves nuevas del JSON, que se aplican después
  de cargar y **no** quedan en `config.correcciones` (si un ZIP futuro volviera a traer esos días hay que aplicarlas
  otra vez): `quitarFaltantes` (un renglón que no era reporte ni agotado), `preciosCambia` y `preciosNuevos` (un
  código escrito con un espacio en medio, «920 1811»: su principio se leyó como el mayoreo del renglón de arriba),
  `competenciaNueva` (la lista de una tienda que no está en `$Cadenas`; se agregó a mano con el nombre como lo
  escribieron, y sale sola como botón en la pestaña) y `sucursalBien` dentro de `competencia`. Un «Sí hay» escrito
  debajo de AGOTADO no es un producto: el guion lo quita. Dos códigos cruzados en una lista (cada uno con el precio
  que todas las demás tiendas mandan para el otro) se corrigen con dos correcciones de precio con `codigoBien`.
  Además de los avisos, buscar en el ensayo precios nuevos con el mayoreo mayor que el menudeo o muy lejos del
  margen: así salieron los códigos partidos y los cruzados.
- Séptima carga (27-dic-2026; su guion y su JSON son ahora la plantilla): semana 52 completa, del lunes al sábado;
  el viernes 25, Navidad, no hubo mensajes. Lo nuevo:
  - `config.productos` vale también en las listas de agotados (un producto escrito con su nombre completo en vez
    del código), solo cuando lleva a un código de la guía. `preciosNuevos` acepta `original`: el mensaje como vino,
    para una lista entera que la carga no leyó (dictada, sin códigos ni siglas, entre dos mensajes de la misma tienda).
  - Un aviso de entrada que en el chat exportado sale como «Esperando el mensaje» (no se descargó en ese teléfono)
    se fija con la corrección de horario, a la hora de ese mensaje, y se dice en la nota.
  - Buscar también en el ensayo: un precio con un espacio después del punto («11. 87») o sin punto en una lista de
    Zorro (en las de la competencia sí se lee bien); el código del granel en una lista de bultos de 5 kg, o al revés
    (`codigoBien`, cuando el precio es el del otro producto en todas las tiendas); un «arroz Sinaloa» que en realidad
    es un bulto o un empaquetado (se le cambia el código por un nombre fuera de la guía, para que no cuente como granel).
  - Listas de otra cadena: si trae pegada, letra por letra y con las mismas erratas, la que otro promotor mandó
    minutos antes, se quita la copia con `competenciaCambia`; si repite al centavo la suya de semanas anteriores, se
    deja con una nota «por confirmar». La página ya antepone «Por confirmar.» a la nota: no escribirlo al principio.
  - Antes de escribir los resúmenes, comparar los ya publicados con `Calculo.periodo`: una corrección hecha después
    de redactarlos puede dejar un número distinto del de la página (pasó con el de la semana 51), y se corrige.
- Si una carga cambia algo de una semana ya cerrada, volver a sacar los números de su resumen y corregirlo.
- **Si el usuario aclara una duda después de publicar**: la corrección de `config.correcciones` solo actúa sobre lo
  que la carga lee del chat, no sobre lo ya cargado. Agregarla al JSON de ajustes de esa carga y correr el guion con
  `-SoloAnalisis` (primero con `-Ensayo`): su función `Renombrar` cambia también los renglones que ya están en la
  base. Si cambia una visita, rehacer con la página los números de los resúmenes de `analisis` que la incluyen.
