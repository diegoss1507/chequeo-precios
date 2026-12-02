'use strict';
// Página de promotores: un formulario para enviar una comparativa de calidad-precio desde el teléfono.
// No abre la base: solo el archivo de promotores (datos/buzon.js), con la clave que viaja en el enlace.
// Todo se cifra aquí antes de salir y se guarda en el teléfono hasta que termina de subir, para que una
// mala señal en tienda no pierda el envío.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const titulo = s => String(s || '').toLowerCase().replace(/(^|[\s(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const p2 = n => String(n).padStart(2, '0');
  const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
  const ahora = () => { const d = new Date(); return `${hoy()}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
  const numero = s => { const t = String(s || '').replace(/[$\s]/g, '').replace(',', '.'); if (!t) return null; const n = Number(t); return Number.isFinite(n) && n > 0 && n < 100000 ? Math.round(n * 100) / 100 : NaN; };

  const RECORDADA = 'chequeo.promotor', NOMBRE = 'chequeo.promotor.nombre';
  const MAX_POR_LADO = 2, LADO_LARGO = 1024, CALIDAD_JPEG = 0.7;
  const caja = $('#pm');
  let A = null;                                   // archivo de promotores abierto
  const fotos = { propio: [], rival: [] };        // { archivo, url } elegidas en el formulario
  let subiendo = false, sinAlmacen = false, enMemoria = [];

  const MENSAJES = {
    RED: 'Sin señal. Tu envío quedó guardado en este teléfono y se manda solo cuando abras esta página con señal.',
    LLAVE: 'El buzón no aceptó el envío porque su llave venció. Tu envío quedó guardado en este teléfono: avisa a tu coordinador y vuelve a abrir esta página cuando te confirme.',
    PERMISO: 'El buzón no aceptó el envío. Tu envío quedó guardado en este teléfono: avisa a tu coordinador.',
    REPO: 'El buzón no aceptó el envío. Tu envío quedó guardado en este teléfono: avisa a tu coordinador.',
    LIMITE: 'Hay muchos envíos al mismo tiempo. El tuyo quedó guardado y se manda solo en unos minutos; deja esta página abierta o vuelve a abrirla.',
    CHOQUE: 'No se pudo terminar el envío. Quedó guardado en este teléfono; toca «Reintentar ahora».',
  };

  // ------------------------------------------------------------ pendientes y enviados (en el teléfono)
  let almacenP = null;
  function almacen() {
    if (!almacenP) almacenP = new Promise(ok => {
      try {
        const p = indexedDB.open('chequeo-envios', 1);
        p.onupgradeneeded = () => { p.result.createObjectStore('pendientes', { keyPath: 'id' }); p.result.createObjectStore('enviados', { keyPath: 'id' }); };
        p.onsuccess = () => ok(p.result);
        p.onerror = p.onblocked = () => { sinAlmacen = true; ok(null); };
      } catch (e) { sinAlmacen = true; ok(null); }
    });
    return almacenP;
  }
  const tx = (nombre, modo, f) => almacen().then(d => (d ? new Promise((ok, no) => {
    try { const t = d.transaction(nombre, modo), q = f(t.objectStore(nombre)); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error || new Error('ALMACEN')); } catch (e) { no(e); }
  }) : undefined));
  async function pendientes() {
    const l = (await tx('pendientes', 'readonly', s => s.getAll()).catch(() => null)) || [];
    return [...l, ...enMemoria.filter(m => !l.some(x => x.id === m.id))].sort((a, b) => (a.creado < b.creado ? -1 : 1));
  }
  async function guardarPendiente(p) {
    try { if ((await almacen()) == null) throw new Error('ALMACEN'); await tx('pendientes', 'readwrite', s => s.put(p)); enMemoria = enMemoria.filter(x => x.id !== p.id); }
    catch (e) { sinAlmacen = true; if (!enMemoria.some(x => x.id === p.id)) enMemoria.push(p); }
  }
  async function terminarPendiente(p) {
    enMemoria = enMemoria.filter(x => x.id !== p.id);
    await tx('pendientes', 'readwrite', s => s.delete(p.id)).catch(() => {});
    await tx('enviados', 'readwrite', s => s.put({ id: p.id, creado: p.creado, enviado: ahora(), resumen: p.resumen })).catch(() => {});
    const todos = ((await tx('enviados', 'readonly', s => s.getAll()).catch(() => null)) || []).sort((a, b) => (a.enviado < b.enviado ? 1 : -1));
    for (const viejo of todos.slice(30)) await tx('enviados', 'readwrite', s => s.delete(viejo.id)).catch(() => {});
  }
  const enviados = async () => ((await tx('enviados', 'readonly', s => s.getAll()).catch(() => null)) || []).sort((a, b) => (a.enviado < b.enviado ? 1 : -1));

  // ------------------------------------------------------------ abrir el archivo de promotores
  function cargarArchivo() {
    return new Promise(ok => {
      const s = document.createElement('script');
      s.src = Buzon.RAIZ + Buzon.RUTAS.buzon + '?v=' + Date.now();
      s.onload = () => ok(true);
      s.onerror = () => ok(false);
      document.head.appendChild(s);
    });
  }

  // Guarda una copia de la página y de lo que necesita para que el formulario abra sin señal desde la primera
  // visita. (El service worker solo empieza a guardar a partir de la segunda carga: en la primera todavía no
  // controla la página.) Mismo nombre de copia y misma forma de llave que promotores/sw.js: origen + ruta.
  async function guardarCopia() {
    if (!('caches' in window)) return;
    try {
      const copia = await caches.open('promotores-v1');
      const direcciones = [location.href, ...[...document.scripts].map(s => s.src), ...[...document.querySelectorAll('link[rel="stylesheet"], link[rel="manifest"], link[rel="apple-touch-icon"]')].map(l => l.href)]
        .filter(Boolean).map(u => new URL(u, location.href)).filter(u => u.origin === location.origin);
      await Promise.all(direcciones.map(async u => {
        const llave = u.origin + u.pathname;
        try { const r = await fetch(llave, { cache: 'no-store' }); if (r.ok) await copia.put(llave, r); } catch (e) { /* sin señal: se intenta en la siguiente visita */ }
      }));
    } catch (e) { /* sin almacenamiento para la copia */ }
  }

  async function abrirCon(clave) {
    const sobre = window.BUZON_CIFRADO;
    const llaves = await Cifrado.derivar(clave, sobre);
    const a = await Cifrado.abrir(sobre, llaves);
    Cifrado.recordar(sobre, llaves, true, RECORDADA);
    return a;
  }
  const claveDe = texto => { const m = /[#&?]k=([a-z0-9]{8,64})/i.exec(texto) || /^\s*([a-z0-9]{8,64})\s*$/i.exec(texto); return m ? m[1] : ''; };
  const valido = a => a && a.v === 1 && typeof a.repo === 'string' && typeof a.token === 'string' && typeof a.pub === 'string' && Array.isArray(a.productos) && Array.isArray(a.tiendas) && Array.isArray(a.rutas);

  async function iniciar() {
    if (!window.crypto || !crypto.subtle || typeof DecompressionStream === 'undefined' || !window.indexedDB) { pantalla('<p class="pm-aviso malo">Este navegador no puede enviar comparativas. Actualiza Chrome o Safari e intenta de nuevo.</p>'); return; }
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    const llego = await cargarArchivo();
    if (!llego) { pantalla('<p class="pm-aviso malo">No se pudo abrir la página. Revisa tu señal y vuelve a cargarla.</p><button type="button" class="boton pm-grande" data-pm="recargar">Volver a cargar</button>'); return; }
    const sobre = window.BUZON_CIFRADO;
    if (!sobre) { pantalla('<p class="pm-aviso">El envío de comparativas no está activo en este momento. Avisa a tu coordinador.</p>'); return; }
    guardarCopia();
    const delEnlace = claveDe(location.hash);
    if (delEnlace) {
      try { A = await abrirCon(delEnlace); } catch (e) { A = null; }
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* la clave se queda en la barra; no estorba */ }
    }
    if (!A) { const g = Cifrado.recordadas(sobre, RECORDADA); if (g) { try { A = await Cifrado.abrir(sobre, g); } catch (e) { A = null; } } }
    if (!valido(A)) { A = null; pedirEnlace(delEnlace ? 'Ese enlace ya no sirve. Pide el enlace nuevo a tu coordinador.' : ''); return; }
    formulario();
    subirPendientes();
  }

  function pantalla(html) { caja.innerHTML = html; }

  function pedirEnlace(aviso) {
    pantalla(`<form data-pm-form="enlace" class="pm-tarjeta">
      <h2>Abre esta página con tu enlace</h2>
      <p>${esc(aviso || 'Para enviar comparativas hace falta el enlace que compartió tu coordinador.')} Cópialo del grupo y pégalo aquí:</p>
      <label class="campo">Enlace<input name="enlace" autocomplete="off" autocapitalize="off" spellcheck="false" required></label>
      <p class="pm-estado" role="status"></p>
      <button type="submit" class="boton pm-grande">Entrar</button>
    </form>`);
  }

  // ------------------------------------------------------------ formulario
  const cfg = () => ({ repo: A.repo, rama: A.rama || 'main', token: A.token });
  const nombreGuardado = () => { try { return localStorage.getItem(NOMBRE) || ''; } catch (e) { return ''; } };

  function opcionesTienda(promotor) {
    const suyas = new Set(((A.rutas.find(r => r[0] === promotor) || [])[1]) || []);
    const op = t => `<option value="${esc(t[0])}">${esc(t[0])} · ${esc(t[1] || 'Sin nombre')}</option>`;
    const a = A.tiendas.filter(t => suyas.has(t[0])), b = A.tiendas.filter(t => !suyas.has(t[0]));
    return '<option value="">Elige la tienda</option>' + (a.length ? `<optgroup label="Tus tiendas">${a.map(op).join('')}</optgroup><optgroup label="Otras tiendas">${b.map(op).join('')}</optgroup>` : b.map(op).join(''));
  }
  function opcionesProducto() {
    const grupos = new Map();
    for (const p of A.productos) { if (!grupos.has(p[3])) grupos.set(p[3], []); grupos.get(p[3]).push(p); }
    return '<option value="">Elige el producto</option>' + [...grupos].map(([razon, l]) =>
      `<optgroup label="${esc(titulo(razon))}">${l.slice().sort((x, y) => String(x[1]).localeCompare(String(y[1]), 'es')).map(p => `<option value="${esc(p[0])}">${esc(p[1])}</option>`).join('')}</optgroup>`).join('');
  }
  const estrellas = nombre => `<select name="${nombre}"><option value="">Sin calificar</option>${[5, 4, 3, 2, 1].map(n => `<option value="${n}">${n} de 5</option>`).join('')}</select>`;
  const cajaFotos = (lado, rotulo, obligatoria) => `<div class="pm-fotos" data-lado="${lado}">
      <div class="pm-mini" id="pm-mini-${lado}"></div>
      <label class="pm-foto-boton"><input type="file" accept="image/*" multiple data-pm-fotos="${lado}"><span>${rotulo}</span><small>${obligatoria ? 'Obligatoria' : 'Opcional'} · hasta ${MAX_POR_LADO}</small></label>
    </div>`;

  async function formulario(avisoArriba) {
    const nombre = nombreGuardado(), nombres = A.rutas.map(r => r[0]);
    for (const l of ['propio', 'rival']) { fotos[l].forEach(f => URL.revokeObjectURL(f.url)); fotos[l] = []; }
    pantalla(`<div id="pm-pendientes"></div>
    ${avisoArriba ? `<p class="pm-aviso bueno" role="status">${avisoArriba}</p>` : ''}
    <form data-pm-form="envio" class="pm-form" novalidate>
      <section class="pm-tarjeta"><h2>Quién y dónde</h2>
        <label class="campo">Tu nombre<select name="promotor" required><option value="">Elige tu nombre</option>${nombres.map(n => `<option value="${esc(n)}" ${n === nombre ? 'selected' : ''}>${esc(titulo(n))}</option>`).join('')}</select></label>
        <label class="campo">Tienda<select name="siglas" required>${opcionesTienda(nombre)}</select></label>
        <label class="campo">Día de la foto<input type="date" name="fecha" value="${hoy()}" max="${hoy()}" required></label>
      </section>
      <section class="pm-tarjeta propio"><h2>Nuestro producto</h2>
        <label class="campo">Producto<select name="codigo" required>${opcionesProducto()}</select></label>
        ${cajaFotos('propio', 'Tomar o elegir foto', true)}
        <label class="campo">Precio en esta tienda <span class="pm-unidad" data-unidad></span><input name="precioPropio" inputmode="decimal" autocomplete="off" placeholder="Opcional"></label>
        <p class="nota">Si lo dejas vacío se usa el último precio que capturaste de este producto.</p>
      </section>
      <section class="pm-tarjeta rival"><h2>Competencia</h2>
        <label class="campo">Cadena<select name="cadena" required><option value="">Elige la cadena</option>${Buzon.CADENAS.map(c => `<option>${esc(c)}</option>`).join('')}<option value="__otra">Otra…</option></select></label>
        <label class="campo" id="pm-otra" hidden>¿Cuál?<input name="cadenaOtra" maxlength="40" autocomplete="off"></label>
        <label class="campo">Su producto<input name="prodRival" maxlength="80" autocomplete="off" placeholder="Como está en su anaquel"></label>
        <label class="campo">Su precio <span class="pm-unidad" data-unidad></span><input name="precioRival" inputmode="decimal" autocomplete="off" required></label>
        <p class="nota">Los dos precios van en la misma unidad. Si el competidor vende otra presentación, convierte su precio.</p>
        ${cajaFotos('rival', 'Foto del competidor', false)}
      </section>
      <details class="pm-tarjeta pm-mas"><summary>Calificación y nota (opcional)</summary>
        <div class="cp-par">
          <label class="campo">Nuestro producto${estrellas('estPropio')}</label>
          <label class="campo">Competencia${estrellas('estRival')}</label>
        </div>
        <label class="campo">Nota<input name="nota" maxlength="160" autocomplete="off"></label>
      </details>
      <div class="pm-enviar">
        <p class="pm-estado" role="status"></p>
        <button type="submit" class="boton pm-grande">Enviar comparativa</button>
      </div>
    </form>
    <section class="pm-tarjeta pm-ultimos" id="pm-ultimos" hidden></section>`);
    pintarPendientes();
    pintarUltimos();
  }

  function pintarMini(lado) {
    const c = $(`#pm-mini-${lado}`);
    if (!c) return;
    c.innerHTML = fotos[lado].map((f, i) => `<figure><img src="${f.url}" alt="Foto ${i + 1}"><button type="button" data-pm="quitar-foto" data-lado="${lado}" data-i="${i}" aria-label="Quitar la foto ${i + 1}">Quitar</button></figure>`).join('');
    const boton = $(`.pm-fotos[data-lado="${lado}"] .pm-foto-boton`);
    if (!boton) return;
    boton.hidden = fotos[lado].length >= MAX_POR_LADO;
    const rotulo = $('span', boton), pie = $('small', boton);
    if (!boton.dataset.rotulo) { boton.dataset.rotulo = rotulo.textContent; boton.dataset.pie = pie.textContent; }
    rotulo.textContent = fotos[lado].length ? 'Agregar otra foto' : boton.dataset.rotulo;
    pie.textContent = fotos[lado].length ? 'Opcional' : boton.dataset.pie;
  }

  async function pintarPendientes(mensaje) {
    const c = $('#pm-pendientes');
    if (!c) return;
    const l = await pendientes();
    if (!l.length) { c.innerHTML = ''; return; }
    c.innerHTML = `<div class="pm-aviso pendiente" role="status"><b>Tienes ${plural(l.length, 'envío sin subir', 'envíos sin subir')}.</b>
      <span>${esc(mensaje || (subiendo ? 'Subiendo…' : 'Abre esta página con señal y se mandan solos.'))}</span>
      ${sinAlmacen ? '<span>Este teléfono no deja guardar pendientes: no cierres esta página hasta ver «Enviada».</span>' : ''}
      <ul>${l.map(p => `<li>${esc(p.resumen)}</li>`).join('')}</ul>
      <button type="button" class="b-claro" data-pm="reintentar" ${subiendo ? 'disabled' : ''}>Reintentar ahora</button></div>`;
  }

  async function pintarUltimos() {
    const c = $('#pm-ultimos');
    if (!c) return;
    const l = await enviados();
    c.hidden = !l.length;
    if (!l.length) return;
    const cuando = s => { const [f, h] = String(s || '').split('T'); return (f === hoy() ? 'hoy' : f.split('-').reverse().slice(0, 2).join('/')) + (h ? ', ' + h.slice(0, 5) : ''); };
    c.innerHTML = `<h2>Tus últimos envíos desde este teléfono</h2><ul>${l.slice(0, 8).map(e => `<li><b>${esc(e.resumen)}</b><span>${esc(cuando(e.enviado))}</span></li>`).join('')}</ul>`;
  }

  // Reduce la foto en el teléfono antes de cifrarla.
  async function reducir(archivo) {
    const url = URL.createObjectURL(archivo);
    try {
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('IMAGEN')); i.src = url; });
      const k = Math.min(1, LADO_LARGO / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(img, 0, 0, c.width, c.height);
      return await new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('IMAGEN'))), 'image/jpeg', CALIDAD_JPEG));
    } finally { URL.revokeObjectURL(url); }
  }

  // ------------------------------------------------------------ enviar
  async function enviar(form) {
    const d = new FormData(form), estado = $('.pm-estado', form), boton = $('button[type="submit"]', form);
    const decir = (t, mal) => { estado.textContent = t; estado.classList.toggle('malo', !!mal); };
    const promotor = String(d.get('promotor') || ''), siglas = String(d.get('siglas') || ''), fecha = String(d.get('fecha') || ''), codigo = String(d.get('codigo') || '');
    const prod = A.productos.find(p => String(p[0]) === codigo);
    let cadena = String(d.get('cadena') || '');
    if (cadena === '__otra') cadena = String(d.get('cadenaOtra') || '').trim();
    const pPropio = numero(d.get('precioPropio')), pRival = numero(d.get('precioRival'));
    if (!promotor) return decir('Elige tu nombre.', true);
    if (!siglas) return decir('Elige la tienda.', true);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha > hoy()) return decir('Revisa el día de la foto.', true);
    if (!prod) return decir('Elige nuestro producto.', true);
    if (!fotos.propio.length) return decir('Falta la foto de nuestro producto.', true);
    if (Number.isNaN(pPropio)) return decir('El precio de nuestro producto no es un número.', true);
    if (!cadena) return decir('Elige la cadena del competidor.', true);
    if (pRival == null || Number.isNaN(pRival)) return decir('Escribe el precio del competidor, solo el número.', true);

    boton.disabled = true;
    try {
      const total = fotos.propio.length + fotos.rival.length, archivos = [], lista = [];
      for (const lado of ['propio', 'rival']) {
        for (const f of fotos[lado]) {
          decir(`Preparando foto ${lista.length + 1} de ${total}…`);
          let blob;
          try { blob = await reducir(f.archivo); } catch (e) { throw new Error('IMAGEN'); }
          const c = await Cifrado.cerrarBytes(new Uint8Array(await blob.arrayBuffer())), id = Buzon.idAzar('p');
          archivos.push({ ruta: `fotos/${id}.bin`, bytes: c.archivo, listo: false });
          lista.push({ id, k: c.k, lado, kb: Math.round(c.archivo.length / 1024) });
        }
      }
      const ficha = { v: 1, codigo, siglas, fecha, propio: { precio: pPropio, estrellas: Number(d.get('estPropio')) || null },
        rival: { cadena, producto: String(d.get('prodRival') || '').trim(), precio: pRival, estrellas: Number(d.get('estRival')) || null },
        fotos: lista, nota: String(d.get('nota') || '').trim(), promotor, enviado: ahora() };
      if (!Buzon.validar(ficha)) throw new Error('DATOS');   // lo mismo que revisará la página al recibirlo
      const id = Buzon.idAzar('e');
      archivos.push({ ruta: `envios/${hoy()}_${id}.bin`, bytes: await Buzon.sellarEnvio(ficha, A.pub), listo: false });
      const pendiente = { id, creado: ahora(), resumen: `${prod[1]} · ${siglas} · contra ${cadena}`, archivos };
      await guardarPendiente(pendiente);
      try { localStorage.setItem(NOMBRE, promotor); } catch (e) { /* sin almacenamiento */ }
      decir('Enviando…');
      const error = await subirPendientes(t => decir(t));
      if (error) { await formulario(); const e = $('#pm-pendientes'); if (e) e.scrollIntoView({ block: 'start' }); pintarPendientes(MENSAJES[error] || MENSAJES.RED); }
      else { await formulario(`<b>Enviada.</b> ${esc(prod[1])} en ${esc(siglas)} ya aparece en la página.`); window.scrollTo(0, 0); }
    } catch (e) {
      decir(e.message === 'IMAGEN' ? 'Una de las fotos no se pudo leer. Tómala de nuevo o elige otra.' : e.message === 'DATOS' ? 'Revisa los datos: algún texto es demasiado largo o un precio no es válido.' : 'No se pudo preparar el envío. Intenta de nuevo.', true);
      boton.disabled = false;
    }
  }

  // Sube lo que haya pendiente, de uno en uno y archivo por archivo (primero las fotos, al final la ficha).
  // Devuelve '' si no quedó nada pendiente, o el código del error que lo detuvo.
  let subida = null;   // la subida en curso: una segunda llamada espera a que termine y vuelve a revisar
  function subirPendientes(decir) {
    if (!A) return Promise.resolve('');
    if (subida) return subida.then(() => subirPendientes(decir));
    subida = subirAhora(decir).finally(() => { subida = null; });
    return subida;
  }
  async function subirAhora(decir) {
    subiendo = true;
    let error = '';
    try {
      for (const p of await pendientes()) {
        const total = p.archivos.length;
        for (let i = 0; i < total; i++) {
          const a = p.archivos[i];
          if (a.listo) continue;
          if (decir) decir(`Enviando ${i + 1} de ${total}…`);
          await Buzon.subir(cfg(), a.ruta, a.bytes, 'Envio de un promotor');
          a.listo = true;
          await guardarPendiente(p);
        }
        await terminarPendiente(p);
      }
    } catch (e) { error = e.message || 'RED'; }
    subiendo = false;
    pintarPendientes(error ? MENSAJES[error] || MENSAJES.RED : '');
    pintarUltimos();
    return error;
  }

  // ------------------------------------------------------------ eventos
  document.addEventListener('submit', ev => {
    const f = ev.target, tipo = f.dataset && f.dataset.pmForm;
    if (!tipo) return;
    ev.preventDefault();
    if (tipo === 'envio') { enviar(f); return; }
    if (tipo === 'enlace') {
      const estado = $('.pm-estado', f), clave = claveDe(String(new FormData(f).get('enlace') || ''));
      if (!clave) { estado.textContent = 'Eso no parece el enlace. Cópialo completo del grupo.'; return; }
      estado.textContent = 'Abriendo…';
      abrirCon(clave).then(a => { if (!valido(a)) throw new Error('CLAVE'); A = a; formulario(); subirPendientes(); }, () => { estado.textContent = 'Ese enlace ya no sirve. Pide el enlace nuevo a tu coordinador.'; });
    }
  });
  document.addEventListener('change', ev => {
    const t = ev.target;
    if (t.name === 'promotor' && t.form) { const s = t.form.elements.siglas, antes = s.value; s.innerHTML = opcionesTienda(t.value); s.value = antes; }
    if (t.name === 'cadena') { const o = $('#pm-otra'); if (o) { o.hidden = t.value !== '__otra'; if (!o.hidden) $('input', o).focus(); } }
    if (t.name === 'codigo') { const p = A && A.productos.find(x => String(x[0]) === t.value); document.querySelectorAll('[data-unidad]').forEach(e => { e.textContent = p && p[2] ? `(por ${p[2]})` : ''; }); }
    if (t.dataset && t.dataset.pmFotos) {
      const lado = t.dataset.pmFotos, estado = $('.pm-estado');
      for (const a of [...t.files]) {
        if (fotos[lado].length >= MAX_POR_LADO) break;
        if (!/^image\//.test(a.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(a.name)) { if (estado) estado.textContent = 'Ese archivo no es una foto.'; continue; }
        fotos[lado].push({ archivo: a, url: URL.createObjectURL(a) });
      }
      t.value = '';
      pintarMini(lado);
    }
  });
  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-pm]');
    if (!el) return;
    if (el.dataset.pm === 'recargar') location.reload();
    if (el.dataset.pm === 'reintentar') { pintarPendientes('Subiendo…'); subirPendientes(); }
    if (el.dataset.pm === 'quitar-foto') { const l = el.dataset.lado, f = fotos[l].splice(Number(el.dataset.i), 1)[0]; if (f) URL.revokeObjectURL(f.url); pintarMini(l); }
  });
  window.addEventListener('online', () => { if (A) subirPendientes(); });
  // Con la página abierta, lo pendiente se reintenta solo cada minuto (es lo que prometen los avisos).
  setInterval(async () => { if (A && !subida && (await pendientes()).length) subirPendientes(); }, 60000);

  iniciar();
})();
