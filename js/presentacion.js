'use strict';
// Presentación para el cliente: láminas 16:9 armadas con los datos de un rango de fechas, fotos de
// evidencia que se suben aquí mismo y textos que se pueden corregir antes de presentar o imprimir.
// Las fotos y los textos corregidos se guardan solo en este dispositivo (IndexedDB y localStorage).
const Presentacion = (() => {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDinero = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
  const dinero = v => (v == null ? '' : fmtDinero.format(v));
  const pct = x => (x == null ? '—' : Math.round(x * 100) + ' %');
  const desv = x => (x == null ? '' : (x > 0 ? '+' : '−') + Math.abs(x * 100).toFixed(1) + ' %');
  const F = o => new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', ...o });
  const fecha = (s, o) => F(o).format(Calculo.aFecha(s)).replace(/\./g, '');
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const enLista = l => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1]);
  const nombre = s => String(s || '').toLowerCase().replace(/(^|[\s(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  const recorta = (s, n) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s);
  const frase = s => String(s || '').trim().replace(/^\p{Ll}/u, c => c.toUpperCase());

  const duracion = m => (m < 90 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'));

  const TIPOS = [['antes', 'Antes'], ['despues', 'Después'], ['exhibicion', 'Exhibición adicional'], ['precio', 'Etiqueta de precio'], ['otra', 'Otra evidencia']];
  const ROTULO = Object.fromEntries(TIPOS);

  // Un periodo de lunes a domingo es una semana del año y se nombra con su número, se exporten los chats cada cuando sea.
  const esSemana = (a, b) => Calculo.diaSemana(a) === 0 && b === Calculo.sumar(a, 6);
  const periodoTexto = (a, b) => (esSemana(a, b) ? `Semana ${Calculo.semanaDelAnio(a).n} · ${fechasTexto(a, b).replace(/^D/, 'd')}` : fechasTexto(a, b));
  function fechasTexto(a, b) {
    const A = Calculo.aFecha(a), Bf = Calculo.aFecha(b);
    if (a === b) return `${fecha(a, { day: 'numeric', month: 'long', year: 'numeric' })}`;
    if (A.getUTCFullYear() !== Bf.getUTCFullYear()) return `Del ${fecha(a, { day: 'numeric', month: 'long', year: 'numeric' })} al ${fecha(b, { day: 'numeric', month: 'long', year: 'numeric' })}`;
    if (A.getUTCMonth() !== Bf.getUTCMonth()) return `Del ${fecha(a, { day: 'numeric', month: 'long' })} al ${fecha(b, { day: 'numeric', month: 'long', year: 'numeric' })}`;
    return `Del ${A.getUTCDate()} al ${fecha(b, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  }

  // ------------------------------------------------------------ fotos en este dispositivo
  const Fotos = {
    abrir() {
      return new Promise((ok, no) => {
        const r = indexedDB.open('chequeo-fotos', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('fotos', { keyPath: 'id', autoIncrement: true });
        r.onsuccess = () => ok(r.result);
        r.onerror = () => no(r.error);
      });
    },
    async op(modo, hacer) {
      const bd = await this.abrir();
      return new Promise((ok, no) => {
        const tx = bd.transaction('fotos', modo), res = hacer(tx.objectStore('fotos'));
        tx.oncomplete = () => { bd.close(); ok(res && 'result' in res ? res.result : undefined); };
        tx.onerror = tx.onabort = () => { bd.close(); no(tx.error); };
      });
    },
    todas() { return this.op('readonly', s => s.getAll()); },
    agregar(f) { return this.op('readwrite', s => s.add(f)); },
    async cambiar(id, cambios) { const f = fotos.find(x => x.id === id); if (!f) return; Object.assign(f, cambios); const { url, ...limpia } = f; await this.op('readwrite', s => s.put(limpia)); },
    borrar(id) { return this.op('readwrite', s => s.delete(id)); },
  };

  // Reduce la foto antes de guardarla: 1600 px por el lado largo alcanza para una lámina y pesa poco.
  async function reducir(archivo) {
    const img = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    if (img.close) img.close();
    const blob = await new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('FOTO'))), 'image/jpeg', 0.84));
    return { blob, w: c.width, h: c.height };
  }

  // ------------------------------------------------------------ ajustes y textos
  const leer = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const escribir = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } };
  let cfg = leer('chequeo.presentacion') || {};
  let textos = leer('chequeo.presentacion.textos') || {};
  let ctx = null, fotos = [], cargadas = false, mensaje = '', alta = { tienda: '', tipo: 'antes', fecha: '' };
  const clavePer = () => cfg.desde + '|' + cfg.hasta;
  const texto = (campo, base) => { const v = textos[clavePer() + '|' + campo]; return v == null ? base : v; };

  function rango() {
    const B = ctx.B;
    const fechas = [...B.precios, ...B.visitas, ...B.faltantes].map(x => x.fecha).sort();
    const min = fechas[0] || Calculo.hoy(), max = fechas[fechas.length - 1] || Calculo.hoy();
    // sin fechas elegidas se abre en la semana del año más reciente, de lunes a domingo
    const ok = s => s && /^\d{4}-\d\d-\d\d$/.test(s);
    if (!ok(cfg.desde) && !ok(cfg.hasta)) { cfg.desde = Calculo.lunesDe(max); cfg.hasta = Calculo.sumar(cfg.desde, 6); }
    if (!ok(cfg.desde)) cfg.desde = min;
    if (!ok(cfg.hasta)) cfg.hasta = max;
    if (cfg.hasta < cfg.desde) cfg.hasta = cfg.desde;
    return { min, max };
  }

  // ------------------------------------------------------------ lo más relevante
  // Si la base trae un análisis escrito para exactamente este periodo (db.analisis), se usa ese.
  function analisisGuardado() {
    return (ctx.db.analisis || []).find(a => a.desde === cfg.desde && a.hasta === cfg.hasta) || null;
  }

  function exhibiciones(P) {
    const m = new Map();
    for (const r of P.faltantes.reportes) if (r.categoria === 'EXHIBICIÓN') { if (!m.has(r.siglas)) m.set(r.siglas, { t: r.t, textos: [] }); m.get(r.siglas).textos.push(r.analisis || r.texto); }
    return [...m.values()].sort((a, b) => a.t.siglas.localeCompare(b.t.siglas));
  }

  function hallazgos(P) {
    const g = analisisGuardado();
    if (g && g.relevante && g.relevante.length) return g.relevante;
    const T = P.trabajo, X = P.precios, Fa = P.faltantes, l = [];
    if (T.visitas) l.push(`Se atendieron ${plural(T.tiendas.length, 'tienda', 'tiendas')} en ${plural(T.visitas, 'visita', 'visitas')}; ${T.conEvidencia} tienen evidencia fotográfica de antes y después del acomodo.`);
    const comp = X.vig.filter(p => p.comparable).length;
    if (comp) l.push(`Se revisaron ${plural(X.capturados, 'precio', 'precios')} en ${plural(X.tiendasCaptura, 'tienda', 'tiendas')}: ${pct((comp - X.nFuera) / comp)} está dentro de margen, ${X.arriba} arriba del máximo y ${X.abajo} abajo del mínimo.`);
    const prod = P.productos.filter(p => p.tiendasFuera > 0).sort((a, b) => b.tiendasFuera - a.tiendasFuera || Math.abs(b.dev) - Math.abs(a.dev))[0];
    if (prod) l.push(`${prod.g.producto} sale del margen en ${prod.tiendasFuera} de ${plural(prod.tiendasCaptura, 'tienda que lo revisó', 'tiendas que lo revisaron')}: se encontró entre ${dinero(prod.bajo.v)} y ${dinero(prod.alto.v)}.`);
    const fp = Fa.topProductos[0];
    if (fp) l.push(`Se reportaron ${plural(Fa.agotados + Fa.sinEtiqueta, 'faltante', 'faltantes')} en ${plural(Fa.tiendas, 'tienda', 'tiendas')}. El más repetido es ${fp.g ? fp.g.producto : fp.codigo}, agotado en ${plural(fp.n, 'tienda', 'tiendas')}.`);
    const ex = exhibiciones(P);
    if (ex.length) l.push(`Se lograron exhibiciones o espacios adicionales en ${plural(ex.length, 'tienda', 'tiendas')}: ${enLista(ex.map(e => e.t.nombre || e.t.siglas))}.`);
    return l;
  }

  function pasos(P) {
    const g = analisisGuardado();
    if (g && g.pasos && g.pasos.length) return g.pasos;
    const l = [], Fa = P.faltantes;
    if (Fa.topProductos.length) l.push(`Resurtir los productos con más faltantes: ${enLista(Fa.topProductos.slice(0, 3).map(p => (p.g ? p.g.producto : p.codigo)))}.`);
    if (P.precios.tiendasFuera.length) l.push(`Revisar con gerencia los precios fuera de margen en ${enLista(P.precios.tiendasFuera.slice(0, 3).map(x => x.t.nombre || x.t.siglas))}.`);
    l.push('Mantener la evidencia de antes y después en todas las visitas.');
    return l;
  }

  // ------------------------------------------------------------ piezas de una lámina
  const cifras = lista => `<div class="l-cifras">${lista.map(([v, r]) => `<div><b>${v}</b><span>${r}</span></div>`).join('')}</div>`;
  const sig = s => `<span class="siglas">${esc(s)}</span>`;
  const tiendaTxt = t => `${sig(t.siglas)} ${esc(t.nombre || '')}`;
  const editable = (campo, base, etiqueta) => `<span data-edita="${campo}" contenteditable="plaintext-only" spellcheck="true" aria-label="${etiqueta}">${esc(texto(campo, base))}</span>`;
  function listaEditable(campo, base, etiqueta) {
    const l = texto(campo, base);
    return `<ul class="l-puntos" data-edita="${campo}" data-lista="1" contenteditable="true" spellcheck="true" aria-label="${etiqueta}">${l.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  }
  const barra = (n, max, cls) => `<span class="l-barra"><i class="${cls || ''}" style="width:${(n / Math.max(max, 1) * 100).toFixed(1)}%"></i></span>`;
  // v = foto vertical, h = horizontal: si no coincide con la forma de su casilla se muestra completa, sin recortar
  const forma = f => (f.w && f.h ? (f.w > f.h * 1.1 ? "h" : f.h > f.w * 1.1 ? "v" : "") : "");
  const foto = (f, conRotulo) => `<div class="ft ${forma(f)}"><img src="${f.url}" alt="${esc(ROTULO[f.tipo])} en ${esc(f.tienda || 'tienda')}">${conRotulo ? `<span class="ft-rot ${f.tipo}">${ROTULO[f.tipo]}</span>` : ''}</div>`;
  const pieFoto = f => { const t = ctx.B.tiendas.get(f.tienda); return `${f.tienda ? sig(f.tienda) + ' ' : ''}${esc(t && t.nombre ? t.nombre : '')}<span>${fecha(f.fecha, { day: 'numeric', month: 'long' })}</span>`; };

  function laminas(P) {
    const per = periodoTexto(cfg.desde, cfg.hasta), L = [];
    const T = P.trabajo, X = P.precios, Fa = P.faltantes;
    const enPeriodo = fotos.filter(f => f.fecha >= cfg.desde && f.fecha <= cfg.hasta);
    const cab = t => `<header class="l-cab"><h2>${t}</h2></header>`;

    // 1. Portada
    L.push({ cls: 'portada', html: `<div class="po-etq">
        <p class="po-per">${per}</p>
        <h1>${editable('titulo', 'Reporte de promotoría', 'Título del reporte')}</h1>
        <p class="po-cli">Para ${editable('cliente', 'Zorro Abarrotero', 'Cliente')}</p>
      </div>
      <div class="po-pie"><p>${editable('marcas', 'Benda, Ossaba y Granos del País', 'Quién presenta')}</p>
        <p>Trabajo en tienda, chequeo de precios y faltantes</p></div>` });

    // 2. Lo más relevante
    const comp = X.vig.filter(p => p.comparable).length;
    L.push({ html: cab('Lo más relevante del periodo') + `<div class="l-dos ancho-izq">
        ${listaEditable('relevante', hallazgos(P), 'Puntos más relevantes')}
        ${cifras([[T.tiendas.length, 'tiendas atendidas'], [T.visitas, 'visitas realizadas'], [X.capturados, 'precios revisados'], [comp ? pct((comp - X.nFuera) / comp) : '—', 'de precios dentro de margen'], [Fa.agotados + Fa.sinEtiqueta, 'faltantes reportados']])}
      </div>` });

    // 3. Trabajo en tienda
    // Hasta seis días caben holgados; de siete a diez van apretados, y con más se suman por semana del año.
    const porSemana = T.porDia.length > 10;
    const renglones = !porSemana ? T.porDia.map(d => ({ nom: frase(fecha(d.fecha, { weekday: 'long', day: 'numeric', month: 'long' })), visitas: d.visitas, pie: plural(d.tiendas, 'tienda', 'tiendas') }))
      : [...T.porDia.reduce((m, d) => { const l = Calculo.lunesDe(d.fecha), s = m.get(l) || { lunes: l, visitas: 0, dias: 0 }; s.visitas += d.visitas; s.dias++; return m.set(l, s); }, new Map()).values()]
        .map(s => ({ nom: `Semana ${Calculo.semanaDelAnio(s.lunes).n} · ${fechasTexto(s.lunes, Calculo.sumar(s.lunes, 6)).replace(/^Del /, '').replace(/ de \d{4}$/, '')}`, visitas: s.visitas, pie: plural(s.dias, 'día', 'días') }));
    const maxDia = Math.max(...renglones.map(d => d.visitas), 1);
    L.push({ html: cab('Trabajo de acomodo en tienda') + cifras([[T.tiendas.length, 'tiendas atendidas'], [T.visitas, 'visitas realizadas'], [T.conEvidencia, 'visitas con foto de antes y después'], [T.fotos, 'fotos de anaquel recibidas'], [T.minutos == null ? '—' : duracion(T.minutos), 'promedio en tienda']]) +
      `<div class="l-dos">
        <div><h3>${porSemana ? 'Visitas por semana' : 'Visitas por día'}</h3><ul class="l-filas${renglones.length > 6 ? ' densa' : ''}">${renglones.map(d => `<li><span class="lf-nom">${d.nom}</span>${barra(d.visitas, maxDia, 'tinta')}<b>${d.visitas}</b><small>${d.pie}</small></li>`).join('') || '<li>Sin visitas en el periodo.</li>'}</ul>
          <p class="l-nota">En cada visita el promotor acomoda y llena el anaquel, y lo documenta por WhatsApp: entrada, foto de antes, foto de después, precios, faltantes y salida.</p></div>
        <div><h3>Tiendas atendidas</h3><p class="l-chips">${T.tiendas.slice(0, 44).map(x => `<span>${sig(x.t.siglas)} ${esc(x.t.nombre || '')}</span>`).join('')}${T.tiendas.length > 44 ? `<span>y ${T.tiendas.length - 44} más</span>` : ''}</p></div>
      </div>` });

    // 4. Evidencia de antes y después, por tienda
    const porTienda = new Map();
    for (const f of enPeriodo) if (f.tipo === 'antes' || f.tipo === 'despues') {
      const k = f.tienda + '|' + f.fecha;
      if (!porTienda.has(k)) porTienda.set(k, { antes: [], despues: [] });
      porTienda.get(k)[f.tipo].push(f);
    }
    const pares = [], sueltas = [];
    for (const g of porTienda.values()) {
      const n = Math.min(g.antes.length, g.despues.length);
      for (let i = 0; i < n; i++) pares.push([g.antes[i], g.despues[i]]);
      sueltas.push(...g.antes.slice(n), ...g.despues.slice(n));
    }
    for (let i = 0; i < pares.length; i += 4) {
      const grupo = pares.slice(i, i + 4);
      L.push({ html: cab(`Evidencia de acomodo: antes y después${pares.length > 4 ? ` (${i / 4 + 1} de ${Math.ceil(pares.length / 4)})` : ''}`) +
        `<div class="pares n${grupo.length}" data-caja="${grupo.length <= 2 ? "v" : "h"}">${grupo.map(([a, d]) => `<figure class="par"><div class="par-fotos">${foto(a, true)}${foto(d, true)}</div><figcaption>${pieFoto(a)}</figcaption></figure>`).join('')}</div>` });
    }
    if (!pares.length) L.push({ vacia: true, html: cab('Evidencia de acomodo: antes y después') + '<p class="l-hueco">Sube fotos de «Antes» y «Después» de la misma tienda y el mismo día: aquí se acomodan solas, una junto a la otra. Esta lámina no sale al presentar ni al imprimir mientras esté vacía.</p>' });

    // 5. Exhibiciones adicionales
    const ex = exhibiciones(P), fEx = enPeriodo.filter(f => f.tipo === 'exhibicion');
    if (ex.length || fEx.length) {
      const lista = `<ul class="l-lista ${fEx.length ? '' : 'doble'}">${ex.slice(0, fEx.length ? 6 : 10).map(e => `<li>${tiendaTxt(e.t)}<small>${esc(recorta(frase(e.textos.find(t => t.length > 22) || 'Espacio adicional para nuestros productos.'), 96))}</small></li>`).join('')}</ul>`;
      const total = cifras([[ex.length, ex.length === 1 ? 'tienda con exhibición o espacio adicional' : 'tiendas con exhibición o espacio adicional']]);
      L.push({ html: cab('Exhibiciones y espacios adicionales') + (fEx.length
        ? `<div class="l-dos"><div>${total}${lista}</div><div class="galeria g${Math.min(fEx.length, 4)}" data-caja="${fEx.length === 2 ? "v" : fEx.length > 2 ? "h" : ""}">${fEx.slice(0, 4).map(f => `<figure>${foto(f)}<figcaption>${pieFoto(f)}</figcaption></figure>`).join('')}</div></div>`
        : `${total}${lista}<p class="l-hueco chico no-pres">Las fotos que subas como «Exhibición adicional» aparecen en esta lámina.</p>`) });
      sueltas.push(...fEx.slice(4));
    }

    // 6. Chequeo de precios
    const dentro = comp - X.nFuera, soloArriba = X.fuera.filter(p => p.arriba && !p.abajo).length, soloAbajo = X.fuera.filter(p => p.abajo && !p.arriba).length, ambos = X.nFuera - soloArriba - soloAbajo;
    const razones = [...new Set([...ctx.B.guia.values()].map(g => g.razon))].map(r => {
      const l = X.vig.filter(p => p.comparable && p.g.razon === r);
      return { r, n: l.length, fuera: l.filter(p => p.fuera).length };
    }).filter(x => x.n);
    L.push({ html: cab('Chequeo de precios: dentro y fuera de margen') + (comp ? `<div class="l-dos ancho-izq">
        <div><p class="l-grande"><b>${pct(dentro / comp)}</b> de los precios revisados está dentro de margen.</p>
          <div class="l-apilada" role="img" aria-label="${dentro} dentro de margen, ${soloArriba + ambos} arriba del máximo, ${soloAbajo} abajo del mínimo">
            <i class="dentro" style="flex:${dentro}"></i><i class="arriba" style="flex:${soloArriba + ambos}"></i><i class="abajo" style="flex:${soloAbajo}"></i></div>
          <ul class="l-leyenda"><li class="dentro"><b>${dentro}</b> dentro de margen</li><li class="arriba"><b>${soloArriba + ambos}</b> arriba del máximo</li><li class="abajo"><b>${soloAbajo}</b> abajo del mínimo</li></ul>
          <p class="l-nota">El margen de cada producto va del precio de lista al precio de lista más el margen acordado; aplica igual a menudeo y mayoreo. De cada producto cuenta el último precio capturado en cada tienda.</p></div>
        <div>${cifras([[X.capturados, 'precios revisados'], [X.tiendasCaptura, 'tiendas con chequeo'], [new Set(X.vig.map(p => p.codigo)).size, 'productos distintos']])}
          <h3>Por razón social</h3><ul class="l-filas">${razones.map(x => `<li><span class="lf-nom">${esc(nombre(x.r))}</span>${barra(x.n - x.fuera, x.n, 'dentro')}<b>${pct((x.n - x.fuera) / x.n)}</b><small>${x.n - x.fuera} de ${x.n} dentro</small></li>`).join('')}</ul></div>
      </div>` : '<p class="l-hueco">No hay precios capturados en este periodo.</p>') });

    // 7. Productos y tiendas fuera de margen
    if (X.nFuera) {
      const prods = P.productos.filter(p => p.tiendasFuera > 0).sort((a, b) => b.tiendasFuera - a.tiendasFuera || Math.abs(b.dev) - Math.abs(a.dev)).slice(0, 8);
      const maxT = Math.max(...X.tiendasFuera.map(x => x.n), 1);
      L.push({ html: cab('Precios fuera de margen') + `<div class="l-dos ancho-izq">
          <div><h3>Productos fuera de margen en más tiendas</h3><table class="l-tabla">
            <thead><tr><th>Producto</th><th class="n">Margen</th><th class="n">Encontrado</th><th class="n">Tiendas fuera</th><th class="n">Desviación</th></tr></thead>
            <tbody>${prods.map(p => `<tr><td>${esc(p.g.producto)}</td><td class="n">${dinero(p.g.min) || '—'} a ${dinero(p.g.max) || '—'}</td><td class="n">${dinero(p.bajo.v)}${p.bajo.v === p.alto.v ? '' : ' a ' + dinero(p.alto.v)}</td><td class="n">${p.tiendasFuera} de ${p.tiendasCaptura}</td><td class="n ${p.dev > 0 ? 't-arriba' : 't-abajo'}">${desv(p.dev)}</td></tr>`).join('')}</tbody></table></div>
          <div><h3>Tiendas con más precios fuera de margen</h3><ul class="l-filas">${X.tiendasFuera.slice(0, 8).map(x => `<li><span class="lf-nom">${tiendaTxt(x.t)}</span>${barra(x.n, maxT, 'arriba')}<b>${x.n}</b></li>`).join('')}</ul></div>
        </div>` });
    }
    const fPre = enPeriodo.filter(f => f.tipo === 'precio');
    sueltas.push(...fPre.slice(6));
    if (fPre.length) L.push({ html: cab('Evidencia del chequeo de precios') + `<div class="galeria g${Math.min(fPre.length, 6)}" data-caja="${fPre.length === 3 ? "v" : "h"}">${fPre.slice(0, 6).map(f => `<figure>${foto(f)}<figcaption>${pieFoto(f)}</figcaption></figure>`).join('')}</div>` });

    // 8. Faltantes
    if (Fa.agotados + Fa.sinEtiqueta) {
      const mp = Math.max(...Fa.topProductos.map(p => p.n), 1), mt = Math.max(...Fa.topTiendas.map(t => t.n), 1);
      L.push({ html: cab('Faltantes en tienda') + cifras([[Fa.agotados + Fa.sinEtiqueta, 'faltantes reportados'], [Fa.tiendas, 'tiendas con faltantes'], [Fa.productos, 'productos distintos']]) + `<div class="l-dos">
          <div><h3>Productos agotados en más tiendas</h3><ul class="l-filas">${Fa.topProductos.slice(0, 7).map(p => `<li><span class="lf-nom">${esc(p.g ? p.g.producto : p.codigo)}</span>${barra(p.n, mp, 'tinta')}<b>${p.n}</b><small>${plural(p.n, 'tienda', 'tiendas')}</small></li>`).join('')}</ul></div>
          <div><h3>Tiendas con más faltantes</h3><ul class="l-filas">${Fa.topTiendas.slice(0, 7).map(t => `<li><span class="lf-nom">${tiendaTxt(t.t)}</span>${barra(t.n, mt, 'tinta')}<b>${t.n}</b></li>`).join('')}</ul></div>
        </div>` });
    }

    // 9. Reportes de tienda: se juntan los que dicen lo mismo y van primero los que piden una acción
    const ORDEN = ['SURTIDO', 'ROTACIÓN', 'COMPETENCIA', 'PLAGA', 'CADUCIDAD', 'PRODUCTO DAÑADO', 'PRECIOS Y ETIQUETAS', 'TIENDA', 'TRABAJO EN TIENDA', 'OTRO'];
    const grupos = new Map();
    for (const r of Fa.reportes) {
      if (r.categoria === 'EXHIBICIÓN' && !(r.analisis || r.texto.length > 60)) continue;
      const base = r.analisis || r.texto, k = base.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      if (!grupos.has(k)) grupos.set(k, { cat: r.categoria || 'OTRO', frase: base, cita: r.analisis ? r.texto : '', tiendas: [] });
      const g = grupos.get(k);
      if (!g.tiendas.some(t => t.siglas === r.t.siglas)) g.tiendas.push(r.t);
    }
    const rep = [...grupos.values()].sort((a, b) => (ORDEN.indexOf(a.cat) + 99) % 99 - (ORDEN.indexOf(b.cat) + 99) % 99).slice(0, 6);
    if (rep.length) L.push({ html: cab('Lo que reportan las tiendas') + `<ul class="l-reportes">${rep.map(g => `<li><p class="lr-cat">${esc(frase(g.cat.toLowerCase()))}</p><p class="lr-frase">${esc(recorta(frase(g.frase), 250))}</p><p class="lr-tiendas">${g.tiendas.slice(0, 6).map(t => sig(t.siglas)).join(' ')} ${esc(enLista(g.tiendas.slice(0, 3).map(t => t.nombre || t.siglas)))}${g.tiendas.length > 3 ? ` y ${g.tiendas.length - 3} más` : ''}</p></li>`).join('')}</ul>` });

    // 10. Otras fotos
    sueltas.push(...enPeriodo.filter(f => f.tipo === 'otra'));
    for (let i = 0; i < sueltas.length; i += 6) {
      const g = sueltas.slice(i, i + 6);
      L.push({ html: cab('Más evidencia fotográfica') + `<div class="galeria g${g.length}" data-caja="${g.length === 3 ? "v" : "h"}">${g.map(f => `<figure>${foto(f, f.tipo !== 'otra')}<figcaption>${pieFoto(f)}</figcaption></figure>`).join('')}</div>` });
    }

    // 11. Siguientes pasos
    L.push({ html: cab('Siguientes pasos') + listaEditable('pasos', pasos(P), 'Siguientes pasos') });

    let n = 0;
    const cliente = esc(texto('cliente', 'Zorro Abarrotero'));
    return L.map(l => {
      if (!l.vacia) n++;
      const pie = l.cls === 'portada' ? '' : `<footer class="l-pie"><span>${esc(texto('titulo', 'Reporte de promotoría'))} para ${cliente}</span><span>${per}</span><span>${l.vacia ? '' : n}</span></footer>`;
      return `<section class="lamina ${l.cls || ''} ${l.vacia ? 'vacia' : ''}"><div class="l-in">${l.html}</div>${pie}</section>`;
    }).join('');
  }

  // ------------------------------------------------------------ gestor de fotos
  function gestor(P) {
    const B = ctx.B, vis = P.trabajo.tiendas.map(x => x.t);
    const otras = [...B.tiendas.values()].filter(t => !vis.some(v => v.siglas === t.siglas)).sort((a, b) => a.siglas.localeCompare(b.siglas));
    const opcion = (t, sel) => `<option value="${esc(t.siglas)}" ${sel === t.siglas ? 'selected' : ''}>${esc(t.siglas)} ${esc(t.nombre || '')}</option>`;
    const selTienda = (sel, attrs) => `<select ${attrs}><option value="">Sin tienda</option><optgroup label="Visitadas en el periodo">${vis.map(t => opcion(t, sel)).join('')}</optgroup><optgroup label="Otras">${otras.map(t => opcion(t, sel)).join('')}</optgroup></select>`;
    const selTipo = (sel, attrs) => `<select ${attrs}>${TIPOS.map(([v, r]) => `<option value="${v}" ${sel === v ? 'selected' : ''}>${r}</option>`).join('')}</select>`;
    if (!alta.fecha || alta.fecha < cfg.desde || alta.fecha > cfg.hasta) alta.fecha = cfg.desde;
    const mias = fotos.filter(f => f.fecha >= cfg.desde && f.fecha <= cfg.hasta).sort((a, b) => (a.tienda || '').localeCompare(b.tienda || '') || a.fecha.localeCompare(b.fecha) || a.tipo.localeCompare(b.tipo) || a.id - b.id);
    const fuera = fotos.length - mias.length;
    return `<section class="panel pr-fotos no-imp" aria-labelledby="h-fotos">
      <div class="panel-cab"><h2 id="h-fotos">Fotos de evidencia</h2><span class="nota">${plural(mias.length, 'foto', 'fotos')} en este periodo${fuera ? `; ${fuera} más con otra fecha` : ''}. Se guardan solo en este dispositivo.</span></div>
      <div class="pr-alta" id="pr-suelta">
        <label>Tienda${selTienda(alta.tienda, 'data-pr="alta-tienda"')}</label>
        <label>Qué muestran${selTipo(alta.tipo, 'data-pr="alta-tipo"')}</label>
        <label>Día<input type="date" data-pr="alta-fecha" value="${alta.fecha}" min="${cfg.desde}" max="${cfg.hasta}"></label>
        <label class="boton grande pr-elige">Elegir fotos<input type="file" accept="image/*" multiple data-pr="archivos" hidden></label>
        <p class="nota">Elige primero la tienda y qué muestran; luego las fotos (o arrástralas aquí). Para que salgan una junto a la otra, sube la de «Antes» y la de «Después» con la misma tienda y el mismo día.</p>
      </div>
      <p class="pr-msj" role="status">${esc(mensaje)}</p>
      ${mias.length ? `<ul class="pr-mini">${mias.map(f => `<li><img src="${f.url}" alt="">
          ${selTienda(f.tienda, `data-pr="f-tienda" data-id="${f.id}" aria-label="Tienda de la foto"`)}
          ${selTipo(f.tipo, `data-pr="f-tipo" data-id="${f.id}" aria-label="Qué muestra la foto"`)}
          <input type="date" data-pr="f-fecha" data-id="${f.id}" value="${f.fecha}" aria-label="Día de la foto">
          <button type="button" class="enlace" data-pr="f-borrar" data-id="${f.id}">Quitar</button></li>`).join('')}</ul>` : ''}
    </section>`;
  }

  function cuerpo() {
    const { min, max } = rango();
    const P = Calculo.periodo(ctx.B, cfg.desde, cfg.hasta);
    const g = analisisGuardado();
    mensajeMostrado();
    return `<header class="lema no-imp"><h1>Presentación para el cliente</h1>
        <p>Elige la semana del año que se reporta, o las fechas que quieras. Las láminas se arman solas con las capturas; las fotos y los textos subrayados se pueden cambiar aquí antes de presentar.</p></header>
      <div class="pr-barra no-imp">
        <label>Del<input type="date" data-pr="desde" value="${cfg.desde}"></label>
        <label>al<input type="date" data-pr="hasta" value="${cfg.hasta}"></label>
        <div class="segmentos" role="group" aria-label="Semana del año">${ctx.B.semanas.slice(0, 6).reverse().map(l => `<button type="button" data-pr="semana" data-min="${l}" data-max="${Calculo.sumar(l, 6)}" aria-pressed="${cfg.desde === l && esSemana(cfg.desde, cfg.hasta)}">Semana ${Calculo.semanaDelAnio(l).n}</button>`).join('')}</div>
        <button type="button" class="enlace" data-pr="todo" data-min="${min}" data-max="${max}">Todo lo cargado</button>
        <span class="rt-esp"></span>
        <button type="button" class="b-claro" data-pr="restablecer">Restablecer textos</button>
        <button type="button" class="b-claro" data-pr="imprimir">Imprimir o guardar PDF</button>
        <button type="button" class="boton grande" data-pr="presentar">Presentar</button>
      </div>
      <p class="nota no-imp">${g ? 'Los puntos de «Lo más relevante» y «Siguientes pasos» vienen del análisis escrito para este periodo.' : 'Los puntos de «Lo más relevante» se redactan solos con los datos del periodo; revísalos antes de presentar.'}</p>
      ${gestor(P)}
      <div class="laminas" id="pr-laminas">${laminas(P)}
        <div class="pr-ctl"><button type="button" data-pr="atras" aria-label="Lámina anterior">‹</button><span id="pr-cuenta"></span><button type="button" data-pr="salir">Salir</button></div></div>`;
  }
  let pendiente = '';
  function mensajeMostrado() { mensaje = pendiente; pendiente = ''; }

  function repintar() {
    const v = $('#vista');
    if (!v || !$('#pr-laminas')) return;
    const y = window.scrollY;
    v.innerHTML = cuerpo();
    window.scrollTo(0, y);
  }

  async function cargarFotos() {
    try {
      const l = await Fotos.todas();
      for (const f of fotos) if (f.url) URL.revokeObjectURL(f.url);
      fotos = l.map(f => ({ ...f, url: URL.createObjectURL(f.blob) }));
    } catch (e) { fotos = []; pendiente = 'Este navegador no deja guardar fotos (modo privado o almacenamiento bloqueado).'; }
    cargadas = true;
  }

  async function agregar(archivos) {
    const lista = [...archivos].filter(a => /^image\//.test(a.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(a.name));
    if (!lista.length) return;
    let bien = 0, mal = 0;
    for (const a of lista) {
      try {
        const r = await reducir(a);
        await Fotos.agregar({ fecha: alta.fecha, tienda: alta.tienda, tipo: alta.tipo, blob: r.blob, w: r.w, h: r.h, creado: Date.now() });
        bien++;
      } catch (e) { mal++; }
    }
    await cargarFotos();
    pendiente = `${plural(bien, 'foto agregada', 'fotos agregadas')}${mal ? `; ${plural(mal, 'no se pudo leer', 'no se pudieron leer')} (el formato HEIC de iPhone no siempre abre: conviértela a JPG)` : ''}.`;
    repintar();
  }

  // ------------------------------------------------------------ presentar
  // El modo presentación tapa la ventana con una lámina a la vez. Pide pantalla completa si el
  // navegador la permite; si no, funciona igual dentro de la ventana.
  let actual = 0;
  const visibles = () => [...document.querySelectorAll('#pr-laminas .lamina:not(.vacia)')];
  const presentando = () => { const c = $('#pr-laminas'); return !!c && c.classList.contains('presentando'); };
  function mostrar(i) {
    const l = visibles();
    if (!l.length) return;
    actual = Math.max(0, Math.min(l.length - 1, i));
    l.forEach((x, k) => x.classList.toggle('activa', k === actual));
    const n = $('#pr-cuenta');
    if (n) n.textContent = `${actual + 1} de ${l.length}`;
  }
  function presentar() {
    const c = $('#pr-laminas');
    if (!c) return;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    c.classList.add('presentando');
    document.documentElement.classList.add('pr-fijo');
    mostrar(0);
    try { const p = c.requestFullscreen && c.requestFullscreen(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* se queda dentro de la ventana */ }
  }
  function salir() {
    const c = $('#pr-laminas');
    if (c) c.classList.remove('presentando');
    document.documentElement.classList.remove('pr-fijo');
    document.querySelectorAll('.lamina.activa').forEach(x => x.classList.remove('activa'));
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  }
  let estabaCompleta = false;
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) estabaCompleta = true;
    else if (estabaCompleta) { estabaCompleta = false; if (presentando()) salir(); }
  });
  document.addEventListener('keydown', ev => {
    if (!presentando()) return;
    if (ev.key === 'Escape') { ev.preventDefault(); salir(); return; }
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(ev.key)) { ev.preventDefault(); mostrar(actual + 1); }
    if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(ev.key)) { ev.preventDefault(); mostrar(actual - 1); }
    if (ev.key === 'Home') mostrar(0);
    if (ev.key === 'End') mostrar(1e9);
  });

  // Al imprimir la presentación la hoja se pone en 16:9 sin márgenes (una lámina por hoja). La regla
  // solo existe mientras se imprime, para no cambiar la impresión de las otras secciones.
  window.addEventListener('beforeprint', () => {
    if (!$('#pr-laminas') || $('#pr-pagina')) return;
    const s = document.createElement('style');
    s.id = 'pr-pagina';
    s.textContent = '@page { size: 13.333in 7.52in; margin: 0; }';
    document.head.appendChild(s);
  });
  window.addEventListener('afterprint', () => { const s = $('#pr-pagina'); if (s) s.remove(); });

  // ------------------------------------------------------------ eventos
  document.addEventListener('click', ev => {
    const lam = ev.target.closest('#pr-laminas');
    if (lam && presentando()) {
      if (ev.target.closest('[data-pr="salir"]')) salir();
      else if (ev.target.closest('[data-pr="atras"]')) mostrar(actual - 1);
      else mostrar(actual + (ev.clientX < window.innerWidth / 4 ? -1 : 1));
      return;
    }
    const el = ev.target.closest('[data-pr]');
    if (!el || !ctx) return;
    switch (el.dataset.pr) {
      case 'presentar': presentar(); break;
      case 'imprimir': window.print(); break;
      case 'semana':
      case 'todo': cfg.desde = el.dataset.min; cfg.hasta = el.dataset.max; escribir('chequeo.presentacion', cfg); repintar(); break;
      case 'restablecer': for (const k of Object.keys(textos)) if (k.startsWith(clavePer() + '|')) delete textos[k]; escribir('chequeo.presentacion.textos', textos); pendiente = 'Textos restablecidos.'; repintar(); break;
      case 'f-borrar': Fotos.borrar(Number(el.dataset.id)).then(cargarFotos).then(repintar); break;
    }
  });
  document.addEventListener('change', ev => {
    const el = ev.target;
    if (!el.dataset || !el.dataset.pr || !ctx) return;
    const id = Number(el.dataset.id);
    switch (el.dataset.pr) {
      case 'desde': if (el.value) { cfg.desde = el.value; if (cfg.hasta < cfg.desde) cfg.hasta = cfg.desde; escribir('chequeo.presentacion', cfg); repintar(); } break;
      case 'hasta': if (el.value) { cfg.hasta = el.value; if (cfg.hasta < cfg.desde) cfg.desde = cfg.hasta; escribir('chequeo.presentacion', cfg); repintar(); } break;
      case 'alta-tienda': alta.tienda = el.value; break;
      case 'alta-tipo': alta.tipo = el.value; break;
      case 'alta-fecha': if (el.value) alta.fecha = el.value; break;
      case 'archivos': agregar(el.files); break;
      case 'f-tienda': Fotos.cambiar(id, { tienda: el.value }).then(repintar); break;
      case 'f-tipo': Fotos.cambiar(id, { tipo: el.value }).then(repintar); break;
      case 'f-fecha': if (el.value) Fotos.cambiar(id, { fecha: el.value }).then(repintar); break;
    }
  });
  // Textos corregidos a mano: se guardan por periodo al salir del campo.
  document.addEventListener('focusout', ev => {
    const el = ev.target.closest && ev.target.closest('[data-edita]');
    if (!el || !ctx) return;
    const v = el.dataset.lista ? [...el.querySelectorAll('li')].map(li => li.textContent.trim()).filter(Boolean) : el.textContent.trim();
    if (el.dataset.lista && !v.length) return;
    textos[clavePer() + '|' + el.dataset.edita] = v;
    escribir('chequeo.presentacion.textos', textos);
  });
  document.addEventListener('dragover', ev => { if (ev.target.closest && ev.target.closest('#pr-suelta')) { ev.preventDefault(); ev.target.closest('#pr-suelta').classList.add('encima'); } });
  document.addEventListener('dragleave', ev => { const z = ev.target.closest && ev.target.closest('#pr-suelta'); if (z) z.classList.remove('encima'); });
  document.addEventListener('drop', ev => { if (ev.target.closest && ev.target.closest('#pr-suelta')) { ev.preventDefault(); agregar(ev.dataTransfer.files); } });

  return {
    html(c) { ctx = c; return cuerpo(); },
    async montar() { if (!cargadas) { await cargarFotos(); repintar(); } },
  };
})();
