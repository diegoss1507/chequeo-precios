'use strict';
// Mapa de tiendas. Cada tienda es una marca con sus siglas. Se colorea por precio (contra el margen de la
// guía cuando se elige un producto, o por cuántos productos salen del margen cuando se ven todos) o por
// faltantes (un semáforo según cuántos productos tiene agotados la tienda en la semana, o si le falta el
// producto elegido). Las dos vistas se pueden limitar a una razón social.
// Al abrir una tienda se ve el último precio de cada producto, o sus productos agotados.
// Las ubicaciones viven en la base (db.ubicaciones: siglas -> [latitud, longitud, 1 si es aproximada]).
const Mapa = (() => {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDinero = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
  const dinero = v => (v == null ? '' : fmtDinero.format(v));
  const desv = x => (x > 0 ? '+' : '−') + Math.abs(x * 100).toFixed(1) + ' %';
  const F = o => new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', ...o });
  const fecha = (s, o) => F(o).format(Calculo.aFecha(s)).replace(/\./g, '');
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const nombre = s => esc(String(s || '').toLowerCase().replace(/(^|[\s(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()));
  const sig = s => `<span class="siglas">${esc(s)}</span>`;
  const orden = (a, b) => a.fecha.localeCompare(b.fecha) || (a.hora || '').localeCompare(b.hora || '') || a.i - b.i;
  function semanaTxt(f) {
    const l = Calculo.lunesDe(f), a = Calculo.aFecha(l), b = Calculo.aFecha(Calculo.sumar(l, 6));
    const m = d => F({ month: 'short' }).format(d).replace(/\./g, '');
    return `${a.getUTCMonth() === b.getUTCMonth() ? a.getUTCDate() : a.getUTCDate() + ' ' + m(a)} al ${b.getUTCDate()} ${m(b)} ${b.getUTCFullYear()}`;
  }
  const numSemana = f => 'Semana ' + Calculo.semanaDelAnio(f).n;   // la semana del año de esa fecha

  // colores: verde dentro de margen, rojos arriba, azules abajo, ámbar y naranja para la vista general
  const C = {
    gris: ['#C9CFC9', '#12241D'], verde: ['#1A7A4F', '#fff'], verde2: ['#A5DBA9', '#12241D'], ambar: ['#FFD42A', '#12241D'], naranja: ['#E0731A', '#fff'],
    rojo1: ['#E58A77', '#12241D'], rojo2: ['#BF3119', '#fff'], rojo3: ['#7E1D0D', '#fff'],
    azul1: ['#8FB0E6', '#12241D'], azul2: ['#1B58B4', '#fff'], azul3: ['#0F3470', '#fff'],
    rel: [['#FFF4C2', '#12241D'], ['#FFD42A', '#12241D'], ['#E0A100', '#12241D'], ['#B26A00', '#fff'], ['#6E3B00', '#fff']],
  };
  // clase del chip, texto largo y texto corto (para el panel angosto)
  const ESTADOS = {
    'ARRIBA DEL MÁXIMO': ['arriba', 'Arriba del máximo', 'Arriba'], 'ABAJO DEL MÍNIMO': ['abajo', 'Abajo del mínimo', 'Abajo'], 'ARRIBA Y ABAJO': ['ambos', 'Arriba y abajo', 'Ambos'],
    'DENTRO DEL RANGO': ['bien', 'Dentro de margen', 'En margen'], 'SIN REFERENCIA': ['nada', 'Sin margen en la guía', 'Sin margen'], 'NO ESTÁ EN LA GUÍA': ['nada', 'No está en la guía', 'Sin guía'], 'SIN PRECIO': ['nada', 'Sin precio', 'Sin precio'],
  };

  let ctx = null, mapa = null, marcas = new Map(), D = null, rangoRel = null, mensaje = '';
  // modo: qué colorea el mapa ('precios' o 'faltantes'). razon: '' = todas las razones sociales.
  const est = { sel: null, modo: 'precios', razon: '', producto: '', tipo: 'men', semana: '', moviendo: null, cambios: {} };
  const ubic = s => est.cambios[s] || (ctx.db().ubicaciones || {})[s] || null;
  const tienda = s => ctx.B().tiendas.get(s) || { siglas: s, nombre: '', equipo: '', promotores: [] };
  const enFal = () => est.modo === 'faltantes';
  // razones sociales de la guía, en el orden de la pestaña de faltantes, y su nombre para mostrar
  function razones() {
    const o = ctx.ordenRazon || [], lugar = r => { const i = o.indexOf(r); return i < 0 ? o.length : i; };
    return [...new Set([...ctx.B().guia.values()].map(g => g.razon).filter(Boolean))].sort((a, b) => lugar(a) - lugar(b) || a.localeCompare(b, 'es'));
  }
  const rs = r => (ctx.razonSocial ? ctx.razonSocial(r) : nombre(r));
  const deRazon = () => (est.razon ? ' de ' + rs(est.razon) : '');

  // ------------------------------------------------------------ faltantes
  // Semáforo de verde fuerte (sin faltantes) a rojo. Cada corte es hasta cuántos productos agotados llega ese
  // color; con una razón social se cuentan solo sus productos y con todas juntas la escala es más amplia.
  const SEM = [C.verde, C.verde2, C.ambar, C.naranja, C.rojo2];
  const CORTES = { una: [2, 5, 9], todas: [4, 9, 14] };
  const cortes = () => (est.razon ? CORTES.una : CORTES.todas);
  const nivel = n => { if (!n) return 0; const c = cortes(); return n <= c[0] ? 1 : n <= c[1] ? 2 : n <= c[2] ? 3 : 4; };
  // Los faltantes van siempre por semana: sin semana elegida, la más reciente.
  const semFal = () => est.semana || ctx.B().semanas[0];
  const semFalTxt = () => numSemana(semFal()).toLowerCase();
  // Faltantes de una semana, con la misma cuenta que la pestaña «Faltantes y reportes» (el último aviso de cada
  // producto por tienda): por tienda, sus productos agotados; «vigente» = venía en su lista más reciente.
  let cacheFal = { B: null, m: new Map() };
  function datosFal(lunes) {
    const B = ctx.B();
    if (cacheFal.B !== B) cacheFal = { B, m: new Map() };
    if (!cacheFal.m.has(lunes)) {
      const domingo = Calculo.sumar(lunes, 6), X = Calculo.semana(B, lunes).faltantes;
      const porTienda = new Map(), ultima = new Map(), visitadas = new Set();
      for (const r of X.razones) for (const t of X.porRazon(r).tiendas) {
        const s = t.lista[0].siglas;
        if (!porTienda.has(s)) porTienda.set(s, []);
        porTienda.get(s).push(...t.lista);
        ultima.set(s, t.ultima);
      }
      for (const v of B.visitas) if (v.fecha >= lunes && v.fecha <= domingo) visitadas.add(v.siglas);
      for (const f of X.lista) visitadas.add(f.siglas);
      cacheFal.m.set(lunes, { porTienda, ultima, visitadas });
    }
    return cacheFal.m.get(lunes);
  }
  // productos agotados de una tienda en la semana elegida, de la razón social elegida
  const falTienda = s => (datosFal(semFal()).porTienda.get(s) || []).filter(f => !est.razon || f.g.razon === est.razon);
  // Semanas seguidas, contando la elegida, en que el producto salió agotado en la tienda. Una semana sin
  // visita no cuenta ni corta la racha. Mira hasta doce semanas atrás.
  function racha(siglas, codigo) {
    const sem = ctx.B().semanas;
    let n = 0;
    for (let i = sem.indexOf(semFal()), k = 0; i >= 0 && i < sem.length && k < 12; i++, k++) {
      const d = datosFal(sem[i]);
      if (!d.visitadas.has(siglas)) continue;
      if ((d.porTienda.get(siglas) || []).some(f => f.codigo === codigo)) n++; else break;
    }
    return n;
  }
  function pintaFal(siglas) {
    if (!datosFal(semFal()).visitadas.has(siglas)) return { c: C.gris, sin: true, peso: 0, n: 0 };
    const l = falTienda(siglas);
    if (est.producto) {
      const f = l.find(x => x.codigo === est.producto);
      if (!f) return { c: SEM[0], peso: 1, n: 0 };
      if (!f.vigente) return { c: SEM[2], peso: 2, n: 1 };
      const r = racha(siglas, est.producto);
      return r >= 2 ? { c: SEM[4], rot: r + ' sem', peso: 4 + Math.min(r, 50) / 100, n: 1 } : { c: SEM[3], peso: 3, n: 1 };
    }
    const n = l.length;
    return { c: SEM[nivel(n)], rot: n ? String(n) : '', peso: 1 + nivel(n) + Math.min(n, 99) / 100, n };
  }

  // ------------------------------------------------------------ datos
  // Capturas de cada tienda y producto dentro del filtro de semana, de la más vieja a la más nueva.
  function calcular() {
    const B = ctx.B(), hasta = est.semana ? Calculo.sumar(est.semana, 6) : null;
    // el producto elegido tiene que ser de la razón social elegida
    if (est.producto && est.razon && (B.guia.get(est.producto) || {}).razon !== est.razon) est.producto = '';
    D = new Map();
    for (const p of B.precios) {
      if (est.semana && (p.fecha < est.semana || p.fecha > hasta)) continue;
      if (est.razon && (B.guia.get(p.codigo) || {}).razon !== est.razon) continue;
      if (!D.has(p.siglas)) D.set(p.siglas, new Map());
      const m = D.get(p.siglas);
      if (!m.has(p.codigo)) m.set(p.codigo, []);
      m.get(p.codigo).push(p);
    }
    for (const m of D.values()) for (const l of m.values()) l.sort(orden);
    rangoRel = null;
    if (est.producto) {
      const vs = [];
      for (const m of D.values()) { const l = m.get(est.producto); if (l) { const v = valor(l[l.length - 1]); if (v != null) vs.push(v); } }
      if (vs.length) rangoRel = [Math.min(...vs), Math.max(...vs)];
    }
  }
  const valor = p => (est.tipo === 'may' ? (p.may != null ? p.may : p.men) : (p.men != null ? p.men : p.may));

  // Color y rótulo de una tienda según lo que se esté viendo.
  function pinta(siglas) {
    if (enFal()) return pintaFal(siglas);
    const B = ctx.B(), caps = D.get(siglas);
    if (est.producto) {
      const l = caps && caps.get(est.producto);
      const v = l ? valor(l[l.length - 1]) : null;
      if (v == null) return { c: C.gris, sin: true, peso: 0 };
      const g = B.guia.get(est.producto);
      if (g && (g.min != null || g.max != null)) {
        if (g.max != null && v > g.max + 1e-9) { const d = (v - g.max) / g.max; return { c: d > 0.15 ? C.rojo3 : d > 0.05 ? C.rojo2 : C.rojo1, rot: dinero(v), peso: 3 }; }
        if (g.min != null && v < g.min - 1e-9) { const d = (g.min - v) / g.min; return { c: d > 0.15 ? C.azul3 : d > 0.05 ? C.azul2 : C.azul1, rot: dinero(v), peso: 3 }; }
        return { c: C.verde, rot: dinero(v), peso: 2 };
      }
      const [lo, hi] = rangoRel;
      const k = hi > lo ? Math.min(4, Math.floor((v - lo) / (hi - lo) * 5)) : 2;
      return { c: C.rel[k], rot: dinero(v), peso: 2 };
    }
    if (!caps) return { c: C.gris, sin: true, peso: 0 };
    let comp = 0, fuera = 0;
    for (const [cod, l] of caps) { const e = Calculo.evaluar(l[l.length - 1], B.guia.get(cod) || null); if (e.comparable) { comp++; if (e.fuera) fuera++; } }
    if (!comp) return { c: C.gris, peso: 1 };
    const r = fuera / comp;
    return { c: r === 0 ? C.verde : r <= 1 / 3 ? C.ambar : r <= 2 / 3 ? C.naranja : C.rojo2, rot: fuera ? String(fuera) : '', peso: 2 + r };
  }

  // ------------------------------------------------------------ pantalla
  function leyenda() {
    const B = ctx.B(), it = (c, t) => `<li><i style="background:${c[0]}"></i>${t}</li>`;
    if (enFal()) {
      const sem = `${numSemana(semFal())} (${semanaTxt(semFal())})`;
      if (est.producto) return `<ul class="mp-ley">${it(SEM[0], 'Sin aviso de agotado')}${it(SEM[2], 'Se avisó, pero ya no venía en la última lista')}${it(SEM[3], 'Agotado')}${it(SEM[4], 'Agotado dos semanas seguidas o más')}${it(C.gris, 'Sin visita esa semana')}</ul>
        <p class="nota">${sem}. De cada tienda vale su último aviso de la semana. La marca roja dice cuántas semanas seguidas lleva agotado.</p>`;
      const c = cortes(), tramo = (a, b) => (a === b ? String(a) : b === a + 1 ? `${a} o ${b}` : `${a} a ${b}`);
      return `<ul class="mp-ley">${it(SEM[0], 'Sin faltantes')}${it(SEM[1], tramo(1, c[0]) + ' faltantes')}${it(SEM[2], tramo(c[0] + 1, c[1]))}${it(SEM[3], tramo(c[1] + 1, c[2]))}${it(SEM[4], `${c[2] + 1} o más`)}${it(C.gris, 'Sin visita esa semana')}</ul>
        <p class="nota">${sem}. El número de cada marca es cuántos productos${deRazon()} tiene agotados la tienda; de cada producto vale su último aviso de la semana.</p>`;
    }
    if (!est.producto) return `<ul class="mp-ley">${it(C.verde, 'Todo dentro de margen')}${it(C.ambar, 'Hasta un tercio fuera')}${it(C.naranja, 'Hasta dos tercios fuera')}${it(C.rojo2, 'Más de dos tercios fuera')}${it(C.gris, 'Sin precios')}</ul>
      <p class="nota">El número de cada marca es cuántos productos${deRazon()} tiene fuera de margen.</p>`;
    const g = B.guia.get(est.producto);
    if (g && (g.min != null || g.max != null)) return `<ul class="mp-ley">${it(C.azul3, 'Más de 15 % abajo')}${it(C.azul2, '5 a 15 % abajo')}${it(C.azul1, 'Hasta 5 % abajo')}${it(C.verde, 'Dentro de margen')}${it(C.rojo1, 'Hasta 5 % arriba')}${it(C.rojo2, '5 a 15 % arriba')}${it(C.rojo3, 'Más de 15 % arriba')}${it(C.gris, 'Sin captura')}</ul>
      <p class="nota">Margen de la guía: ${g.min != null ? dinero(g.min) : 'sin mínimo'} a ${g.max != null ? dinero(g.max) : 'sin máximo'} por ${esc(g.unidad)}.</p>`;
    return `<ul class="mp-ley">${it(C.rel[0], 'Más barato')}${it(C.rel[2], '')}${it(C.rel[4], 'Más caro')}${it(C.gris, 'Sin captura')}</ul>
      <p class="nota">Este producto no tiene margen en la guía: el color compara las tiendas entre sí${rangoRel ? `, de ${dinero(rangoRel[0])} a ${dinero(rangoRel[1])}` : ''}.</p>`;
  }

  function controles() {
    const B = ctx.B(), fal = enFal(), semana = fal ? semFal() : est.semana;
    // Con precios se listan los productos que tienen alguna captura; con faltantes, todos los de la guía, y
    // cada uno dice en cuántas tiendas está agotado esa semana.
    const conCaptura = new Set(), nFal = new Map();
    for (const m of D.values()) for (const c of m.keys()) conCaptura.add(c);
    if (fal) for (const l of datosFal(semFal()).porTienda.values()) for (const f of l) nFal.set(f.codigo, (nFal.get(f.codigo) || 0) + 1);
    const opcion = g => `<option value="${esc(g.codigo)}" ${est.producto === g.codigo ? 'selected' : ''}>${esc(g.producto)}${nFal.get(g.codigo) ? ` (${nFal.get(g.codigo)})` : ''}</option>`;
    const deLa = r => [...B.guia.values()].filter(g => (g.razon || '') === r && (fal || conCaptura.has(g.codigo) || g.codigo === est.producto));
    const grupo = (r, titulo) => { const l = deLa(r); return l.length ? `<optgroup label="${titulo}">${l.map(opcion).join('')}</optgroup>` : ''; };
    const opciones = est.razon ? deLa(est.razon).map(opcion).join('') : razones().map(r => grupo(r, rs(r))).join('') + grupo('', 'Sin razón social');
    const todas = [...B.tiendas.values()].sort((a, b) => a.siglas.localeCompare(b.siglas));
    return `<div class="mp-grupo"><span>Ver colores de</span><div class="segmentos" role="group" aria-label="Qué colorea el mapa">
          <button type="button" data-mp="modo" data-valor="precios" aria-pressed="${!fal}">Precios</button>
          <button type="button" data-mp="modo" data-valor="faltantes" aria-pressed="${fal}">Faltantes</button></div></div>
      <div class="mp-grupo"><span>Razón social</span><div class="segmentos" role="group" aria-label="Razón social">
          <button type="button" data-mp="razon" data-valor="" aria-pressed="${!est.razon}">Todas</button>
          ${razones().map(r => `<button type="button" data-mp="razon" data-valor="${esc(r)}" aria-pressed="${est.razon === r}">${rs(r)}</button>`).join('')}</div></div>
      <label>Producto<select data-mp="producto"><option value="">${est.razon ? 'Todos los de ' + rs(est.razon) : 'Todos los productos'}</option>${opciones}</select></label>
      <div class="segmentos" role="group" ${est.producto && !fal ? '' : 'hidden'}>
        <button type="button" data-mp="tipo" data-valor="men" aria-pressed="${est.tipo === 'men'}">Menudeo</button>
        <button type="button" data-mp="tipo" data-valor="may" aria-pressed="${est.tipo === 'may'}">Mayoreo</button></div>
      <label>Semana<select data-mp="semana">${fal ? '' : '<option value="">Último precio de cada tienda</option>'}${B.semanas.map(l => `<option value="${l}" ${semana === l ? 'selected' : ''}>${numSemana(l)} · ${semanaTxt(l)}</option>`).join('')}</select></label>
      <label>Buscar tienda<input type="search" data-mp="buscar" list="mp-tiendas" placeholder="Código o nombre" autocomplete="off"></label>
      <datalist id="mp-tiendas">${todas.map(t => `<option value="${esc(t.siglas)}">${esc(t.nombre)}</option>`).join('')}</datalist>
      <span class="rt-esp"></span>
      <button type="button" class="b-claro" data-mp="republica">Toda la república</button>
      <button type="button" class="b-claro" data-mp="encuadrar">Encuadrar tiendas</button>`;
  }

  function barraCambios() {
    const n = Object.keys(est.cambios).length;
    if (!n) return '';
    return `<div class="rt-barra fija"><b>${plural(n, 'ubicación sin guardar', 'ubicaciones sin guardar')}.</b><span class="rt-esp"></span>
      <button type="button" class="b-claro" data-mp="descartar">Descartar</button><button type="button" class="boton" data-mp="guardar">Guardar ubicaciones</button></div>`;
  }

  function panel() {
    const B = ctx.B();
    if (!est.sel) {
      const filas = [...B.tiendas.values()].map(t => ({ t, p: pinta(t.siglas), u: ubic(t.siglas) }))
        .sort((a, b) => b.p.peso - a.p.peso || a.t.siglas.localeCompare(b.t.siglas));
      const con = filas.filter(x => !x.p.sin).length;
      let intro;
      if (enFal()) {
        // las cuentas salen de todos los avisos de la semana, también los de una tienda que no esté en el rutero
        const d = datosFal(semFal());
        let conFal = 0, total = 0;
        for (const s of d.porTienda.keys()) { const n = falTienda(s).filter(f => !est.producto || f.codigo === est.producto).length; if (n) { conFal++; total += n; } }
        intro = (est.producto ? `${plural(conFal, 'tienda lo tiene agotado', 'tiendas lo tienen agotado')}`
          : `${plural(total, 'faltante', 'faltantes')}${deRazon()} en ${plural(conFal, 'tienda', 'tiendas')}`)
          + `, de ${d.visitadas.size} con visita en la ${semFalTxt()}. Elige una en el mapa o en la lista para ver qué le falta.`;
      } else intro = `${plural(con, 'tienda con precio', 'tiendas con precio')}${est.producto ? ' de este producto' : deRazon()} de ${filas.length}. Elige una en el mapa o en la lista para ver sus precios.`;
      return `<h2>Tiendas</h2>
        <p class="nota">${intro}</p>
        <ul class="mp-lista">${filas.map(x => `<li><button type="button" data-mp="abrir" data-siglas="${esc(x.t.siglas)}">
          <i style="background:${x.p.c[0]}"></i>${sig(x.t.siglas)}<span>${esc(x.t.nombre || 'Sin nombre')}${x.u ? '' : '<small>sin ubicación</small>'}</span><b>${esc(x.p.rot || '')}</b></button></li>`).join('')}</ul>`;
    }
    const t = tienda(est.sel), caps = D.get(est.sel), u = ubic(est.sel);
    const cab = `<div class="mp-cab">${sig(t.siglas)}<h2>${esc(t.nombre || 'Sin nombre en el rutero')}</h2><button type="button" class="enlace" data-mp="cerrar">Ver todas</button></div>
      <p class="nota">${t.equipo ? 'Equipo ' + nombre(t.equipo) + '. ' : ''}${t.promotores.length ? 'Promotor del rutero: ' + t.promotores.map(nombre).join(', ') + '.' : 'Sin promotor en el rutero.'}</p>`;
    let lugar;
    if (est.moviendo === est.sel) {
      lugar = `<form class="mp-mover" data-form="mp-coord">
          <p><b>Haz clic en el mapa donde está la tienda</b>, o pega sus coordenadas. En Google Maps: clic derecho sobre el lugar y copia los dos números.</p>
          <div class="rt-form"><input name="coord" placeholder="19.6451, -99.1690" aria-label="Latitud y longitud" autocomplete="off">
            <button type="submit" class="boton">Usar coordenadas</button><button type="button" class="b-claro" data-mp="no-mover">Cancelar</button><output></output></div>
        </form>`;
    } else {
      lugar = `<p class="mp-lugar">${!u ? 'Esta tienda no tiene ubicación en el mapa.' : u[2] ? 'Ubicación aproximada, por localidad.' : 'Ubicación confirmada.'}
        <button type="button" class="enlace" data-mp="mover">${u ? 'Corregir ubicación' : 'Ponerla en el mapa'}</button></p>`;
    }
    if (enFal()) return cab + lugar + panelFal();
    if (!caps || !caps.size) return cab + lugar + `<p class="vacio">Esta tienda no tiene precios capturados${deRazon()}${est.semana ? ' en esa semana' : ''}.</p>`;

    const filas = [...caps].map(([cod, l]) => {
      const p = l[l.length - 1], g = B.guia.get(cod) || null;
      return { cod, l, p, g, e: Calculo.evaluar(p, g) };
    }).sort((a, b) => Number(b.e.fuera) - Number(a.e.fuera) || Math.abs(b.e.dev || 0) - Math.abs(a.e.dev || 0) || (a.g ? a.g.i : 999) - (b.g ? b.g.i : 999));
    const fuera = filas.filter(x => x.e.fuera).length;
    const ultima = filas.reduce((m, x) => (x.p.fecha > m ? x.p.fecha : m), '');
    const precio = (v, g) => { const l = Calculo.lado(v, g); return v == null ? '' : `<span class="${l ? 't-' + l : ''}">${dinero(v)}</span>`; };
    const cuerpo = filas.map(x => {
      // de cada semana anterior, la última captura
      const porSem = new Map();
      for (const q of x.l) porSem.set(Calculo.lunesDe(q.fecha), q);
      porSem.delete(Calculo.lunesDe(x.p.fecha));
      const antes = [...porSem.entries()].sort((a, b) => b[0].localeCompare(a[0]));
      const hist = antes.length ? `<details class="mp-hist"><summary>${plural(antes.length, 'semana anterior', 'semanas anteriores')}</summary><ul>${antes.map(([l, q]) =>
        `<li>${numSemana(l)} (${semanaTxt(l)}):${dinero(q.men) || '—'}${q.may != null ? ' y ' + dinero(q.may) + ' de mayoreo' : ''}</li>`).join('')}</ul></details>` : '';
      const margen = x.g && (x.g.min != null || x.g.max != null) ? `Margen ${x.g.min != null ? dinero(x.g.min) : '—'} a ${x.g.max != null ? dinero(x.g.max) : '—'}` : '';
      return `<tr class="${x.cod === est.producto ? 'mp-marcado' : ''}">
        <td class="c-prod"><b>${esc(x.g ? x.g.producto : x.cod)}</b><span>${x.g ? esc(x.cod) : 'No está en la guía'}</span>${margen ? `<span class="mp-margen">${margen}</span>` : ''}${hist}</td>
        <td class="n">${precio(x.p.men, x.g)}</td><td class="n">${precio(x.p.may, x.g)}</td>
        <td><span class="chip ${ESTADOS[x.e.estado][0]}">${ESTADOS[x.e.estado][2]}</span>${x.e.dev != null ? `<small class="mp-dev">${desv(x.e.dev)}</small>` : ''}</td>
        <td class="mp-sem">${numSemana(x.p.fecha)}<small>${fecha(x.p.fecha, { weekday: 'short', day: 'numeric', month: 'short' })}</small></td></tr>`;
    }).join('');
    return cab + lugar + `<p class="mp-resumen"><b>${filas.length}</b> ${filas.length === 1 ? 'producto con precio' : 'productos con precio'}, <b>${fuera}</b> fuera de margen. Última captura: ${fecha(ultima, { weekday: 'long', day: 'numeric', month: 'long' })}.</p>
      <table class="mp-tabla">
        <thead><tr><th>Producto</th><th class="n">Menudeo</th><th class="n">Mayoreo</th><th>Estado</th><th>Semana de captura</th></tr></thead>
        <tbody>${cuerpo}</tbody></table>`;
  }

  // Productos agotados de la tienda abierta en la semana elegida: cuándo se avisó cada uno, si sigue en la
  // lista más reciente de la tienda y cuántas semanas seguidas lleva.
  function panelFal() {
    const d = datosFal(semFal());
    if (!d.visitadas.has(est.sel)) return `<p class="vacio">Esta tienda no tuvo visita ni mandó faltantes en la ${semFalTxt()}.</p>`;
    const filas = falTienda(est.sel).map(f => ({ f, r: racha(est.sel, f.codigo) }))
      .sort((a, b) => (b.f.vigente - a.f.vigente) || b.r - a.r || a.f.g.i - b.f.g.i);
    if (!filas.length) return `<p class="vacio">Sin productos agotados${deRazon()} en esta tienda en la ${semFalTxt()}.</p>`;
    const siguen = filas.filter(x => x.f.vigente).length, ultima = d.ultima.get(est.sel);
    const dia = s => fecha(s, { weekday: 'short', day: 'numeric', month: 'short' });
    return `<p class="mp-resumen"><b>${filas.length}</b> ${filas.length === 1 ? 'producto agotado' : 'productos agotados'}${deRazon()} en la ${semFalTxt()}; <b>${siguen}</b> ${siguen === 1 ? 'sigue' : 'siguen'} en su lista más reciente${ultima ? ` (${dia(ultima)})` : ''}.</p>
      <table class="mp-tabla">
        <thead><tr><th>Producto</th><th>Último aviso</th><th>Estado</th><th>Semanas seguidas</th></tr></thead>
        <tbody>${filas.map(x => `<tr class="${x.f.codigo === est.producto ? 'mp-marcado' : ''}">
          <td class="c-prod"><b>${esc(x.f.g.producto)}</b><span>${esc(x.f.codigo)}${est.razon ? '' : ' · ' + rs(x.f.g.razon)}</span></td>
          <td class="mp-sem">${dia(x.f.fecha)}</td>
          <td><span class="chip ${x.f.vigente ? 'falta' : 'parcial'}">${x.f.vigente ? 'Sigue agotado' : 'Ya no venía'}</span></td>
          <td class="mp-sem">${x.r >= 2 ? `<b>${x.r} semanas</b>` : '1 semana'}</td></tr>`).join('')}</tbody></table>
      <p class="nota">«Ya no venía»: el producto se avisó agotado en la semana, pero no salió en la lista más reciente de la tienda; puede haberse resurtido.</p>`;
  }

  const lema = () => (enFal()
    ? 'Cada marca es una tienda con su código. El color es un semáforo de cuántos productos tiene agotados en la semana; elige una razón social o un producto para ver solo lo suyo.'
    : 'Cada marca es una tienda con su código. El color dice cómo están sus precios contra el margen de la guía; elige un producto para ver su precio tienda por tienda.');

  function cuerpo() {
    calcular();
    const B = ctx.B(), aprox = [...B.tiendas.keys()].filter(s => { const u = ubic(s); return u && u[2]; }).length;
    const msj = mensaje; mensaje = '';
    return `<header class="lema"><h1>Mapa de precios y faltantes por tienda</h1>
        <p id="mp-lema">${lema()}</p></header>
      ${msj ? `<p class="rt-aviso" role="status">${esc(msj)}</p>` : ''}
      <div class="mp-ctl" id="mp-ctl">${controles()}</div>
      <div class="mp-dos">
        <section class="mp-mapa"><div id="mp-lienzo" class="${est.moviendo ? 'moviendo' : ''}"><p class="mp-espera">Cargando el mapa…</p></div><div id="mp-ley">${leyenda()}</div>
          ${aprox ? `<p class="nota">${plural(aprox, 'tienda está colocada', 'tiendas están colocadas')} por localidad, no en su dirección exacta. Abre la tienda y usa «Corregir ubicación» para ponerla en su lugar.</p>` : ''}</section>
        <section class="panel mp-panel" id="mp-panel" aria-live="polite">${panel()}</section>
      </div>
      <div id="mp-barra">${barraCambios()}</div>`;
  }

  // ------------------------------------------------------------ Leaflet
  const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
  let cargando = null;
  function cargarLeaflet() {
    if (window.L) return Promise.resolve();
    if (!cargando) cargando = new Promise((ok, no) => {
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = CDN + 'leaflet.min.css';
      document.head.appendChild(css);
      const js = document.createElement('script');
      js.src = CDN + 'leaflet.min.js';
      js.onload = ok; js.onerror = () => { cargando = null; no(new Error('RED')); };
      document.head.appendChild(js);
    });
    return cargando;
  }

  function icono(siglas) {
    const p = pinta(siglas), sel = est.sel === siglas;
    return L.divIcon({ className: 'mp-ico', iconSize: null,
      html: `<span class="mp ${sel ? 'sel' : ''} ${p.sin ? 'sin' : ''}" style="background:${p.c[0]};color:${p.c[1]}"><b>${esc(siglas)}</b>${p.rot ? `<i>${esc(p.rot)}</i>` : ''}</span>` });
  }

  function marcar() {
    if (!mapa) return;
    for (const m of marcas.values()) m.remove();
    marcas = new Map();
    for (const t of ctx.B().tiendas.values()) {
      const u = ubic(t.siglas);
      if (!u) continue;
      const p = pinta(t.siglas);
      const m = L.marker([u[0], u[1]], { icon: icono(t.siglas), title: `${t.siglas} ${t.nombre || ''}`, keyboard: true, zIndexOffset: (est.sel === t.siglas ? 5000 : 0) + Math.round(p.peso * 500) });
      m.on('click', () => abrir(t.siglas, false));
      m.addTo(mapa);
      marcas.set(t.siglas, m);
    }
  }

  function limites() {
    const pts = [...ctx.B().tiendas.keys()].map(ubic).filter(Boolean).map(u => [u[0], u[1]]);
    return pts.length ? L.latLngBounds(pts) : null;
  }

  async function montar() {
    const lienzo = $('#mp-lienzo');
    if (!lienzo) return;
    try { await cargarLeaflet(); }
    catch (e) { lienzo.innerHTML = '<p class="mp-espera">No se pudo cargar el mapa (sin conexión). La lista de tiendas de la derecha sí funciona.</p>'; return; }
    if (!$('#mp-lienzo') || $('#mp-lienzo') !== lienzo) return;
    if (mapa) { mapa.remove(); mapa = null; }
    lienzo.innerHTML = '';
    mapa = L.map(lienzo, { zoomControl: true, attributionControl: true, minZoom: 4, maxZoom: 18 });
    // OpenStreetMap niega las imágenes («Access denied») si la petición no dice desde qué sitio se hace:
    // cada tesela lleva su propia política para que siempre vaya el origen, aunque la página cambie la suya.
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '&copy; colaboradores de <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(mapa);
    const lejos = () => lienzo.classList.toggle('lejos', mapa.getZoom() < 10);
    mapa.on('zoomend', lejos);
    mapa.on('click', ev => { if (est.moviendo) colocar(est.moviendo, ev.latlng.lat, ev.latlng.lng); });
    const b = limites();
    if (b) mapa.fitBounds(b.pad(0.08)); else mapa.setView([23.6, -102.5], 5);
    lejos();
    marcar();
    if (est.sel && ubic(est.sel)) mapa.setView([ubic(est.sel)[0], ubic(est.sel)[1]], Math.max(mapa.getZoom(), 11));
  }

  // ------------------------------------------------------------ acciones
  function refrescar(todo) {
    calcular();
    if (todo && $('#mp-ctl')) $('#mp-ctl').innerHTML = controles();
    if (todo && $('#mp-lema')) $('#mp-lema').textContent = lema();
    if ($('#mp-ley')) $('#mp-ley').innerHTML = leyenda();
    if ($('#mp-panel')) $('#mp-panel').innerHTML = panel();
    if ($('#mp-barra')) $('#mp-barra').innerHTML = barraCambios();
    if ($('#mp-lienzo')) $('#mp-lienzo').classList.toggle('moviendo', !!est.moviendo);
    marcar();
  }

  function abrir(siglas, centrar) {
    if (!ctx.B().tiendas.has(siglas)) return;
    est.sel = siglas; est.moviendo = null;
    refrescar(false);
    const u = ubic(siglas);
    if (mapa && u && centrar) mapa.setView([u[0], u[1]], Math.max(mapa.getZoom(), 12));
    const p = $('#mp-panel');
    if (p && window.matchMedia('(max-width: 1180px)').matches) p.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function colocar(siglas, lat, lon) {
    if (!(lat >= 14 && lat <= 33.5 && lon >= -119 && lon <= -86)) return 'Esas coordenadas quedan fuera de México. Van primero la latitud y luego la longitud, como 19.6451, -99.1690.';
    est.cambios[siglas] = [Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5, 0];
    est.moviendo = null;
    refrescar(false);
    if (mapa) mapa.panTo([lat, lon]);
    return '';
  }

  function dialogoGuardar() {
    const n = Object.keys(est.cambios).length;
    ctx.dialogo(`<form data-form="mp-guardar" class="dlg-form">
      <h2>Guardar ubicaciones</h2>
      <p>${plural(n, 'tienda cambia', 'tiendas cambian')} de lugar en el mapa: ${Object.keys(est.cambios).sort().map(sig).join(' ')}</p>
      <p class="dlg-estado" role="status"></p>
      <div class="dlg-botones">
        <button type="button" class="b-claro" data-accion="dlg-cerrar">Cancelar</button>
        <button type="submit" name="via" value="archivo" class="b-claro">Descargar la base</button>
        ${ctx.conectado() ? '<button type="submit" name="via" value="github" class="boton">Guardar y publicar</button>'
          : '<button type="button" class="boton" data-accion="gh-conectar">Conectar con GitHub para guardar</button>'}
      </div>
      <p class="nota">${ctx.conectado() ? 'Guardar y publicar actualiza el mapa para todos en uno o dos minutos.' : 'Sin conectar, puedes descargar la base ya actualizada y entregarla para que se publique.'}</p>
    </form>`);
  }

  async function guardar(form, via) {
    const estado = $('.dlg-estado', form), botones = form.querySelectorAll('button'), cambios = { ...est.cambios };
    botones.forEach(b => { b.disabled = true; });
    estado.textContent = via === 'github' ? 'Guardando en GitHub…' : 'Preparando el archivo…';
    try {
      await ctx.guardar(db => { db.ubicaciones = { ...(db.ubicaciones || {}), ...cambios }; }, via);
      est.cambios = {};
      ctx.cerrarDialogo();
      mensaje = via === 'github' ? 'Ubicaciones guardadas y publicadas. Los demás las verán en uno o dos minutos.'
        : 'Se descargó base.js con las ubicaciones nuevas. Mientras ese archivo no se publique en la carpeta datos, al recargar verás las anteriores.';
      const v = $('#vista');
      if (v && $('#mp-lienzo')) { v.innerHTML = cuerpo(); montar(); }
    } catch (e) {
      estado.textContent = ctx.errores[e.message] || 'No se pudo guardar. Intenta de nuevo.';
      botones.forEach(b => { b.disabled = false; });
    }
  }

  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-mp]');
    if (!el || !ctx || !$('#mp-lienzo')) return;
    switch (el.dataset.mp) {
      case 'abrir': abrir(el.dataset.siglas, true); break;
      case 'cerrar': est.sel = null; est.moviendo = null; refrescar(false); break;
      case 'tipo': est.tipo = el.dataset.valor; refrescar(true); break;
      case 'modo': est.modo = el.dataset.valor === 'faltantes' ? 'faltantes' : 'precios'; refrescar(true); break;
      case 'razon': est.razon = razones().includes(el.dataset.valor) ? el.dataset.valor : ''; refrescar(true); break;
      case 'mover': est.moviendo = est.sel; refrescar(false); break;
      case 'no-mover': est.moviendo = null; refrescar(false); break;
      case 'republica': if (mapa) mapa.setView([23.6, -102.5], 5); break;
      case 'encuadrar': { const b = mapa && limites(); if (b) mapa.fitBounds(b.pad(0.08)); break; }
      case 'descartar': est.cambios = {}; refrescar(false); break;
      case 'guardar': dialogoGuardar(); break;
    }
  });
  document.addEventListener('change', ev => {
    const el = ev.target;
    if (!el.dataset || !el.dataset.mp || !ctx || !$('#mp-lienzo')) return;
    if (el.dataset.mp === 'producto') { est.producto = el.value; refrescar(true); }
    if (el.dataset.mp === 'semana') { est.semana = el.value; refrescar(true); }
    if (el.dataset.mp === 'buscar') {
      const q = el.value.trim().toUpperCase();
      const B = ctx.B();
      const t = B.tiendas.get(q) || [...B.tiendas.values()].find(x => (x.nombre || '').toUpperCase() === q) || [...B.tiendas.values()].find(x => q.length >= 3 && (x.nombre || '').toUpperCase().includes(q));
      if (t) { el.value = ''; abrir(t.siglas, true); }
    }
  });
  document.addEventListener('submit', ev => {
    const f = ev.target, tipo = f.dataset && f.dataset.form;
    if (tipo === 'mp-guardar') { ev.preventDefault(); guardar(f, ev.submitter && ev.submitter.value === 'github' ? 'github' : 'archivo'); }
    if (tipo === 'mp-coord') {
      ev.preventDefault();
      const m = /(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{2,3}(?:\.\d+)?)/.exec(f.elements.coord.value);
      const error = m ? colocar(est.sel, Number(m[1]), Number(m[2])) : 'Escribe la latitud y la longitud separadas por una coma, como 19.6451, -99.1690.';
      if (error && $('output', f)) $('output', f).textContent = error;
    }
  });
  window.addEventListener('beforeunload', ev => { if (Object.keys(est.cambios).length) { ev.preventDefault(); ev.returnValue = ''; } });

  return {
    html(c) { ctx = c; return cuerpo(); },
    montar,
  };
})();
