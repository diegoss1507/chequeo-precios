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
| Cumplimiento | Visitas del rutero contra lo capturado, por promotor y visita por visita. |
| Faltantes y reportes | Agotados y sin etiqueta por producto y por tienda; aparte, los reportes de tienda. |
| Base de datos | Bitácora de cargas, todas las capturas, la guía y el rutero, con búsqueda y descarga en CSV. |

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

## Qué hay en cada carpeta

- `index.html`, `css/`, `js/`: la página. No necesita instalación ni servidor propio.
- `datos/base.js`: la base de datos madre, cifrada (AES-256 con clave derivada por PBKDF2 y firma HMAC).
- `herramientas/base.ps1`: lee los chats, mantiene la base y cambia la clave. Funciona con el PowerShell que trae Windows.
- `herramientas/servidor.ps1`: para ver la página en esta computadora antes de publicarla.
- `privado/`: clave, chats y copias sin cifrar. **No se sube** (está en `.gitignore`).

## Clave

La clave vive en `privado/clave.txt`. Para cambiarla:

```powershell
powershell -ExecutionPolicy Bypass -File herramientas\base.ps1 clave
```

Después hay que publicar y avisar a quienes usan la página. Cambiar la clave protege las versiones nuevas
de la base; las versiones anteriores que ya se publicaron siguen abriéndose con la clave anterior.
