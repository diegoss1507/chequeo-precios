# Chequeo de precios

Página del chequeo de precios de promotoría: compara los precios que los promotores capturan en tienda
por WhatsApp contra el rango de la guía, mide el cumplimiento del rutero y separa faltantes de reportes.

La página pide una clave. Los datos (guía, rutero y capturas) viajan cifrados en `datos/base.js` y solo
se abren en el navegador de quien tiene la clave; en este repositorio no hay ningún dato legible.

## Secciones

| Sección | Qué muestra |
| --- | --- |
| Precios | Tiendas con descuadre de mayor a menor y el detalle de cada precio fuera de rango. |
| Productos | Los productos de la guía con su rango, el precio más bajo y más alto capturado y en qué tiendas se salen. |
| Calidad-precio | Fichas que ponen la foto de nuestro producto junto a la del competidor, con el precio de cada uno. Se arman aquí mismo. |
| Cumplimiento | Visitas del rutero contra lo capturado, por promotor y visita por visita. |
| Faltantes y reportes | Agotados y sin etiqueta por producto y por tienda; aparte, los reportes de tienda. |
| Mapa | Las tiendas sobre el mapa, con su código y un color según sus precios. Al abrir una tienda se ve el precio de cada producto y la semana en que se capturó. |
| Rutero | Qué tiendas visita cada promotor y qué días. Se edita a mano aquí mismo. |
| Presentación | Reporte para el cliente en láminas: trabajo de acomodo, precios dentro y fuera de margen, faltantes y lo más relevante, con fotos de evidencia. |
| Base de datos | Bitácora de cargas, todas las capturas, la guía y el rutero, con búsqueda y descarga en CSV. |
| Llaves | Cada llave o clave que hace funcionar la página: para qué sirve, cuándo vence y cómo se repone. Aquí se activa el buzón de promotores. |

## Cómo se actualiza

1. Se exporta el chat de cada grupo de WhatsApp (el ZIP, con o sin archivos).
2. Se carga en la base:

   ```powershell
   powershell -ExecutionPolicy Bypass -File herramientas\base.ps1 cargar "C:\ruta\Chat de WhatsApp.zip"
   ```

3. Se publica:

   ```powershell
   powershell -ExecutionPolicy Bypass -File herramientas\base.ps1 publicar
   ```

Los chats se exportan completos cada vez; lo que ya estaba cargado no se duplica.

## Cambiar el rutero

En la sección «Rutero» se elige «Editar rutero», se marcan los días de cada tienda, se agregan o quitan
tiendas y promotores, y se guarda. Al guardar se indica si es un cambio de ruta (aplica desde una fecha y
las semanas anteriores conservan el rutero de antes) o una corrección.

Para que la página guarde por sí sola hay que conectarla una vez con GitHub en ese dispositivo: la propia
página explica cómo crear la llave (un *fine-grained token* limitado a este repositorio, con «Contents» en
«Read and write»). La llave se guarda solo en ese navegador; quien no la tenga solo puede ver. Sin llave,
la página deja descargar la base ya actualizada (`base.js`) para colocarla en `datos/` y publicar.

## Comparar calidad y precio contra la competencia

En «Calidad-precio» se elige «Agregar comparativa»: el producto de la guía, la foto que tomó el promotor, y del
competidor la cadena, el producto, su precio y, si se tiene, su foto. Son hasta dos fotos de cada lado. El precio
de nuestro producto se puede escribir o dejar vacío, y entonces sale de la última captura del promotor. Los dos
precios van en la misma unidad que usa la guía para ese producto. La calificación de 1 a 5 es opcional y es la
opinión de quien arma la ficha.

Las fotos se reducen y se cifran en el navegador antes de salir. Con la página conectada a GitHub, «Guardar y
publicar» sube las fotos y la base. Sin conexión, «Descargar archivos» entrega `base.js` y un archivo `.bin` por
foto: la base va en `datos/` y las fotos en `datos/fotos/`, y luego se publica.

## Que los promotores envíen comparativas desde su teléfono

En «Llaves» se activa el **buzón de promotores**. Hace falta un segundo repositorio, privado, que solo sirve de
buzón, y una llave de GitHub que alcance **únicamente** ese repositorio (la página rechaza una llave que
también pueda escribir en el repositorio de la página). Al activarlo, la página entrega un enlace:

- Ese enlace se comparte con los promotores. Lo abren en su teléfono, eligen su nombre, la tienda y el
  producto, toman la foto, escriben la cadena y el precio del competidor, y envían.
- Lo enviado aparece solo en «Calidad-precio», con quién lo envió y cuándo. Ahí mismo se corrige o se quita.
- Quien tiene el enlace no ve nada de la página ni puede cambiarla: lo que recibe solo alcanza el buzón.
- Con mala señal, el envío queda guardado en el teléfono y se manda al volver a abrir la página con señal.

Las fotos y los datos salen del teléfono ya cifrados; solo quien abre la página con la clave de acceso los
puede leer. Para dejar fuera a alguien que ya tiene el enlace, «Cortar el acceso anterior» cambia el enlace
y pide una llave del buzón nueva: las dos cosas, porque el enlace viejo trae la llave vieja.

## Llaves y vencimientos

La sección «Llaves» guarda el nombre y la fecha de vencimiento de cada llave (nunca la llave) y avisa cuando a
una le faltan 30 días o menos:

| Llave | Vence | Quién la repone |
| --- | --- | --- |
| Llave de GitHub de cada dispositivo que guarda | La fecha elegida al crearla | El dueño de la cuenta de GitHub, con «Renovar» |
| Llave de GitHub del buzón | La fecha elegida al crearla | El dueño de la cuenta; el enlace de promotores no cambia |
| Enlace de promotores | No vence | Con «Cortar el acceso anterior» |
| Clave de acceso | No vence | En la computadora donde se cargan los chats (más abajo) |

Para ver el registro desde esa computadora:

```powershell
powershell -ExecutionPolicy Bypass -File herramientas\base.ps1 llaves
```

## Presentar el reporte al cliente

En «Presentación» se eligen las fechas que se reportan y las láminas se arman solas. Las fotos de evidencia
se suben ahí mismo indicando tienda, qué muestran (antes, después, exhibición, etiqueta de precio) y día;
el «antes» y el «después» de la misma tienda y día salen uno junto al otro. Los textos subrayados se pueden
corregir sobre la lámina. «Presentar» muestra una lámina a la vez (flechas para avanzar, Esc para salir) e
«Imprimir o guardar PDF» saca una lámina por hoja.

Las fotos y los textos corregidos se guardan solo en el navegador donde se hicieron: no se publican.

## Qué hay en cada carpeta

- `index.html`, `css/`, `js/`: la página. No necesita instalación ni servidor propio.
- `datos/base.js`: la base de datos madre, cifrada (AES-256 con clave derivada por PBKDF2 y firma HMAC).
- `datos/fotos/`: las fotos de las fichas de calidad-precio, cifradas una por una. La llave de cada foto va dentro de la base.
- `datos/buzon.js`: lo que necesita la página de promotores para enviar, cifrado con la clave que viaja en su enlace.
- `promotores/`: la página que usan los promotores en su teléfono.
- `herramientas/base.ps1`: lee los chats, mantiene la base y cambia la clave. Funciona con el PowerShell que trae Windows.
- `herramientas/servidor.ps1`: para ver la página en esta computadora antes de publicarla.
- `privado/`: clave, chats y copias sin cifrar. **No se sube** (está en `.gitignore`).

## Clave

La clave vive en `privado/clave.txt`. Para cambiarla:

```powershell
powershell -ExecutionPolicy Bypass -File herramientas\base.ps1 clave -Nueva auto
```

Genera una clave nueva sin mostrarla y la deja en `privado/clave.txt` (la anterior queda en
`privado/clave-anterior.txt`). Después hay que publicar y avisar a quienes usan la página. Cambiar la clave protege las versiones nuevas
de la base; las versiones anteriores que ya se publicaron siguen abriéndose con la clave anterior.
