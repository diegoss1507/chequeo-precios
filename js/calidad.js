'use strict';
// Calidad-precio: fichas que ponen nuestro producto junto al de la competencia, con la foto que tomó el
// promotor y el precio de cada uno. Las fichas viven en la base (db.calidad). Cada foto es un archivo
// aparte en datos/fotos/, cifrado con una llave propia que se guarda dentro de la ficha: así la base no
// engorda y un cambio de clave de acceso no deja fotos sin poder abrirse.
const Calidad = (() => {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDinero = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
  const dinero = v => (v == null ? '' : fmtDinero.format(v));
  const F = o => new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', ...o });
  const fecha = (s, o = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) => (s ? F(o).format(Calculo.aFecha(s)).replace(/\./g, '') : '');
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const momento = s => { const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(s || ''); return m ? ` el ${fecha(m[1], { day: 'numeric', month: 'short' })}${m[2] !== '00:00' ? ', ' + m[2] : ''}` : ''; };
  const nombre =s => esc(String(s || '').toLowerCase().replace(/(^|[\s(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()));
  const sig = s => `<span class="siglas">${esc(s)}</span>`;
  const mayus = s => String(s || '').normalize('NFD').replace(/\p{Mn}/gu, '').toUpperCase().replace(/\s+/g, ' ').trim();

  const CADENAS = Buzon.CADENAS;
  const MAX_FOTOS = 2;          // por lado: la ficha es un par de fotos, no un álbum
  const LADO_LARGO = 1280, CALIDAD_JPEG = 0.75;

  let ctx = null, mensaje = '', observador = null;
  const est = { razon: 'TODAS' };
  const urls = new Map();       // id de foto -> URL lista para <img>

  // Fichas: las de la base más las que enviaron los promotores al buzón. Si un id está en los dos lados manda
  // la base: es la versión que alguien corrigió aquí. Lo del buzón ya viene validado por Buzon.leer.
  const bz = { repo: '', estado: 'no', fichas: [], fotos: new Map(), malas: 0, error: '', cuando: 0, limite: 200, hayMas: false, promesa: null };
  const cfgBuzon = () => (ctx.buzon ? ctx.buzon() : null);
  const enBase = () => (Array.isArray(ctx.db().calidad) ? ctx.db().calidad : []);
  function fichas() {
    const base = enBase();
    if (!bz.fichas.length || !cfgBuzon()) return base;
    const ids = new Set(base.map(f => f.id));
    return [...base, ...bz.fichas.filter(f => !ids.has(f.id))];
  }
  // Lee el buzón (como mucho una vez por minuto, salvo que se pida) y vuelve a pintar al terminar.
  function cargarBuzon(forzar) {
    const c = cfgBuzon();
    if (!c) { bz.estado = 'no'; bz.fichas = []; bz.fotos = new Map(); return null; }
    if (bz.repo !== c.repo) { bz.repo = c.repo; bz.estado = 'no'; bz.fichas = []; bz.fotos = new Map(); bz.limite = 200; }
    if (bz.promesa) return bz.promesa;
    if (!forzar && bz.estado !== 'no' && Date.now() - bz.cuando < 60000) return null;
    if (bz.estado !== 'listo') bz.estado = 'cargando';
    bz.promesa = Buzon.leer(c, bz.limite).then(r => { bz.fichas = r.fichas; bz.fotos = r.fotos; bz.malas = r.malas; bz.hayMas = r.hayMas; bz.estado = 'listo'; bz.error = ''; },
      e => { bz.estado = 'error'; bz.error = e.message; }).then(() => { bz.cuando = Date.now(); bz.promesa = null; refrescar(); });
    return bz.promesa;
  }

  // ------------------------------------------------------------ cálculo
  // Precio de nuestro producto: el que se escribió en la ficha o, si no, la última captura del promotor
  // (en la tienda de la ficha si la tiene; si no, en cualquiera).
  function precioPropio(f) {
    if (f.propio && f.propio.precio != null) return { v: f.propio.precio, origen: 'Precio escrito en la ficha' };
    let ult = null;
    for (const p of ctx.B().precios) {
      if (p.codigo !== f.codigo || (f.siglas && p.siglas !== f.siglas)) continue;
      const v = p.men != null ? p.men : p.may;
      if (v == null) continue;
      if (!ult || p.fecha > ult.fecha || (p.fecha === ult.fecha && (p.hora || '') > (ult.hora || ''))) ult = { v, fecha: p.fecha, hora: p.hora, siglas: p.siglas };
    }
    return ult ? { v: ult.v, origen: `Capturado el ${fecha(ult.fecha, { weekday: 'short', day: 'numeric', month: 'short' })} en ${ult.siglas}` } : null;
  }

  // Compara precio y, si las dos partes tienen calificación, también calidad.
  function veredicto(f, pp) {
    const r = f.rival || {}, cadena = esc(r.cadena || 'la competencia');
    if (!pp || r.precio == null) return { chip: ['nada', 'Falta un precio'], frase: 'Falta un precio para comparar.' };
    const d = (pp.v - r.precio) / r.precio, pct = Math.abs(d * 100).toFixed(1) + ' %';
    const precio = Math.abs(d) < 0.005 ? 0 : d > 0 ? 1 : -1;
    let frase = precio === 0 ? `Nuestro producto cuesta lo mismo que el de ${cadena}` : `Nuestro producto cuesta ${pct} ${precio > 0 ? 'más' : 'menos'} que el de ${cadena}`;
    const a = f.propio && f.propio.estrellas, b = r.estrellas;
    if (!a || !b) {
      return { chip: precio === 0 ? ['nada', 'Mismo precio'] : precio > 0 ? ['arriba', 'Más caro'] : ['bien', 'Más barato'], frase: frase + '.' };
    }
    const cal = a === b ? 0 : a > b ? 1 : -1;
    frase += cal === 0 ? `, con la misma calificación (${a} de 5).` : `, y se calificó ${cal > 0 ? 'mejor' : 'más bajo'} (${a} contra ${b}).`;
    let chip;
    if (cal >= 0 && precio <= 0) chip = ['bien', cal > 0 ? (precio < 0 ? 'Mejor y más barato' : 'Mejor, mismo precio') : (precio < 0 ? 'Igual y más barato' : 'Parejos')];
    else if (cal > 0) chip = ['cat', 'Más caro, mejor calidad'];
    else if (precio > 0) chip = ['arriba', cal === 0 ? 'Más caro, misma calidad' : 'Más caro y menor calidad'];
    else chip = ['abajo', precio < 0 ? 'Más barato, menor calidad' : 'Mismo precio, menor calidad'];
    return { chip, frase };
  }

  // ------------------------------------------------------------ pantalla
  const estrellas = n => (n ? `<p class="cp-estrellas" role="img" aria-label="Calificación: ${n} de 5">${'★'.repeat(n)}<span>${'★'.repeat(5 - n)}</span></p>` : '<p class="cp-estrellas vacia">Sin calificación</p>');

  function fotosDe(f, lado, alt) {
    const l = (f.fotos || []).filter(x => x.lado === lado);
    if (!l.length) return '<div class="cp-foto vacia">Sin foto</div>';
    return l.map(x => `<button type="button" class="cp-foto" data-cp="ver" data-foto="${esc(claveFoto(x.id, x.b))}" aria-label="Ampliar: ${esc(alt)}"><img alt="${esc(alt)}" data-foto-id="${esc(x.id)}" data-k="${esc(x.k)}" data-b="${x.b ? 1 : 0}"></button>`).join('');
  }

  function ficha(f) {
    const g = ctx.B().guia.get(f.codigo), r = f.rival || {};
    const prod = g ? g.producto : f.codigo, unidad = g ? g.unidad : 'unidad';
    const pp = precioPropio(f), v = veredicto(f, pp);
    const t = f.siglas ? ctx.B().tiendas.get(f.siglas) : null;
    const lugar = f.siglas ? `${sig(f.siglas)} ${esc(t && t.nombre ? t.nombre : '')}` : '';
    return `<article class="cp-ficha">
      <header class="cp-cab">
        <div><h3>${esc(prod)}</h3><span class="cp-meta">${esc(f.codigo)}${g ? ' · ' + nombre(g.razon) : ''}</span></div>
        <span class="chip ${v.chip[0]}">${v.chip[1]}</span>
      </header>
      <div class="cp-lados">
        <section class="cp-lado propio">
          <h4>Nuestro producto</h4>
          <p class="cp-sub">En Zorro</p>
          <div class="cp-fotos">${fotosDe(f, 'propio', 'Nuestro producto: ' + prod)}</div>
          ${pp ? `<span class="etq"><small>por ${esc(unidad)}</small><b>${dinero(pp.v)}</b></span>` : '<span class="etq cp-sin"><small>precio</small><b>Sin dato</b></span>'}
          ${estrellas(f.propio && f.propio.estrellas)}
          <p class="cp-origen">${pp ? esc(pp.origen) : 'Sin captura de precio todavía'}</p>
        </section>
        <section class="cp-lado rival">
          <h4>Competencia</h4>
          <p class="cp-sub"><b>${esc(r.cadena || '')}</b>${r.producto ? ' · ' + esc(r.producto) : ''}</p>
          <div class="cp-fotos">${fotosDe(f, 'rival', 'Producto de ' + (r.cadena || 'la competencia'))}</div>
          <span class="etq cp-rival"><small>por ${esc(unidad)}</small><b>${dinero(r.precio)}</b></span>
          ${estrellas(r.estrellas)}
          <p class="cp-origen">Precio escrito en la ficha</p>
        </section>
      </div>
      <p class="cp-frase">${v.frase}</p>
      ${f.nota ? `<p class="cp-nota">${esc(f.nota)}</p>` : ''}
      ${f.promotor ? `<p class="cp-quien">Enviada por ${nombre(f.promotor)}${momento(f.enviado)}${f._bz ? '' : ' · corregida aquí'}</p>` : ''}
      <footer class="cp-pie"><span>${lugar}${lugar ? ' · ' : ''}${fecha(f.fecha)}</span>
        <span><button type="button" class="enlace" data-cp="editar" data-id="${esc(f.id)}">Editar</button> <button type="button" class="enlace" data-cp="quitar" data-id="${esc(f.id)}">Quitar</button></span></footer>
    </article>`;
  }

  // Renglón que dice cómo va la lectura del buzón de promotores.
  function estadoBuzon() {
    if (!cfgBuzon() || bz.estado === 'no') return '';
    const b = (accion, texto) => `<button type="button" class="enlace" data-cp="${accion}">${texto}</button>`;
    if (bz.estado === 'cargando') return '<p class="cp-buzon" role="status">Leyendo las comparativas que enviaron los promotores…</p>';
    if (bz.estado === 'error') {
      return bz.error === 'LLAVE' ? '<p class="ll-aviso" role="alert"><b>La llave del buzón venció o se canceló.</b> Las comparativas de los promotores no se pueden leer y ellos no pueden enviar hasta renovarla. <a href="#llaves">Ir a Llaves</a></p>'
        : `<p class="ll-aviso pronto" role="alert">${esc(ctx.errores[bz.error] || 'No se pudieron leer las comparativas de los promotores.')} ${b('bz-actualizar', 'Reintentar')}</p>`;
    }
    const n = bz.fichas.length;
    return `<p class="cp-buzon" role="status">${n ? plural(n, 'comparativa enviada', 'comparativas enviadas') + ' por promotores.' : 'Los promotores todavía no envían comparativas.'}${
      bz.malas ? ` ${plural(bz.malas, 'envío no se pudo leer y no se muestra', 'envíos no se pudieron leer y no se muestran')}.` : ''} ${b('bz-actualizar', 'Actualizar')}${bz.hayMas ? ' ' + b('bz-mas', 'Cargar anteriores') : ''}</p>`;
  }

  function cuerpo() {
    const B = ctx.B(), todas = fichas();
    const lista = todas.filter(f => { const g = B.guia.get(f.codigo); return est.razon === 'TODAS' || (g && g.razon === est.razon); })
      .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.enviado || '').localeCompare(a.enviado || '') || String(a.codigo).localeCompare(String(b.codigo)));
    const razones = [...new Set([...B.guia.values()].map(g => g.razon))];
    const nProd = new Set(todas.map(f => f.codigo)).size;
    const titulo = todas.length ? `${plural(nProd, 'producto comparado', 'productos comparados')} contra la competencia.` : 'Todavía no hay productos comparados.';
    const sub = 'Cada ficha pone la foto de nuestro producto, tomada por el promotor en tienda, junto a la del competidor, con el precio de cada uno. La calificación es la que puso quien armó la ficha.';
    const aviso = mensaje ? `<p class="rt-aviso" role="status">${esc(mensaje)}</p>` : '';   // se queda hasta la siguiente acción
    const seg = `<div class="segmentos" role="group">${[['TODAS', 'Todas'], ...razones.map(r => [r, nombre(r)])].map(([v, t]) =>
      `<button type="button" data-cp="razon" data-valor="${esc(v)}" aria-pressed="${v === est.razon}">${t}</button>`).join('')}</div>`;
    return `<header class="lema"><h1>${titulo}</h1><p>${sub}</p></header>${ctx.aviso ? ctx.aviso() : ''}${aviso}${estadoBuzon()}
      <div class="cp-barra">${seg}<button type="button" class="boton grande" data-cp="nueva">Agregar comparativa</button></div>
      ${lista.length ? `<div class="cp-rejilla" id="cp-rejilla">${lista.map(ficha).join('')}</div>`
        : `<p class="vacio" id="cp-rejilla">${todas.length ? 'Ninguna comparativa de esta empresa.' : 'Agrega la primera con el botón de arriba: bastan una foto de nuestro producto, una del competidor y sus dos precios.'}</p>`}`;
  }

  function refrescar() { const v = $('#vista'); if (v && $('#cp-rejilla')) { v.innerHTML = cuerpo(); montar(); } }

  // ------------------------------------------------------------ fotos
  // Las fotos de la base están en datos/fotos/; las que enviaron los promotores, en el buzón. De dónde sale
  // cada una lo dice la ficha (fotos[].b), nunca lo que haya en el buzón: quien tiene el enlace de promotores
  // puede subir ahí un archivo con cualquier nombre, y no debe poder tapar una foto de la base.
  const claveFoto = (id, b) => (b ? 'b:' : 'd:') + id;
  async function urlDe(id, k, delBuzon) {
    const clave = claveFoto(id, delBuzon);
    if (urls.has(clave)) return urls.get(clave);
    let buf;
    if (delBuzon) {
      if (bz.promesa) await bz.promesa;
      const enBuzon = cfgBuzon() ? bz.fotos.get(id) : null;
      if (!enBuzon || enBuzon.size > Buzon.MAX_FOTO + 4096) throw new Error('FOTO');   // nadie reduce una foto a más de 1 MB: no se baja
      buf = await Buzon.blob(cfgBuzon(), enBuzon.sha);
    } else {
      const r = await fetch(`${Buzon.RUTAS.fotos}${encodeURIComponent(id)}.bin`);
      if (!r.ok) throw new Error('FOTO');
      buf = await r.arrayBuffer();
    }
    const bytes = await Cifrado.abrirBytes(buf, k);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    urls.set(clave, url);
    return url;
  }

  function pintarFoto(img) {
    if (img.dataset.listo) return;
    img.dataset.listo = '1';
    const delBuzon = img.dataset.b === '1';
    urlDe(img.dataset.fotoId, img.dataset.k, delBuzon).then(u => { img.src = u; }).catch(() => {
      const caja = img.closest('.cp-foto');
      if (caja) { caja.classList.add('vacia'); caja.disabled = true; caja.textContent = delBuzon ? 'No se pudo abrir la foto del buzón' : 'La foto todavía no está publicada'; }
    });
  }

  function montar() {
    if (observador) observador.disconnect();
    const imgs = document.querySelectorAll('img[data-foto-id]');
    if (!('IntersectionObserver' in window)) { imgs.forEach(pintarFoto); return; }
    observador = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { pintarFoto(e.target); observador.unobserve(e.target); } }, { rootMargin: '300px' });
    imgs.forEach(i => observador.observe(i));
  }

  // Reduce la foto en el navegador antes de cifrarla: pesa poco y conserva el detalle del producto.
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

  // ------------------------------------------------------------ formulario
  const numero = s => { const t = String(s || '').replace(/[$\s]/g, '').replace(',', '.'); if (!t) return null; const n = Number(t); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : NaN; };
  const opcionesEstrellas = v => `<option value="">Sin calificar</option>${[5, 4, 3, 2, 1].map(n => `<option value="${n}" ${v === n ? 'selected' : ''}>${n} de 5</option>`).join('')}`;

  function dialogoFicha(f) {
    const B = ctx.B(), nueva = !f;
    f = f || { propio: {}, rival: {}, fotos: [], fecha: Calculo.hoy() };
    const g = f.codigo ? B.guia.get(f.codigo) : null;
    const cuantas = lado => (f.fotos || []).filter(x => x.lado === lado).length;
    const yaTiene = lado => (cuantas(lado) ? ` Ya tiene ${plural(cuantas(lado), 'foto', 'fotos')}; elige otras solo para cambiarlas.` : '');
    const conectado = ctx.conectado();
    ctx.dialogo(`<form data-form="cp-guardar" class="dlg-form cp-form" data-id="${esc(f.id || '')}">
      <h2>${nueva ? 'Agregar comparativa' : 'Editar comparativa'}</h2>
      ${f._bz ? `<p class="nota">La envió ${nombre(f.promotor) || 'un promotor'}. Al guardar, la versión corregida queda en la base y es la que se muestra; sus fotos siguen en el buzón.</p>` : ''}
      <label class="campo">Nuestro producto<input name="producto" list="cp-productos" value="${g ? esc(g.codigo + ' · ' + g.producto) : ''}" placeholder="Código o nombre de la guía" autocomplete="off" required></label>
      <datalist id="cp-productos">${[...B.guia.values()].map(x => `<option value="${esc(x.codigo + ' · ' + x.producto)}">`).join('')}</datalist>
      <div class="cp-par">
        <label class="campo">Tienda donde se tomó<input name="siglas" list="cp-tiendas" maxlength="3" value="${esc(f.siglas || '')}" placeholder="Siglas (opcional)" autocomplete="off"></label>
        <label class="campo">Día<input type="date" name="fecha" value="${esc(f.fecha || '')}" required></label>
      </div>
      <datalist id="cp-tiendas">${[...B.tiendas.values()].sort((a, b) => a.siglas.localeCompare(b.siglas)).map(t => `<option value="${esc(t.siglas)}">${esc(t.nombre)}</option>`).join('')}</datalist>
      <fieldset class="cp-grupo"><legend>Nuestro producto, en Zorro</legend>
        <label class="campo">Foto del promotor (hasta ${MAX_FOTOS})<input type="file" name="fotoPropio" accept="image/*" multiple ${nueva ? 'required' : ''}></label>
        <p class="nota">Se reduce y se cifra antes de subir.${yaTiene('propio')}</p>
        <div class="cp-par">
          <label class="campo">Precio<input name="precioPropio" inputmode="decimal" value="${f.propio.precio != null ? f.propio.precio : ''}" placeholder="Vacío: última captura" autocomplete="off"></label>
          <label class="campo">Calificación<select name="estPropio">${opcionesEstrellas(f.propio.estrellas)}</select></label>
        </div>
      </fieldset>
      <fieldset class="cp-grupo"><legend>Competencia</legend>
        <div class="cp-par">
          <label class="campo">Cadena<input name="cadena" list="cp-cadenas" value="${esc(f.rival.cadena || '')}" autocomplete="off" required></label>
          <label class="campo">Producto<input name="prodRival" value="${esc(f.rival.producto || '')}" placeholder="Como está en su anaquel" autocomplete="off" ${f.promotor ? '' : 'required'}></label>
        </div>
        <datalist id="cp-cadenas">${CADENAS.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
        <label class="campo">Foto (hasta ${MAX_FOTOS})<input type="file" name="fotoRival" accept="image/*" multiple></label>
        ${yaTiene('rival') ? `<p class="nota">${yaTiene('rival').trim()}</p>` : ''}
        <div class="cp-par">
          <label class="campo">Precio<input name="precioRival" inputmode="decimal" value="${f.rival.precio != null ? f.rival.precio : ''}" autocomplete="off" required></label>
          <label class="campo">Calificación<select name="estRival">${opcionesEstrellas(f.rival.estrellas)}</select></label>
        </div>
      </fieldset>
      <label class="campo">Nota (opcional)<input name="nota" maxlength="160" value="${esc(f.nota || '')}" autocomplete="off"></label>
      <p class="nota">Los dos precios van en la misma unidad que usa la guía para ese producto (kilo o pieza). Si el competidor vende otra presentación, convierte su precio antes de escribirlo.</p>
      <p class="dlg-estado" role="status"></p>
      <div class="dlg-botones">
        <button type="button" class="b-claro" data-accion="dlg-cerrar">Cancelar</button>
        <button type="submit" name="via" value="archivo" class="b-claro">Descargar archivos</button>
        ${conectado ? '<button type="submit" name="via" value="github" class="boton">Guardar y publicar</button>'
          : '<button type="button" class="boton" data-accion="gh-conectar">Conectar con GitHub para guardar</button>'}
      </div>
      <p class="nota">${conectado ? 'Guardar y publicar deja la ficha a la vista de todos en uno o dos minutos.' : 'Sin conectar, se descargan la base y las fotos ya cifradas para entregarlas a quien publica.'}</p>
    </form>`);
  }

  const nuevoId = () => 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  async function guardar(form, via) {
    const d = new FormData(form), B = ctx.B(), estado = $('.dlg-estado', form), botones = form.querySelectorAll('button');
    const error = t => { estado.textContent = t; };
    const texto = mayus(d.get('producto')), cod = texto.split(' · ')[0].split(' ')[0];
    const g = B.guia.get(String(d.get('producto')).split(' · ')[0].trim()) || B.guia.get(cod) || [...B.guia.values()].find(x => mayus(x.producto) === texto);
    if (!g) return error('Elige un producto de la guía.');
    const siglas = mayus(d.get('siglas')).replace(/[^A-Z0-9]/g, '');
    if (siglas && !/^[A-Z0-9]{3}$/.test(siglas)) return error('Las siglas de la tienda son tres letras o números.');
    const fechaF = String(d.get('fecha') || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaF)) return error('Elige el día en que se tomó la foto.');
    const pPropio = numero(d.get('precioPropio')), pRival = numero(d.get('precioRival'));
    if (Number.isNaN(pPropio)) return error('El precio de nuestro producto no es un número.');
    if (pRival == null || Number.isNaN(pRival)) return error('Escribe el precio del competidor, solo el número.');
    const cadena = String(d.get('cadena') || '').trim(), prodRival = String(d.get('prodRival') || '').trim();
    // En el teléfono el nombre del producto del competidor es opcional: al corregir un envío no se exige.
    const dePromotor = !!(form.dataset.id && (fichas().find(x => x.id === form.dataset.id) || {}).promotor);
    if (!cadena || (!prodRival && !dePromotor)) return error(dePromotor ? 'Escribe la cadena del competidor.' : 'Escribe la cadena y el producto del competidor.');
    const esFoto = a => a && a.size > 0 && (/^image\//.test(a.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(a.name));
    const archivos = { propio: d.getAll('fotoPropio').filter(esFoto), rival: d.getAll('fotoRival').filter(esFoto) };
    if (archivos.propio.length > MAX_FOTOS || archivos.rival.length > MAX_FOTOS) return error(`Son hasta ${MAX_FOTOS} fotos de cada lado.`);
    const anterior = form.dataset.id ? fichas().find(x => x.id === form.dataset.id) : null;
    if (!anterior && !archivos.propio.length) return error('Elige al menos una foto de nuestro producto.');

    botones.forEach(b => { b.disabled = true; });
    try {
      // 1. fotos nuevas: reducir, cifrar y subir (o descargar)
      const nuevas = [];
      for (const lado of ['propio', 'rival']) {
        for (const a of archivos[lado]) {
          estado.textContent = `Preparando foto ${nuevas.length + 1} de ${archivos.propio.length + archivos.rival.length}…`;
          let blob;
          try { blob = await reducir(a); } catch (e) { throw new Error('IMAGEN'); }
          const c = await Cifrado.cerrarBytes(new Uint8Array(await blob.arrayBuffer()));
          const id = nuevoId();
          await ctx.subirFoto(id, c.archivo, via);
          urls.set(claveFoto(id, false), URL.createObjectURL(blob));
          nuevas.push({ id, k: c.k, lado, kb: Math.round(c.archivo.length / 1024) });
        }
      }
      // 2. la ficha: un lado conserva sus fotos si no se eligieron otras
      const conserva = lado => (anterior && !archivos[lado].length ? (anterior.fotos || []).filter(x => x.lado === lado) : []);
      const fichaNueva = {
        id: anterior ? anterior.id : nuevoId(), codigo: g.codigo, siglas, fecha: fechaF,
        propio: { precio: pPropio, estrellas: Number(d.get('estPropio')) || null },
        rival: { cadena, producto: prodRival, precio: pRival, estrellas: Number(d.get('estRival')) || null },
        fotos: [...conserva('propio'), ...conserva('rival'), ...nuevas],
        nota: String(d.get('nota') || '').trim(),
      };
      // Una ficha que envió un promotor conserva quién y cuándo; sus fotos llevan la marca de que están en el buzón.
      if (anterior && anterior.promotor) { fichaNueva.promotor = anterior.promotor; fichaNueva.enviado = anterior.enviado || ''; }
      estado.textContent = via === 'github' ? 'Guardando en GitHub…' : 'Preparando la base…';
      await ctx.guardar(db => {
        const l = Array.isArray(db.calidad) ? db.calidad : (db.calidad = []);
        const i = l.findIndex(x => x.id === fichaNueva.id);
        if (i >= 0) l[i] = fichaNueva; else l.push(fichaNueva);
      }, via);
      ctx.cerrarDialogo();
      mensaje = via === 'github' ? 'Comparativa guardada y publicada. Los demás la verán en uno o dos minutos.'
        : `Se descargaron base.js${nuevas.length ? ' y ' + plural(nuevas.length, 'foto cifrada', 'fotos cifradas') : ''}. La base va en la carpeta datos y las fotos en datos/fotos; mientras no se publiquen, al recargar no verás la ficha.`;
      refrescar();
    } catch (e) {
      estado.textContent = e.message === 'IMAGEN' ? 'Una de las fotos no se pudo leer. Prueba con JPG o PNG.' : (ctx.errores[e.message] || 'No se pudo guardar. Intenta de nuevo.');
      botones.forEach(b => { b.disabled = false; });
    }
  }

  // ¿La ficha nació en el buzón? Se sabe por la ficha misma (su id es el nombre del archivo del envío), no por
  // lo que se haya alcanzado a leer del buzón: una ficha corregida aquí sigue teniendo su envío original allá,
  // aunque en este momento el buzón no se haya podido leer o el envío sea de los antiguos.
  const esDelBuzon = f => !!f && (!!f._bz || /^\d{4}-\d{2}-\d{2}_[a-z0-9]{6,40}$/.test(String(f.id || '')));

  function dialogoQuitar(f) {
    const g = ctx.B().guia.get(f.codigo), conectado = ctx.conectado(), original = esDelBuzon(f) && !!cfgBuzon();
    const que = `${esc(g ? g.producto : f.codigo)} contra ${esc((f.rival || {}).cadena || 'la competencia')}, del ${fecha(f.fecha)}.`;
    // Lo que envió un promotor se borra del buzón de verdad y al momento: solo con la página conectada.
    if (original) {
      ctx.dialogo(`<form data-form="cp-quitar" class="dlg-form" data-id="${esc(f.id)}">
        <h2>Quitar la comparativa</h2>
        <p>${que} La envió ${nombre(f.promotor) || 'un promotor'}. Se borra del buzón con sus fotos y deja de verse para todos. No se puede deshacer desde la página.</p>
        <p class="dlg-estado" role="status"></p>
        <div class="dlg-botones">
          <button type="button" class="b-claro" data-accion="dlg-cerrar">Cancelar</button>
          ${conectado ? '<button type="submit" name="via" value="github" class="boton">Quitar del buzón</button>' : '<button type="button" class="boton" data-accion="gh-conectar">Conectar con GitHub para quitar</button>'}
        </div>
        ${conectado ? '' : '<p class="nota">Quitar lo que envió un promotor lo borra al momento, así que solo se hace desde un dispositivo conectado.</p>'}
      </form>`);
      return;
    }
    ctx.dialogo(`<form data-form="cp-quitar" class="dlg-form" data-id="${esc(f.id)}">
      <h2>Quitar la comparativa</h2>
      <p>${que} Deja de verse en la página; sus fotos cifradas quedan en el repositorio.</p>
      <p class="dlg-estado" role="status"></p>
      <div class="dlg-botones">
        <button type="button" class="b-claro" data-accion="dlg-cerrar">Cancelar</button>
        <button type="submit" name="via" value="archivo" class="b-claro">Quitar y descargar la base</button>
        ${conectado ? '<button type="submit" name="via" value="github" class="boton">Quitar y publicar</button>' : ''}
      </div>
    </form>`);
  }

  // Quita del buzón una ficha que nació ahí. Primero el envío (mirando el buzón en este momento, no lo que se
  // leyó antes): si el buzón no se puede leer no se quita nada, y así una ficha corregida nunca se borra de la
  // base dejando vivo su original. Después la copia corregida de la base, y al final las fotos.
  async function quitarDelBuzon(id, via, decir) {
    const c = cfgBuzon(), corregida = enBase().find(x => x.id === id), cargada = bz.fichas.find(x => x.id === id);
    decir('Buscando el envío en el buzón…');
    const a = await Buzon.arbol(c), envio = a.envios.find(e => e.id === id);
    if (envio) { decir('Borrando del buzón…'); await Buzon.borrar(c, envio.ruta, envio.sha, 'Quita una comparativa desde la pagina'); }
    bz.fichas = bz.fichas.filter(x => x.id !== id);
    if (corregida) { decir('Guardando en GitHub…'); await ctx.guardar(db => { db.calidad = (db.calidad || []).filter(x => x.id !== id); }, via); }
    // Fotos: solo las de esta ficha que ninguna otra usa (un envío falso puede nombrar fotos ajenas), y solo
    // cuando se tienen a la vista todas las fichas del buzón. Si no, se quedan: una foto suelta no estorba.
    if (bz.estado !== 'listo' || bz.hayMas) return;
    const deOtras = new Set(fichas().filter(x => x.id !== id).flatMap(x => (x.fotos || []).map(y => y.id)));
    const suyas = new Set([...((corregida && corregida.fotos) || []), ...((cargada && cargada.fotos) || [])].filter(x => x.b).map(x => x.id));
    for (const fid of suyas) {
      const m = a.fotos.get(fid);
      if (!m || deOtras.has(fid)) continue;
      try { await Buzon.borrar(c, m.ruta, m.sha, 'Quita una foto de una comparativa desde la pagina'); bz.fotos.delete(fid); } catch (e) { /* la ficha ya no se ve */ }
    }
  }

  async function quitar(form, via) {
    const id = form.dataset.id, estado = $('.dlg-estado', form), botones = form.querySelectorAll('button');
    const original = esDelBuzon(fichas().find(x => x.id === id)) && !!cfgBuzon();
    if (original && via !== 'github') return;
    botones.forEach(b => { b.disabled = true; });
    estado.textContent = via === 'github' ? 'Guardando en GitHub…' : 'Preparando la base…';
    try {
      if (original) await quitarDelBuzon(id, via, t => { estado.textContent = t; });
      else await ctx.guardar(db => { db.calidad = (db.calidad || []).filter(x => x.id !== id); }, via);
      ctx.cerrarDialogo();
      mensaje = original ? 'Comparativa quitada del buzón.' : via === 'github' ? 'Comparativa quitada y publicada.' : 'Se descargó base.js sin esa comparativa. Mientras no se publique, al recargar la seguirás viendo.';
      refrescar();
    } catch (e) {
      const delBuzon = { LLAVE: 'La llave del buzón venció o se canceló, así que no se pudo quitar. Renuévala en la sección Llaves e intenta de nuevo.', REPO: 'No se pudo leer el buzón, así que no se quitó nada. Revisa en la sección Llaves que el buzón siga activo.' };
      estado.textContent = (original && delBuzon[e.message]) || ctx.errores[e.message] || 'No se pudo guardar. Intenta de nuevo.';
      botones.forEach(b => { b.disabled = false; });
    }
  }

  function ver(boton) {
    const url = urls.get(boton.dataset.foto);
    if (!url) return;
    const img = boton.querySelector('img');
    ctx.dialogo(`<div class="cp-ver"><img src="${url}" alt="${esc(img ? img.alt : 'Foto')}"><div class="dlg-botones"><button type="button" class="boton" data-accion="dlg-cerrar">Cerrar</button></div></div>`);
  }

  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-cp]');
    if (!el || !ctx || !$('#cp-rejilla')) return;
    const f = el.dataset.id ? fichas().find(x => x.id === el.dataset.id) : null;
    if (el.dataset.cp !== 'ver') mensaje = '';
    switch (el.dataset.cp) {
      case 'razon': est.razon = el.dataset.valor; refrescar(); break;
      case 'nueva': dialogoFicha(null); break;
      case 'editar': if (f) dialogoFicha(f); break;
      case 'quitar': if (f) dialogoQuitar(f); break;
      case 'ver': ver(el); break;
      case 'bz-actualizar': cargarBuzon(true); if (bz.estado === 'error') bz.estado = 'cargando'; refrescar(); break;
      case 'bz-mas': bz.limite += 200; cargarBuzon(true); break;
    }
  });
  document.addEventListener('submit', ev => {
    const f = ev.target, tipo = f.dataset && f.dataset.form;
    if (tipo !== 'cp-guardar' && tipo !== 'cp-quitar') return;
    ev.preventDefault();
    const via = ev.submitter && ev.submitter.value === 'github' ? 'github' : 'archivo';
    if (tipo === 'cp-guardar') guardar(f, via); else quitar(f, via);
  });

  return {
    html(c) { ctx = c; mensaje = ''; cargarBuzon(false); return cuerpo(); },
    montar,
  };
})();
