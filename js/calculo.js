'use strict';
// Reglas de cálculo del chequeo. Todo sale de las capturas, la guía y el rutero; aquí no se dibuja nada.
const Calculo = (() => {
  const DIAS = ['L', 'MA', 'MI', 'J', 'V', 'S', 'D'];
  const aFecha = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const aTexto = d => d.toISOString().slice(0, 10);
  const sumar = (s, n) => { const d = aFecha(s); d.setUTCDate(d.getUTCDate() + n); return aTexto(d); };
  const diaSemana = s => (aFecha(s).getUTCDay() + 6) % 7; // 0 = lunes
  const lunesDe = s => sumar(s, -diaSemana(s));
  const hoy = () => { const d = new Date(); return aTexto(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))); };
  const minutos = h => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
  const orden = (a, b) => a.fecha.localeCompare(b.fecha) || (a.hora || '').localeCompare(b.hora || '') || a.i - b.i;

  function preparar(db) {
    const guia = new Map(db.guia.map((g, i) => [g[0], { i, codigo: g[0], razon: g[1], familia: g[2], producto: g[3], unidad: g[4], min: g[5], max: g[6], nota: g[7] || '' }]));
    const tiendas = new Map();
    const leerRutas = (filas, vigente) => {
      const rutas = [];
      for (const [siglas, nombre, equipo, promotor, dias] of filas) {
        if (!tiendas.has(siglas)) tiendas.set(siglas, { siglas, nombre: nombre || '', equipo: equipo || '', promotores: [] });
        const t = tiendas.get(siglas);
        if (!t.nombre && nombre) t.nombre = nombre;
        if (promotor) {
          if (vigente && !t.promotores.includes(promotor)) t.promotores.push(promotor);
          rutas.push({ siglas, tienda: nombre, equipo, promotor, dias: (dias || '').split(/\s+/).map(x => DIAS.indexOf(x)).filter(i => i >= 0) });
        }
      }
      return rutas;
    };
    const rutas = leerRutas(db.rutero, true);
    // Un cambio de ruta aplica desde una fecha: las visitas programadas de cada día salen del rutero
    // que estaba vigente ese día. ruteroHistorial guarda los anteriores con su último día («hasta»).
    const versiones = (db.ruteroHistorial || []).filter(h => h && h.hasta && Array.isArray(h.filas))
      .sort((a, b) => a.hasta.localeCompare(b.hasta)).map(h => ({ hasta: h.hasta, rutas: leerRutas(h.filas, false) }));
    const rutasEn = f => (versiones.find(v => v.hasta >= f) || { rutas }).rutas;
    const precios = db.precios.map((r, i) => ({ i, fecha: r[0], hora: r[1], siglas: r[2], promotor: r[3], codigo: r[4], men: r[5], may: r[6], texto: r[7], nota: r[8] || '' }));
    const visitas = db.visitas.map((r, i) => ({ i, fecha: r[0], siglas: r[1], promotor: r[2], entrada: r[3], salida: r[4], antes: r[5], despues: r[6], nPrecios: r[7] || 0, ok: !!r[8], agotados: r[9] || 0, sinEtiqueta: r[10] || 0, nota: r[11] || '' }));
    const faltantes = db.faltantes.map((r, i) => ({ i, fecha: r[0], hora: r[1], siglas: r[2], promotor: r[3], tipo: r[4], codigo: r[5] || '', texto: r[6] || '', analisis: r[7] || '', categoria: r[8] || '' }));
    const bitacora = db.bitacora.map(r => ({ carga: r[0], archivos: r[1], desde: r[2], hasta: r[3], precios: r[4], visitas: r[5], faltantes: r[6], avisos: r[7] || '' }));

    const fechas = [...precios, ...visitas, ...faltantes].map(x => x.fecha);
    const config = db.config || {};
    let ultimo = null, primero = null;
    for (const f of fechas) { if (!ultimo || f > ultimo) ultimo = f; if (!primero || f < primero) primero = f; }
    // Los chats se exportan completos: todo lo anterior al último mensaje cargado ya está cubierto.
    for (const b of bitacora) if (b.hasta && (!ultimo || b.hasta > ultimo)) ultimo = b.hasta;
    if (config.inicio && (!primero || config.inicio < primero)) primero = config.inicio;

    const semanas = [];
    const fin = lunesDe(ultimo || hoy());
    for (let l = lunesDe(primero && primero <= fin ? primero : fin); l <= fin; l = sumar(l, 7)) semanas.unshift(l);

    return { guia, tiendas, rutas, rutasEn, versiones, precios, visitas, faltantes, bitacora, config, ultimo, semanas, actualizado: db.actualizado };
  }

  // Estado de un precio contra el rango de la guía. El rango vale igual para menudeo y mayoreo.
  function evaluar(p, g) {
    const vals = [p.men, p.may].filter(v => v != null);
    const res = { arriba: false, abajo: false, fuera: false, dev: null, comparable: false, estado: 'DENTRO DEL RANGO' };
    if (!g) { res.estado = 'NO ESTÁ EN LA GUÍA'; return res; }
    if (g.min == null && g.max == null) { res.estado = 'SIN REFERENCIA'; return res; }
    if (!vals.length) { res.estado = 'SIN PRECIO'; return res; }
    res.comparable = true;
    const hi = Math.max(...vals), lo = Math.min(...vals);
    res.arriba = g.max != null && hi > g.max + 1e-9;
    res.abajo = g.min != null && lo < g.min - 1e-9;
    res.fuera = res.arriba || res.abajo;
    const dA = res.arriba ? (hi - g.max) / g.max : 0;
    const dB = res.abajo ? (lo - g.min) / g.min : 0;
    if (res.arriba && res.abajo) { res.estado = 'ARRIBA Y ABAJO'; res.dev = Math.abs(dA) >= Math.abs(dB) ? dA : dB; }
    else if (res.arriba) { res.estado = 'ARRIBA DEL MÁXIMO'; res.dev = dA; }
    else if (res.abajo) { res.estado = 'ABAJO DEL MÍNIMO'; res.dev = dB; }
    return res;
  }

  // Dónde cae un precio suelto contra el rango: 'arriba', 'abajo' o ''.
  function lado(v, g) {
    if (v == null || !g) return '';
    if (g.max != null && v > g.max + 1e-9) return 'arriba';
    if (g.min != null && v < g.min - 1e-9) return 'abajo';
    return '';
  }

  const mayorDev = lista => lista.reduce((m, p) => (p.dev != null && (m == null || Math.abs(p.dev) > Math.abs(m.dev)) ? p : m), null);

  // Todo se calcula para un periodo cualquiera (lunes = primer día, domingo = último). Las pantallas
  // semanales piden lunes a domingo; la presentación pide el rango que se quiera reportar.
  const semana = (B, lunes) => periodo(B, lunes, sumar(lunes, 6));
  function periodo(B, lunes, domingo) {
    const en = f => f >= lunes && f <= domingo;
    // Corte: último día con datos dentro de la semana.
    const corte = B.ultimo && B.ultimo >= lunes ? (B.ultimo < domingo ? B.ultimo : domingo) : null;
    const tienda = s => B.tiendas.get(s) || { siglas: s, nombre: '', equipo: '', promotores: [] };

    // ---- Precios: de un producto en una tienda cuenta la última captura de la semana
    const ult = new Map();
    for (const p of B.precios.filter(p => en(p.fecha)).sort(orden)) ult.set(p.siglas + '|' + p.codigo, p);
    const vig = [...ult.values()].map(p => { const g = B.guia.get(p.codigo) || null; return { ...p, g, t: tienda(p.siglas), ...evaluar(p, g) }; });
    const fuera = vig.filter(p => p.fuera);
    const porTienda = new Map();
    for (const p of fuera) {
      if (!porTienda.has(p.siglas)) porTienda.set(p.siglas, { t: p.t, lista: [], arriba: 0, abajo: 0 });
      const x = porTienda.get(p.siglas);
      x.lista.push(p); if (p.arriba) x.arriba++; if (p.abajo) x.abajo++;
    }
    const tiendasFuera = [...porTienda.values()].map(x => {
      x.lista.sort((a, b) => Math.abs(b.dev) - Math.abs(a.dev));
      return { ...x, n: x.lista.length, peor: x.lista[0] };
    }).sort((a, b) => b.n - a.n || Math.abs(b.peor.dev) - Math.abs(a.peor.dev) || a.t.siglas.localeCompare(b.t.siglas));
    const conOk = new Set(B.visitas.filter(v => en(v.fecha) && v.ok).map(v => v.siglas));
    const conCaptura = new Set([...vig.map(p => p.siglas), ...conOk]);
    const precios = {
      vig, fuera, tiendasFuera,
      sinRango: vig.filter(p => !p.comparable),
      tiendasCaptura: conCaptura.size,
      tiendasDescuadre: porTienda.size,
      capturados: vig.length,
      nFuera: fuera.length,
      arriba: fuera.filter(p => p.arriba).length,
      abajo: fuera.filter(p => p.abajo).length,
      productosDescuadre: new Set(fuera.map(p => p.codigo)).size,
      peor: mayorDev(fuera),
    };

    // ---- Comparativa por producto
    const porCodigo = new Map();
    for (const p of vig) { if (!porCodigo.has(p.codigo)) porCodigo.set(p.codigo, []); porCodigo.get(p.codigo).push(p); }
    const productos = [...B.guia.values()].map(g => {
      const caps = porCodigo.get(g.codigo) || [];
      const fu = caps.filter(p => p.fuera);
      let bajo = null, alto = null;
      for (const p of caps) for (const v of [p.men, p.may]) {
        if (v == null) continue;
        if (!bajo || v < bajo.v) bajo = { v, siglas: p.siglas };
        if (!alto || v > alto.v) alto = { v, siglas: p.siglas };
      }
      const arriba = fu.some(p => p.arriba), abajo = fu.some(p => p.abajo);
      let estado = 'DENTRO DEL RANGO';
      if (!caps.length) estado = 'SIN REPORTE';
      else if (g.min == null && g.max == null) estado = 'SIN REFERENCIA';
      else if (arriba && abajo) estado = 'ARRIBA Y ABAJO';
      else if (arriba) estado = 'ARRIBA DEL MÁXIMO';
      else if (abajo) estado = 'ABAJO DEL MÍNIMO';
      const peor = mayorDev(fu);
      return { g, caps, tiendasCaptura: new Set(caps.map(p => p.siglas)).size, tiendasFuera: fu.length, bajo, alto, dev: peor ? peor.dev : null, estado, arriba, abajo, siglasFuera: fu.map(p => p.siglas).sort() };
    });
    const fueraDeGuia = [...porCodigo.entries()].filter(([c]) => !B.guia.has(c)).map(([codigo, caps]) => ({ codigo, caps }));

    // ---- Cumplimiento: visitas del rutero del lunes (o del arranque) al corte
    const inicio = B.config.inicio && B.config.inicio > lunes ? B.config.inicio : lunes;
    const visSem = B.visitas.filter(v => en(v.fecha));
    const llave = (f, s, p) => f + '|' + s + '|' + p;
    const idx = new Map(visSem.map(v => [llave(v.fecha, v.siglas, v.promotor), v]));
    const completa = v => !!(v && v.entrada && v.antes > 0 && v.despues > 0 && v.salida);
    const programadas = [];
    const promotores = new Map();
    const alta = r => { if (!promotores.has(r.promotor)) promotores.set(r.promotor, { promotor: r.promotor, equipo: r.equipo, prog: [], fuera: [] }); };
    for (let f = lunes; f <= domingo; f = sumar(f, 1)) {
      const d = diaSemana(f);
      for (const r of B.rutasEn(f)) {
        alta(r);
        if (corte && f >= inicio && f <= corte && r.dias.includes(d)) programadas.push({ fecha: f, siglas: r.siglas, tienda: r.tienda, equipo: r.equipo, promotor: r.promotor, v: idx.get(llave(f, r.siglas, r.promotor)) || null });
      }
    }
    const enRutero = new Set(programadas.map(x => llave(x.fecha, x.siglas, x.promotor)));
    const fueraRutero = visSem.filter(v => !enRutero.has(llave(v.fecha, v.siglas, v.promotor))).sort(orden).map(v => ({ ...v, t: tienda(v.siglas) }));
    for (const x of programadas) promotores.get(x.promotor).prog.push(x);
    for (const v of fueraRutero) if (promotores.has(v.promotor)) promotores.get(v.promotor).fuera.push(v);
    const resumen = lista => {
      const vis = lista.filter(x => x.v).map(x => x.v);
      const tiempos = vis.filter(v => v.entrada && v.salida && minutos(v.salida) >= minutos(v.entrada)).map(v => minutos(v.salida) - minutos(v.entrada));
      const comp = vis.filter(completa).length;
      return {
        programadas: lista.length, visitadas: vis.length,
        cobertura: lista.length ? vis.length / lista.length : null,
        entrada: vis.filter(v => v.entrada).length, antes: vis.filter(v => v.antes > 0).length,
        despues: vis.filter(v => v.despues > 0).length, salida: vis.filter(v => v.salida).length,
        completas: comp,
        preciosRevisados: vis.filter(v => v.nPrecios > 0 || v.ok).length,
        conFaltantes: vis.filter(v => v.agotados + v.sinEtiqueta > 0).length,
        minutos: tiempos.length ? Math.round(tiempos.reduce((a, b) => a + b, 0) / tiempos.length) : null,
        cumplimiento: lista.length ? comp / lista.length : null,
      };
    };
    const filas = [...promotores.values()].map(p => ({ ...p, ...resumen(p.prog), fueraRutero: p.fuera.length, prog: p.prog.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.siglas.localeCompare(b.siglas)) }))
      .sort((a, b) => a.equipo.localeCompare(b.equipo) || a.promotor.localeCompare(b.promotor));
    const sinCaptura = new Map();
    for (const x of programadas) if (!x.v) {
      const k = x.promotor + '|' + x.siglas;
      if (!sinCaptura.has(k)) sinCaptura.set(k, { promotor: x.promotor, siglas: x.siglas, tienda: x.tienda, dias: [] });
      sinCaptura.get(k).dias.push(x.fecha);
    }
    const cumplimiento = {
      corte, inicio, total: { ...resumen(programadas), fueraRutero: fueraRutero.length }, filas, fueraRutero, completa,
      sinCaptura: [...sinCaptura.values()].sort((a, b) => a.promotor.localeCompare(b.promotor) || a.siglas.localeCompare(b.siglas)),
    };

    // ---- Faltantes (cuenta el último aviso de cada producto por tienda) y reportes (todos)
    const ultF = new Map();
    for (const f of B.faltantes.filter(f => en(f.fecha) && f.tipo !== 'REPORTE').sort(orden)) ultF.set(f.siglas + '|' + (f.codigo || f.analisis), f);
    const fal = [...ultF.values()].map(f => ({ ...f, g: B.guia.get(f.codigo) || null, t: tienda(f.siglas) }));
    const reportes = B.faltantes.filter(f => en(f.fecha) && f.tipo === 'REPORTE').sort((a, b) => orden(b, a)).map(f => ({ ...f, t: tienda(f.siglas) }));
    const agrupar = (lista, clave) => { const m = new Map(); for (const f of lista) { const k = clave(f); if (!m.has(k)) m.set(k, []); m.get(k).push(f); } return [...m.values()]; };
    const cuenta = l => ({ n: l.length, agotado: l.filter(f => f.tipo === 'AGOTADO').length, sinEtiqueta: l.filter(f => f.tipo === 'SIN ETIQUETA').length });
    const topProductos = agrupar(fal.filter(f => f.codigo), f => f.codigo).map(l => ({ g: l[0].g, codigo: l[0].codigo, ...cuenta(l), siglas: l.map(f => f.siglas).sort() }))
      .sort((a, b) => b.n - a.n || b.agotado - a.agotado || a.codigo.localeCompare(b.codigo)).slice(0, 10);
    const topTiendas = agrupar(fal, f => f.siglas).map(l => ({ t: l[0].t, ...cuenta(l) }))
      .sort((a, b) => b.n - a.n || b.agotado - a.agotado || a.t.siglas.localeCompare(b.t.siglas)).slice(0, 10);
    // ---- Faltantes de una razón social: en qué tiendas está agotado cada producto suyo. Es el mismo conteo
    // (el último aviso de cada producto por tienda). «vigente»: el producto venía en la lista de agotados más
    // reciente que mandó esa tienda en el periodo; si ya no venía, puede haberse resurtido.
    const ultimaLista = new Map();
    for (const f of B.faltantes) if (en(f.fecha) && f.tipo === 'AGOTADO' && (ultimaLista.get(f.siglas) || '') < f.fecha) ultimaLista.set(f.siglas, f.fecha);
    const tiendasVisitadas = new Set(visSem.map(v => v.siglas)).size;
    const porRazon = razon => {
      const guia = [...B.guia.values()].filter(g => g.razon === razon);
      const mios = fal.filter(f => f.g && f.g.razon === razon);
      const pares = mios.filter(f => f.tipo === 'AGOTADO').map(f => ({ ...f, vigente: f.fecha === ultimaLista.get(f.siglas) }));
      const rotulo = t => t.nombre || t.siglas;
      const productos = guia.map(g => {
        const lista = pares.filter(f => f.codigo === g.codigo).sort((a, b) => (b.vigente - a.vigente) || rotulo(a.t).localeCompare(rotulo(b.t), 'es'));
        return { g, lista, n: lista.length, vigentes: lista.filter(f => f.vigente).length };
      }).sort((a, b) => b.n - a.n || b.vigentes - a.vigentes || a.g.producto.localeCompare(b.g.producto, 'es'));
      const tiendas = agrupar(pares, f => f.siglas).map(l => ({ t: l[0].t, ultima: ultimaLista.get(l[0].siglas), lista: l.sort((a, b) => a.g.i - b.g.i), n: l.length, vigentes: l.filter(f => f.vigente).length }))
        .sort((a, b) => b.n - a.n || b.vigentes - a.vigentes || rotulo(a.t).localeCompare(rotulo(b.t), 'es'));
      // Códigos mal tecleados: no están en la guía y quedan a un dígito de un producto de esta razón social
      // que no viene ya en el mismo mensaje. No se cuentan; se listan para confirmarlos.
      const dudosos = [], vistos = new Set();
      for (const f of B.faltantes) {
        if (!en(f.fecha) || f.tipo !== 'AGOTADO' || !f.codigo || B.guia.has(f.codigo)) continue;
        const k = f.fecha + '|' + f.siglas + '|' + f.codigo;
        if (vistos.has(k)) continue;
        const parecidos = [...B.guia.values()].filter(g => { const c = String(g.codigo); return c.length === f.codigo.length && !f.texto.includes(c) && [...c].filter((x, i) => x !== f.codigo[i]).length === 1; })
          .sort((a, b) => (b.razon === razon) - (a.razon === razon) || String(a.codigo).localeCompare(String(b.codigo)));
        if (!parecidos.some(g => g.razon === razon)) continue;
        vistos.add(k);
        dudosos.push({ fecha: f.fecha, codigo: f.codigo, t: tienda(f.siglas), parecidos });
      }
      const vigentes = pares.filter(f => f.vigente);
      return {
        razon, productos, tiendas, dudosos, guia: guia.length,
        pares: pares.length, vigentes: vigentes.length, tiendasVigentes: new Set(vigentes.map(f => f.siglas)).size,
        conFaltante: productos.filter(p => p.n).length,
        sinEtiqueta: mios.filter(f => f.tipo === 'SIN ETIQUETA'),
        visitadas: tiendasVisitadas, conLista: ultimaLista.size,
      };
    };
    const faltantes = {
      porRazon, razones: [...new Set([...B.guia.values()].map(g => g.razon).filter(Boolean))],
      lista: fal.sort((a, b) => a.siglas.localeCompare(b.siglas) || orden(a, b)), reportes, topProductos, topTiendas,
      agotados: fal.filter(f => f.tipo === 'AGOTADO').length,
      sinEtiqueta: fal.filter(f => f.tipo === 'SIN ETIQUETA').length,
      tiendas: new Set(fal.map(f => f.siglas)).size,
      productos: new Set(fal.filter(f => f.codigo).map(f => f.codigo)).size,
      nReportes: reportes.length,
      tiendasReporte: new Set(reportes.map(f => f.siglas)).size,
    };

    // ---- Trabajo en tienda: todas las visitas del periodo, estén o no en el rutero
    const porDia = new Map(), porSiglas = new Map();
    for (const v of visSem) {
      if (!porDia.has(v.fecha)) porDia.set(v.fecha, { fecha: v.fecha, visitas: 0, tiendas: new Set() });
      const d = porDia.get(v.fecha); d.visitas++; d.tiendas.add(v.siglas);
      if (!porSiglas.has(v.siglas)) porSiglas.set(v.siglas, { t: tienda(v.siglas), visitas: 0, fotos: 0, conEvidencia: 0 });
      const s = porSiglas.get(v.siglas);
      s.visitas++; s.fotos += (v.antes || 0) + (v.despues || 0);
      if (v.antes > 0 && v.despues > 0) s.conEvidencia++;
    }
    const duraciones = visSem.filter(v => v.entrada && v.salida && minutos(v.salida) >= minutos(v.entrada)).map(v => minutos(v.salida) - minutos(v.entrada));
    const trabajo = {
      visitas: visSem.length,
      tiendas: [...porSiglas.values()].sort((a, b) => a.t.siglas.localeCompare(b.t.siglas)),
      conAntes: visSem.filter(v => v.antes > 0).length,
      conDespues: visSem.filter(v => v.despues > 0).length,
      conEvidencia: visSem.filter(v => v.antes > 0 && v.despues > 0).length,
      completas: visSem.filter(completa).length,
      conPrecios: visSem.filter(v => v.nPrecios > 0 || v.ok).length,
      fotos: visSem.reduce((n, v) => n + (v.antes || 0) + (v.despues || 0), 0),
      minutos: duraciones.length ? Math.round(duraciones.reduce((a, b) => a + b, 0) / duraciones.length) : null,
      porDia: [...porDia.values()].sort((a, b) => a.fecha.localeCompare(b.fecha)).map(d => ({ fecha: d.fecha, visitas: d.visitas, tiendas: d.tiendas.size })),
    };

    const conDatos = new Set([...B.precios, ...B.visitas, ...B.faltantes].filter(x => en(x.fecha)).map(x => x.fecha)).size;
    return { lunes, domingo, corte, conDatos, precios, productos, fueraDeGuia, cumplimiento, faltantes, trabajo };
  }

  return { preparar, semana, periodo, evaluar, lado, aFecha, sumar, lunesDe, diaSemana, hoy, minutos };
})();
