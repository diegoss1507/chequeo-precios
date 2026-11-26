'use strict';
// Pantallas del chequeo de precios. Los números salen de js/calculo.js; aquí solo se dibujan.
// Todo texto que viene de la base pasa por esc(): los mensajes de WhatsApp no son de confianza.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ------------------------------------------------------------ formato
  const fmtDinero = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
  const dinero = v => (v == null ? '' : fmtDinero.format(v));
  const pct = x => (x == null ? '—' : Math.round(x * 100) + ' %');
  const desv = x => (x == null ? '—' : (x > 0 ? '+' : '−') + Math.abs(x * 100).toFixed(1) + ' %');
  const F = o => new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', ...o });
  const fCorta = F({ weekday: 'short', day: 'numeric', month: 'short' });
  const fLarga = F({ weekday: 'long', day: 'numeric', month: 'long' });
  const fDia = F({ weekday: 'short', day: 'numeric' });
  const fMes = F({ month: 'long' });
  const fMesCorto = F({ month: 'short' });
  const fecha = (s, f = fCorta) => (s ? f.format(Calculo.aFecha(s)).replace(/\./g, '') : '');
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const enLista = l => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1]);

  function rangoSemana(lunes, largo) {
    const a = Calculo.aFecha(lunes), b = Calculo.aFecha(Calculo.sumar(lunes, 6));
    const mes = largo ? fMes : fMesCorto;
    const m = d => mes.format(d).replace(/\./g, '');
    const de = largo ? ' de ' : ' ';
    const inicio = a.getUTCMonth() === b.getUTCMonth() ? String(a.getUTCDate()) : a.getUTCDate() + de + m(a);
    return `${inicio} al ${b.getUTCDate()}${de}${m(b)}${de}${b.getUTCFullYear()}`;
  }

  function momento(iso) {
    if (!iso) return '';
    const [f, h] = iso.replace(' ', 'T').split('T');
    return `${fecha(f, F({ day: 'numeric', month: 'long', year: 'numeric' }))}, ${(h || '').slice(0, 5)}`;
  }

  // Los nombres del rutero vienen en mayúsculas.
  const nombre = s => esc(String(s || '').toLowerCase().replace(/(^|[\s(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()));
  const siglas = s => `<span class="siglas">${esc(s)}</span>`;
  const tiendaNombre = t => (t.nombre ? esc(t.nombre) : 'Sin nombre en el rutero');
  const promotores = t => (t.promotores.length ? t.promotores.map(nombre).join(', ') : 'Sin promotor en el rutero');

  const ESTADOS = {
    'ARRIBA DEL MÁXIMO': ['arriba', 'Arriba del máximo'],
    'ABAJO DEL MÍNIMO': ['abajo', 'Abajo del mínimo'],
    'ARRIBA Y ABAJO': ['ambos', 'Arriba y abajo'],
    'DENTRO DEL RANGO': ['bien', 'Dentro del rango'],
    'SIN REPORTE': ['nada', 'Sin reporte'],
    'SIN REFERENCIA': ['nada', 'Sin rango en la guía'],
    'NO ESTÁ EN LA GUÍA': ['nada', 'No está en la guía'],
    'SIN PRECIO': ['nada', 'Sin precio en el mensaje'],
  };
  const chip = e => `<span class="chip ${ESTADOS[e][0]}">${ESTADOS[e][1]}</span>`;
  const chipTipo = t => `<span class="chip ${t === 'AGOTADO' ? 'agotado' : 'sin-etq'}">${t === 'AGOTADO' ? 'Agotado' : 'Sin etiqueta'}</span>`;

  const rango = g => {
    if (!g || (g.min == null && g.max == null)) return 'Sin rango';
    if (g.min == null) return `hasta ${dinero(g.max)}`;
    if (g.max == null) return `desde ${dinero(g.min)}`;
    return `${dinero(g.min)} a ${dinero(g.max)}`;
  };

  // Etiqueta de anaquel con el precio capturado.
  function etq(rotulo, v, g) {
    if (v == null) return '';
    const l = Calculo.lado(v, g);
    const aviso = l === 'arriba' ? '<i>▲ arriba</i>' : l === 'abajo' ? '<i>▼ abajo</i>' : '';
    return `<span class="etq ${l}"><small>${rotulo}</small><b>${dinero(v)}</b>${aviso}</span>`;
  }

  // Riel: la franja es el rango de la guía y cada marca es un precio capturado.
  function riel(g, puntos) {
    const ps = puntos.filter(p => p.v != null);
    if (!g || (g.min == null && g.max == null) || !ps.length) return '';
    const todos = ps.map(p => p.v).concat([g.min, g.max].filter(v => v != null));
    let lo = Math.min(...todos), hi = Math.max(...todos);
    const margen = (hi - lo) * 0.18 || hi * 0.1 || 1;
    lo -= margen; hi += margen;
    const x = v => (v - lo) / (hi - lo) * 100;
    const a = g.min != null ? x(g.min) : 0, b = g.max != null ? x(g.max) : 100;
    const texto = ps.map(p => `${p.rot} ${dinero(p.v)}`).join(', ') + `; guía ${rango(g)}`;
    return `<span class="riel" role="img" aria-label="${esc(texto)}"><span class="riel-banda" style="left:${a.toFixed(1)}%;width:${(b - a).toFixed(1)}%"></span>` +
      ps.map(p => `<span class="riel-punto ${Calculo.lado(p.v, g)}" style="left:${x(p.v).toFixed(1)}%" title="${esc(p.rot)} ${dinero(p.v)}"></span>`).join('') + '</span>';
  }

  const cifras = lista => `<dl class="cifras">${lista.map(([v, rot, cls]) => `<div class="${v === 0 || v === '—' ? '' : cls || ''}"><dt>${rot}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  const lema = (titulo, sub) => `<header class="lema"><h1>${titulo}</h1>${sub ? `<p>${sub}</p>` : ''}</header>`;
  const vacio = texto => `<p class="vacio">${texto}</p>`;
  const segmentos = (nombreFiltro, opciones, actual) => `<div class="segmentos" role="group">${opciones.map(([v, t]) =>
    `<button type="button" data-filtro="${nombreFiltro}" data-valor="${esc(v)}" aria-pressed="${v === actual}">${t}</button>`).join('')}</div>`;

  // ------------------------------------------------------------ estado
  const estado = {
    db: null, B: null, S: null, lunes: null, vista: 'precios',
    f: { tienda: null, sentido: 'todos', razon: 'TODAS', estadoProd: 'todos', q: '', tipoFal: 'todos', tabla: 'precios', qBase: '', limite: 200 },
    abiertos: new Set(),
  };
  const VISTAS = [['precios', 'Precios'], ['productos', 'Productos'], ['cumplimiento', 'Cumplimiento'], ['faltantes', 'Faltantes y reportes'], ['base', 'Base de datos']];

  function contexto() {
    const S = estado.S;
    const hasta = S.corte ? `Datos hasta el ${fecha(S.corte, fLarga)}.` : 'Sin datos cargados en esta semana.';
    return `<p class="contexto">Semana del ${rangoSemana(S.lunes, true)}. ${hasta}</p>`;
  }

  // ------------------------------------------------------------ Precios
  function lineaPrecio(p) {
    return `<li class="precio">
      <div class="pr-prod"><b>${esc(p.g.producto)}</b><span>${esc(p.codigo)}</span><span>${nombre(p.g.razon)}</span></div>
      <div class="pr-etqs">${etq('Menudeo', p.men, p.g)}${etq('Mayoreo', p.may, p.g)}</div>
      <div class="pr-rango">${riel(p.g, [{ v: p.men, rot: 'Menudeo' }, { v: p.may, rot: 'Mayoreo' }])}<span>Guía: ${rango(p.g)} por ${esc(p.g.unidad)}</span></div>
      <div class="pr-desv ${p.dev > 0 ? 'arriba' : 'abajo'}"><b>${desv(p.dev)}</b><span>${ESTADOS[p.estado][1]}</span></div>
      <div class="pr-fecha">${fecha(p.fecha)}<span>${esc(p.hora)}</span></div>
    </li>`;
  }

  function vPrecios() {
    const P = estado.S.precios, f = estado.f;
    let titulo, sub = '';
    if (!P.tiendasCaptura) {
      titulo = 'Aún no hay precios capturados en esta semana.';
      sub = 'Aparecen cuando se carga el chat de WhatsApp con los mensajes de PRECIOS de los promotores.';
    } else if (!P.nFuera) {
      titulo = P.capturados ? `Los ${plural(P.capturados, 'precio capturado está', 'precios capturados están')} dentro del rango de la guía.` : 'Las tiendas revisadas reportaron sus precios en rango.';
      sub = `${plural(P.tiendasCaptura, 'tienda revisó', 'tiendas revisaron')} precios esta semana.`;
    } else {
      titulo = `${P.tiendasDescuadre} de ${plural(P.tiendasCaptura, 'tienda con captura tiene', 'tiendas con captura tienen')} precios fuera de rango.`;
      sub = `Son ${P.nFuera} de ${plural(P.capturados, 'precio capturado', 'precios capturados')}: ${P.arriba} arriba del máximo y ${P.abajo} abajo del mínimo. ` +
        `La mayor desviación es ${desv(P.peor.dev)}, en ${esc(P.peor.g.producto)} de ${esc(P.peor.t.nombre || P.peor.siglas)}.`;
    }
    let html = contexto() + lema(titulo, sub) + cifras([
      [P.tiendasDescuadre, 'Tiendas con descuadre', 'fuerte'],
      [P.tiendasCaptura, 'Tiendas con captura'],
      [P.nFuera, 'Precios fuera de rango', 'fuerte'],
      [P.capturados, 'Precios capturados'],
      [P.arriba, 'Arriba del máximo', 'arriba'],
      [P.abajo, 'Abajo del mínimo', 'abajo'],
      [P.productosDescuadre, 'Productos con descuadre'],
      [P.peor ? desv(P.peor.dev) : '—', 'Mayor desviación'],
    ]);

    if (P.nFuera) {
      if (f.tienda && !P.tiendasFuera.some(x => x.t.siglas === f.tienda)) f.tienda = null;
      const max = Math.max(...P.tiendasFuera.map(x => x.arriba + x.abajo), 1);
      const ranking = P.tiendasFuera.map(x => `<li><button type="button" class="rk" data-accion="tienda" data-siglas="${esc(x.t.siglas)}" aria-pressed="${f.tienda === x.t.siglas}">
          ${siglas(x.t.siglas)}
          <span class="rk-nombre">${tiendaNombre(x.t)}<small>${promotores(x.t)}</small></span>
          <span class="rk-n"><b>${x.n}</b><small>${desv(x.peor.dev)}</small></span>
          <span class="rk-barra" aria-hidden="true"><i class="arriba" style="width:${(x.arriba / max * 100).toFixed(1)}%"></i><i class="abajo" style="width:${(x.abajo / max * 100).toFixed(1)}%"></i></span>
        </button></li>`).join('');
      const grupos = P.tiendasFuera.filter(x => !f.tienda || x.t.siglas === f.tienda).map(x => {
        const lista = x.lista.filter(p => f.sentido === 'todos' || p[f.sentido]);
        if (!lista.length) return '';
        return `<section class="grupo"><header>${siglas(x.t.siglas)}<h3>${tiendaNombre(x.t)}</h3><span>${promotores(x.t)}</span></header><ul class="precios">${lista.map(lineaPrecio).join('')}</ul></section>`;
      }).join('');
      html += `<div class="dos">
        <section class="panel panel-rk" aria-labelledby="h-rk">
          <h2 id="h-rk">Tiendas con descuadre</h2>
          <p class="nota">De mayor a menor. Elige una tienda para ver solo sus precios.</p>
          <ol class="ranking">${ranking}</ol>
          <p class="leyenda"><span class="ley arriba">Arriba del máximo</span><span class="ley abajo">Abajo del mínimo</span></p>
        </section>
        <section class="panel" aria-labelledby="h-det">
          <div class="panel-cab">
            <h2 id="h-det">Precios fuera de rango${f.tienda ? ` en ${esc(f.tienda)}` : ''}</h2>
            <div class="controles">
              ${f.tienda ? '<button type="button" class="enlace" data-accion="tienda" data-siglas="">Ver todas las tiendas</button>' : ''}
              ${segmentos('sentido', [['todos', 'Todos'], ['arriba', 'Arriba'], ['abajo', 'Abajo']], f.sentido)}
            </div>
          </div>
          ${grupos || vacio('Ningún precio coincide con el filtro.')}
        </section>
      </div>`;
    }

    if (P.sinRango.length) {
      html += `<section class="panel" aria-labelledby="h-sr">
        <h2 id="h-sr">Capturas que no se pueden comparar</h2>
        <p class="nota">El producto no está en la guía, no tiene rango o el mensaje llegó sin precio.</p>
        <div class="tabla-caja"><table>
          <thead><tr><th>Tienda</th><th>Producto o código</th><th class="n">Menudeo</th><th class="n">Mayoreo</th><th>Motivo</th><th>Mensaje original</th><th>Fecha</th></tr></thead>
          <tbody>${P.sinRango.map(p => `<tr><td>${siglas(p.siglas)} ${tiendaNombre(p.t)}</td><td>${p.g ? esc(p.g.producto) : esc(p.codigo)}</td><td class="n">${dinero(p.men)}</td><td class="n">${dinero(p.may)}</td><td>${chip(p.estado)}</td><td class="texto">${esc(p.texto)}</td><td>${fecha(p.fecha)}</td></tr>`).join('')}</tbody>
        </table></div>
      </section>`;
    }
    return html;
  }

  // ------------------------------------------------------------ Productos
  function filasProductos() {
    const f = estado.f, q = f.q.trim().toLowerCase();
    const lista = estado.S.productos.filter(p =>
      (f.razon === 'TODAS' || p.g.razon === f.razon) &&
      (f.estadoProd === 'todos' || (f.estadoProd === 'fuera' && p.tiendasFuera > 0) || (f.estadoProd === 'dentro' && p.estado === 'DENTRO DEL RANGO') || (f.estadoProd === 'sin' && p.estado === 'SIN REPORTE')) &&
      (!q || (p.g.producto + ' ' + p.g.codigo + ' ' + p.g.familia).toLowerCase().includes(q)));
    if (!lista.length) return `<tbody><tr><td colspan="9">${vacio('Ningún producto coincide con el filtro.')}</td></tr></tbody>`;
    let grupo = '', html = '';
    for (const p of lista) {
      const k = p.g.razon + '|' + p.g.familia;
      if (k !== grupo) { grupo = k; html += `<tr class="fila-grupo"><th colspan="9" scope="colgroup">${esc(p.g.familia)}<span>${nombre(p.g.razon)}</span></th></tr>`; }
      const puntos = p.bajo ? (p.bajo.v === p.alto.v ? [{ v: p.bajo.v, rot: 'Precio' }] : [{ v: p.bajo.v, rot: 'Más bajo' }, { v: p.alto.v, rot: 'Más alto' }]) : [];
      html += `<tr class="${p.tiendasFuera ? 'con-fuera' : ''}">
        <td class="c-prod"><b>${esc(p.g.producto)}</b><span>${esc(p.g.codigo)}</span></td>
        <td class="n">${rango(p.g)}<span class="unidad">por ${esc(p.g.unidad)}</span></td>
        <td class="n">${p.tiendasCaptura || ''}</td>
        <td class="n">${p.bajo ? `${dinero(p.bajo.v)} ${siglas(p.bajo.siglas)}` : ''}</td>
        <td class="n">${p.alto ? `${dinero(p.alto.v)} ${siglas(p.alto.siglas)}` : ''}</td>
        <td class="c-riel">${riel(p.g, puntos)}</td>
        <td class="n ${p.dev == null ? '' : p.dev > 0 ? 't-arriba' : 't-abajo'}">${p.dev == null ? '' : desv(p.dev)}</td>
        <td>${chip(p.estado)}</td>
        <td class="c-siglas">${p.siglasFuera.map(siglas).join(' ')}</td>
      </tr>`;
    }
    return `<tbody>${html}</tbody>`;
  }

  function vProductos() {
    const S = estado.S, f = estado.f;
    const con = S.productos.filter(p => p.caps.length).length;
    const fuera = S.productos.filter(p => p.tiendasFuera).length;
    const titulo = !con ? 'Aún no hay precios capturados en esta semana.'
      : fuera ? `${fuera} de ${plural(con, 'producto con captura está', 'productos con captura están')} fuera de rango en alguna tienda.`
        : `Los ${plural(con, 'producto con captura está', 'productos con captura están')} dentro del rango.`;
    const sub = `La guía tiene ${S.productos.length} productos de Benda, Ossaba y Granos del País. De cada uno se muestra el precio más bajo y el más alto que se capturó en la semana.`;
    const fueraGuia = S.fueraDeGuia.length ? `<section class="panel"><h2>Capturados que no están en la guía</h2><div class="tabla-caja"><table>
        <thead><tr><th>Código o texto</th><th>Tienda</th><th class="n">Menudeo</th><th class="n">Mayoreo</th><th>Fecha</th></tr></thead>
        <tbody>${S.fueraDeGuia.map(x => x.caps.map(p => `<tr><td>${esc(x.codigo)}</td><td>${siglas(p.siglas)} ${tiendaNombre(p.t)}</td><td class="n">${dinero(p.men)}</td><td class="n">${dinero(p.may)}</td><td>${fecha(p.fecha)}</td></tr>`).join('')).join('')}</tbody>
      </table></div></section>` : '';
    return contexto() + lema(titulo, sub) + `<section class="panel">
      <div class="panel-cab">
        <h2>Comparativa por producto</h2>
        <div class="controles">
          ${segmentos('razon', [['TODAS', 'Todas'], ['BENDA', 'Benda'], ['OSSABA', 'Ossaba'], ['GRANOS DEL PAÍS', 'Granos del País']], f.razon)}
          ${segmentos('estadoProd', [['todos', 'Todos'], ['fuera', 'Con descuadre'], ['dentro', 'En rango'], ['sin', 'Sin reporte']], f.estadoProd)}
          <input type="search" id="q-prod" placeholder="Buscar producto o código" aria-label="Buscar producto o código" value="${esc(f.q)}">
        </div>
      </div>
      <div class="tabla-caja"><table class="t-productos" id="t-productos">
        <thead><tr><th>Producto</th><th class="n">Rango de la guía</th><th class="n">Tiendas con captura</th><th class="n">Más bajo</th><th class="n">Más alto</th><th>Contra el rango</th><th class="n">Desviación máxima</th><th>Estado</th><th>Tiendas fuera de rango</th></tr></thead>
        ${filasProductos()}
      </table></div>
    </section>` + fueraGuia;
  }

  // ------------------------------------------------------------ Cumplimiento
  function estadoVisita(v, completa) {
    if (!v) return ['falta', 'Sin captura'];
    if (completa(v)) return ['bien', 'Completa'];
    const f = [];
    if (!v.entrada) f.push('entrada');
    if (!(v.antes > 0)) f.push(v.antes === 0 ? 'foto del antes' : 'antes');
    if (!(v.despues > 0)) f.push(v.despues === 0 ? 'foto del después' : 'después');
    if (!v.salida) f.push('salida');
    return ['parcial', 'Falta ' + enLista(f)];
  }

  function detalleVisitas(p, completa) {
    const paso = ok => (ok ? '<span class="si">Sí</span>' : '<span class="no">No</span>');
    const fila = (f, s, t, v, fuera) => {
      const [cls, txt] = fuera ? ['fuera', 'Fuera de rutero'] : estadoVisita(v, completa);
      const min = v && v.entrada && v.salida ? Calculo.minutos(v.salida) - Calculo.minutos(v.entrada) : null;
      return `<tr><td>${fecha(f, fDia)}</td><td>${siglas(s)} ${esc(t || '')}</td>
        <td>${v && v.entrada ? esc(v.entrada) : paso(false)}</td>
        <td>${v ? (v.antes > 0 ? plural(v.antes, 'foto', 'fotos') : paso(false)) : paso(false)}</td>
        <td>${v ? (v.despues > 0 ? plural(v.despues, 'foto', 'fotos') : paso(false)) : paso(false)}</td>
        <td>${v && v.salida ? esc(v.salida) : paso(false)}</td>
        <td class="n">${min != null && min >= 0 ? min + ' min' : ''}</td>
        <td>${v ? (v.nPrecios ? plural(v.nPrecios, 'precio', 'precios') : v.ok ? 'Precios OK' : '') : ''}</td>
        <td>${v && v.agotados + v.sinEtiqueta ? plural(v.agotados + v.sinEtiqueta, 'faltante', 'faltantes') : ''}</td>
        <td><span class="chip ${cls}">${txt}</span></td></tr>`;
    };
    const filas = p.prog.map(x => fila(x.fecha, x.siglas, x.tienda, x.v, false)).concat(p.fuera.map(v => fila(v.fecha, v.siglas, v.t.nombre, v, true)));
    return `<div class="tabla-caja"><table class="t-detalle">
      <thead><tr><th>Día</th><th>Tienda</th><th>Entrada</th><th>Antes</th><th>Después</th><th>Salida</th><th class="n">En tienda</th><th>Precios</th><th>Faltantes</th><th>Estado</th></tr></thead>
      <tbody>${filas.join('') || '<tr><td colspan="10">Sin visitas programadas hasta el corte.</td></tr>'}</tbody></table></div>`;
  }

  function vCumplimiento() {
    const C = estado.S.cumplimiento, T = C.total;
    let titulo, sub;
    if (!T.programadas) {
      titulo = 'Todavía no hay visitas del rutero que contar en esta semana.';
      sub = 'Las visitas programadas se cuentan del lunes al último día con datos cargados.';
    } else {
      titulo = `${T.visitadas} de ${plural(T.programadas, 'visita del rutero tiene', 'visitas del rutero tienen')} captura; ${plural(T.completas, 'está completa', 'están completas')}.`;
      sub = `Cuenta del ${fecha(C.inicio, fLarga)} al ${fecha(C.corte, fLarga)}, último día con datos. Una visita completa tiene entrada, antes con foto, después con foto y salida. Precios y faltantes se cuentan aparte porque solo se mandan cuando hay algo que reportar.`;
    }
    let equipo = '';
    const filas = C.filas.map(p => {
      const abierto = estado.abiertos.has(p.promotor);
      const cab = p.equipo !== equipo ? `<tr class="fila-grupo"><th colspan="13" scope="colgroup">Equipo ${nombre(p.equipo)}</th></tr>` : '';
      equipo = p.equipo;
      const c = p.cumplimiento;
      return `${cab}<tr class="${abierto ? 'abierta' : ''}">
        <td class="c-prom"><button type="button" class="abrir" data-accion="promotor" data-promotor="${esc(p.promotor)}" aria-expanded="${abierto}">${nombre(p.promotor)}</button></td>
        <td class="n">${p.programadas}</td><td class="n">${p.visitadas}</td><td class="n">${pct(p.cobertura)}</td>
        <td class="n paso">${p.entrada}</td><td class="n paso">${p.antes}</td><td class="n paso">${p.despues}</td><td class="n paso">${p.salida}</td>
        <td class="n"><b>${p.completas}</b></td><td class="n">${p.preciosRevisados}</td><td class="n">${p.conFaltantes}</td><td class="n">${p.fueraRutero || ''}</td>
        <td class="c-cumple"><span class="medidor" aria-hidden="true"><i style="width:${c == null ? 0 : Math.round(c * 100)}%"></i></span><b>${pct(c)}</b></td>
      </tr>${abierto ? `<tr class="fila-detalle"><td colspan="13">${p.minutos != null ? `<p class="nota">Promedio en tienda: ${p.minutos} minutos.</p>` : ''}${detalleVisitas(p, C.completa)}</td></tr>` : ''}`;
    }).join('');

    const sin = C.sinCaptura.length ? `<div class="tabla-caja"><table>
        <thead><tr><th>Promotor</th><th>Tienda</th><th>Días sin captura</th></tr></thead>
        <tbody>${C.sinCaptura.map((x, i, l) => `<tr class="${i && l[i - 1].promotor === x.promotor ? 'mismo' : 'primero'}"><td>${i && l[i - 1].promotor === x.promotor ? '' : nombre(x.promotor)}</td><td class="nw">${siglas(x.siglas)} ${esc(x.tienda || '')}</td><td>${x.dias.map(d => fecha(d, fDia)).join(', ')}</td></tr>`).join('')}</tbody>
      </table></div>` : vacio(T.programadas ? 'Todas las visitas programadas tienen captura.' : 'Sin visitas programadas hasta el corte.');
    const fuera = C.fueraRutero.length ? `<div class="tabla-caja"><table>
        <thead><tr><th>Día</th><th>Quién</th><th>Tienda</th><th>Entrada</th><th>Salida</th></tr></thead>
        <tbody>${C.fueraRutero.map(v => `<tr><td>${fecha(v.fecha, fDia)}</td><td>${nombre(v.promotor)}</td><td>${siglas(v.siglas)} ${tiendaNombre(v.t)}</td><td>${esc(v.entrada || '')}</td><td>${esc(v.salida || '')}</td></tr>`).join('')}</tbody>
      </table></div>` : vacio('Ninguna visita fuera de rutero esta semana.');

    return contexto() + lema(titulo, sub) + cifras([
      [pct(T.cumplimiento), 'Cumplimiento', 'fuerte'],
      [T.programadas, 'Visitas programadas'],
      [T.visitadas, 'Visitadas'],
      [pct(T.cobertura), 'Cobertura'],
      [T.completas, 'Visitas completas', 'fuerte'],
      [T.preciosRevisados, 'Con precios revisados'],
      [T.fueraRutero, 'Fuera de rutero'],
    ]) + `<section class="panel">
      <h2>Por promotor</h2>
      <p class="nota">Elige un promotor para ver sus visitas una por una.</p>
      <div class="tabla-caja"><table class="t-cumple">
        <thead><tr><th>Promotor</th><th class="n">Programadas</th><th class="n">Visitadas</th><th class="n">Cobertura</th><th class="n">Entrada</th><th class="n">Antes</th><th class="n">Después</th><th class="n">Salida</th><th class="n">Completas</th><th class="n">Con precios</th><th class="n">Con faltantes</th><th class="n">Fuera de rutero</th><th>Cumplimiento</th></tr></thead>
        <tbody>${filas}</tbody>
      </table></div>
    </section>
    <div class="dos parejo">
      <section class="panel"><h2>Visitas del rutero sin captura</h2>${sin}</section>
      <section class="panel"><h2>Visitas fuera de rutero</h2><p class="nota">Visitas en un día o tienda que no marca el rutero, y las de las líderes de equipo.</p>${fuera}</section>
    </div>`;
  }

  // ------------------------------------------------------------ Faltantes y reportes
  function vFaltantes() {
    const X = estado.S.faltantes, f = estado.f;
    const total = X.agotados + X.sinEtiqueta;
    let titulo, sub;
    if (!total && !X.nReportes) {
      titulo = 'Aún no hay faltantes ni reportes en esta semana.';
      sub = 'Los promotores mandan AGOTADO cuando falta el producto, SIN ETIQUETA cuando está exhibido sin precio, y cualquier otro aviso llega como reporte.';
    } else {
      titulo = total ? `${plural(X.tiendas, 'tienda reporta', 'tiendas reportan')} ${plural(total, 'faltante', 'faltantes')}: ${plural(X.agotados, 'agotado', 'agotados')} y ${X.sinEtiqueta} sin etiqueta.` : 'Ninguna tienda reporta faltantes esta semana.';
      sub = `Además hay ${plural(X.nReportes, 'reporte', 'reportes')} de tienda. Un faltante repetido en la misma tienda cuenta una vez; vale el último aviso.`;
    }
    const maxP = Math.max(...X.topProductos.map(p => p.n), 1), maxT = Math.max(...X.topTiendas.map(t => t.n), 1);
    const barra = (x, max) => `<span class="rk-barra" aria-hidden="true"><i class="agotado" style="width:${(x.agotado / max * 100).toFixed(1)}%"></i><i class="sin-etq" style="width:${(x.sinEtiqueta / max * 100).toFixed(1)}%"></i></span>`;
    const topP = X.topProductos.length ? `<ol class="top">${X.topProductos.map(p => `<li>
        <span class="top-nombre">${p.g ? esc(p.g.producto) : esc(p.codigo)}<small>${p.g ? nombre(p.g.razon) : 'No está en la guía'}</small></span>
        <span class="top-n"><b>${p.n}</b><small>${plural(p.n, 'tienda', 'tiendas')}</small></span>
        ${barra(p, maxP)}<span class="top-siglas">${p.siglas.map(siglas).join(' ')}</span></li>`).join('')}</ol>` : vacio('Sin faltantes esta semana.');
    const topT = X.topTiendas.length ? `<ol class="top">${X.topTiendas.map(t => `<li>
        <span class="top-nombre">${siglas(t.t.siglas)} ${tiendaNombre(t.t)}<small>${promotores(t.t)}</small></span>
        <span class="top-n"><b>${t.n}</b><small>${plural(t.n, 'faltante', 'faltantes')}</small></span>
        ${barra(t, maxT)}<span class="top-siglas">${t.agotado ? plural(t.agotado, 'agotado', 'agotados') : ''}${t.agotado && t.sinEtiqueta ? ', ' : ''}${t.sinEtiqueta ? t.sinEtiqueta + ' sin etiqueta' : ''}</span></li>`).join('')}</ol>` : vacio('Sin faltantes esta semana.');

    const lista = X.lista.filter(x => f.tipoFal === 'todos' || x.tipo === f.tipoFal);
    const tabla = lista.length ? `<div class="tabla-caja"><table>
        <thead><tr><th>Tienda</th><th>Producto</th><th>Tipo</th><th>Fecha</th><th>Promotor</th></tr></thead>
        <tbody>${lista.map(x => `<tr><td class="nw">${siglas(x.siglas)} ${tiendaNombre(x.t)}</td>
          <td class="c-prod"><b>${x.g ? esc(x.g.producto) : esc(x.codigo || x.analisis || x.texto)}</b><span>${x.g ? esc(x.codigo) + ' ' + nombre(x.g.razon) : 'No está en la guía'}</span></td>
          <td>${chipTipo(x.tipo)}</td><td class="nw">${fecha(x.fecha)}</td><td>${nombre(x.promotor)}</td></tr>`).join('')}</tbody>
      </table></div>` : vacio('Sin faltantes de este tipo.');

    const reportes = X.reportes.length ? `<ul class="reportes">${X.reportes.map(r => `<li>
        <div class="rep-cab">${siglas(r.siglas)}<b>${tiendaNombre(r.t)}</b><span class="chip cat">${esc(r.categoria || 'OTRO').toLowerCase().replace(/^./, c => c.toUpperCase())}</span></div>
        <blockquote>${esc(r.texto.replace(/^\p{Ll}/u, c => c.toUpperCase()))}</blockquote>
        ${r.analisis ? `<p class="rep-analisis">${esc(r.analisis)}</p>` : ''}
        <p class="rep-pie">${nombre(r.promotor)}, ${fecha(r.fecha)} a las ${esc(r.hora)}</p></li>`).join('')}</ul>` : vacio('Sin reportes de tienda esta semana.');

    return contexto() + lema(titulo, sub) + cifras([
      [X.agotados, 'Productos agotados', 'agotado'],
      [X.sinEtiqueta, 'Productos sin etiqueta', 'sin-etq'],
      [X.tiendas, 'Tiendas con faltantes'],
      [X.productos, 'Productos distintos con faltante'],
      [X.nReportes, 'Reportes de tienda', 'fuerte'],
      [X.tiendasReporte, 'Tiendas con reporte'],
    ]) + `<div class="dos parejo">
      <section class="panel"><h2>Los 10 productos con más faltantes</h2>${topP}</section>
      <section class="panel"><h2>Las 10 tiendas con más faltantes</h2>${topT}</section>
    </div>
    <p class="leyenda suelta"><span class="ley agotado">Agotado</span><span class="ley sin-etq">Sin etiqueta</span></p>
    <div class="dos parejo">
      <section class="panel">
        <div class="panel-cab"><h2>Faltantes de la semana</h2>
          <div class="controles">${segmentos('tipoFal', [['todos', 'Todos'], ['AGOTADO', 'Agotado'], ['SIN ETIQUETA', 'Sin etiqueta']], f.tipoFal)}</div></div>
        ${tabla}
      </section>
      <section class="panel"><h2>Reportes de la semana</h2><p class="nota">Avisos de la tienda que no son un faltante, con las palabras del promotor.</p>${reportes}</section>
    </div>`;
  }

  // ------------------------------------------------------------ Base de datos
  const si = v => (v ? 'Sí' : '');
  const TABLAS = {
    precios: { titulo: 'Capturas de precios', dinero: [5, 6], cols: ['Fecha', 'Hora', 'Siglas', 'Promotor', 'Código', 'Menudeo', 'Mayoreo', 'Texto original', 'Nota de la carga'], filas: db => db.precios },
    visitas: { titulo: 'Capturas de visitas', cols: ['Fecha', 'Siglas', 'Promotor', 'Entrada', 'Salida', 'Fotos antes', 'Fotos después', 'Precios capturados', 'Precios OK', 'Agotados', 'Sin etiqueta', 'Nota'], filas: db => db.visitas.map(r => r.map((v, i) => (i === 8 ? si(v) : v))) },
    faltantes: { titulo: 'Capturas de faltantes y reportes', cols: ['Fecha', 'Hora', 'Siglas', 'Promotor', 'Tipo', 'Código', 'Texto original', 'Análisis', 'Categoría del reporte'], filas: db => db.faltantes },
    guia: { titulo: 'Guía de precios', dinero: [5, 6], cols: ['Código', 'Razón social', 'Familia', 'Producto', 'Unidad', 'Mínimo', 'Máximo', 'Nota'], filas: db => db.guia },
    rutero: { titulo: 'Rutero', cols: ['Siglas', 'Tienda', 'Equipo', 'Promotor', 'Días de visita'], filas: db => db.rutero },
  };

  function filasBase() {
    const t = TABLAS[estado.f.tabla], q = estado.f.qBase.trim().toLowerCase();
    let filas = t.filas(estado.db);
    if (q) filas = filas.filter(r => r.join(' ').toLowerCase().includes(q));
    return { t, filas };
  }

  function tablaBase() {
    const { t, filas } = filasBase();
    const ver = filas.slice(0, estado.f.limite);
    const pesos = t.dinero || [];
    const celda = (v, i) => (v == null ? '' : typeof v === 'number' ? (pesos.includes(i) ? dinero(v) : v) : esc(v));
    const corta = v => typeof v === 'number' || (typeof v === 'string' && v.length <= 12);
    return `<p class="nota" id="base-cuenta">${plural(filas.length, 'renglón', 'renglones')}${filas.length > ver.length ? `; se muestran los primeros ${ver.length}` : ''}.</p>
      <div class="tabla-caja alta"><table class="t-base">
        <thead><tr>${t.cols.map(c => `<th>${c}</th>`).join('')}</tr></thead>
        <tbody>${ver.map(r => `<tr>${t.cols.map((c, i) => `<td class="${typeof r[i] === 'number' ? 'n' : corta(r[i]) ? 'nw' : ''}">${celda(r[i], i)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${t.cols.length}">Sin renglones.</td></tr>`}</tbody>
      </table></div>
      ${filas.length > ver.length ? '<button type="button" class="enlace" data-accion="mas">Mostrar más renglones</button>' : ''}`;
  }

  function descargarCsv() {
    const { t, filas } = filasBase();
    // Los textos vienen de WhatsApp: se evita que una hoja de cálculo los tome como fórmula.
    const celda = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s) && typeof v !== 'number') s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const csv = '﻿' + [t.cols, ...filas].map(r => t.cols.map((c, i) => celda(r[i])).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `${estado.f.tabla}-${Calculo.hoy()}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function vBase() {
    const B = estado.B, db = estado.db, f = estado.f;
    const ult = B.bitacora[B.bitacora.length - 1];
    const titulo = `La base guarda ${plural(db.precios.length, 'precio', 'precios')}, ${plural(db.visitas.length, 'visita', 'visitas')} y ${plural(db.faltantes.length, 'faltante o reporte', 'faltantes y reportes')}.`;
    const sub = ult ? `Última carga: ${momento(ult.carga)}, con mensajes hasta el ${fecha(B.ultimo || ult.hasta, fLarga)}. Se actualiza cada vez que se carga el ZIP de un grupo de WhatsApp.`
      : 'Todavía no se ha cargado ningún chat. Se actualiza cada vez que se carga el ZIP de un grupo de WhatsApp.';
    const bitacora = B.bitacora.length ? `<div class="tabla-caja"><table>
        <thead><tr><th>Fecha de carga</th><th>Archivo</th><th>Mensajes desde</th><th>Mensajes hasta</th><th class="n">Precios nuevos</th><th class="n">Visitas nuevas</th><th class="n">Faltantes y reportes nuevos</th><th>Avisos</th></tr></thead>
        <tbody>${B.bitacora.slice().reverse().map(b => `<tr><td class="nw">${momento(b.carga)}</td><td>${esc(b.archivos)}</td><td class="nw">${fecha(b.desde)}</td><td class="nw">${fecha(b.hasta)}</td><td class="n">${b.precios}</td><td class="n">${b.visitas}</td><td class="n">${b.faltantes}</td><td class="texto">${esc(b.avisos)}</td></tr>`).join('')}</tbody>
      </table></div>` : vacio('Aún no hay cargas.');
    return lema(titulo, sub) + `<section class="panel"><h2>Bitácora de cargas</h2>${bitacora}</section>
    <section class="panel">
      <div class="panel-cab"><h2>Consultar la base</h2>
        <div class="controles">
          ${segmentos('tabla', Object.entries(TABLAS).map(([k, t]) => [k, t.titulo.replace('Capturas de ', '').replace(/^./, c => c.toUpperCase())]), f.tabla)}
          <input type="search" id="q-base" placeholder="Buscar en la tabla" aria-label="Buscar en la tabla" value="${esc(f.qBase)}">
          <button type="button" class="boton" data-accion="csv">Descargar CSV</button>
        </div></div>
      <div id="base-tabla">${tablaBase()}</div>
    </section>
    <div class="dos parejo">
      <section class="panel"><h2>Cómo captura el promotor</h2>
        <p class="nota">Seis pasos. Cada mensaje empieza con las siglas de la tienda.</p>
        <ol class="pasos">
          <li><b>Al llegar</b><code>ZPR ENTRADA</code> con foto de la fachada. La hora del mensaje es la hora de entrada.</li>
          <li><b>Antes de acomodar</b><code>ZPR ANTES</code> con foto del anaquel.</li>
          <li><b>Al terminar</b><code>ZPR DESPUÉS</code> con foto del anaquel.</li>
          <li><b>Precios fuera de rango</b><code>ZPR PRECIOS</code> y debajo un producto por renglón: código, menudeo y mayoreo, como <code>9900504 14.80 13.00</code>. Si todo está en rango: <code>ZPR PRECIOS OK</code>.</li>
          <li><b>Faltantes</b><code>ZPR AGOTADO 9201611</code> cuando falta el producto y <code>ZPR SIN ETIQUETA 9205017</code> cuando está exhibido sin precio.</li>
          <li><b>Al irse</b><code>ZPR SALIDA</code>. La hora del mensaje es la hora de salida.</li>
        </ol>
      </section>
      <section class="panel"><h2>Reglas de cálculo</h2>
        <dl class="reglas">
          <dt>Rango</dt><dd>Mínimo y máximo de la guía. Vale igual para menudeo y mayoreo.</dd>
          <dt>Descuadre</dt><dd>Un precio está fuera de rango si el más alto pasa del máximo o el más bajo queda bajo el mínimo. La desviación es el porcentaje sobre el máximo (positiva) o bajo el mínimo (negativa).</dd>
          <dt>Repetidos</dt><dd>De un mismo producto en la misma tienda y semana cuenta la última captura. Igual con los faltantes.</dd>
          <dt>Semana</dt><dd>De lunes a domingo. Las visitas programadas se cuentan del lunes al último día con datos${B.config.inicio ? `, y nunca antes del ${fecha(B.config.inicio, F({ day: 'numeric', month: 'long', year: 'numeric' }))}, cuando empezó la captura` : ''}.</dd>
          <dt>Visita completa</dt><dd>Entrada, antes con foto, después con foto y salida.</dd>
          <dt>Cumplimiento</dt><dd>Visitas del rutero completas entre visitas programadas. Cobertura: visitas del rutero con captura entre programadas.</dd>
        </dl>
      </section>
    </div>`;
  }

  // ------------------------------------------------------------ pintar y eventos
  const PINTAR = { precios: vPrecios, productos: vProductos, cumplimiento: vCumplimiento, faltantes: vFaltantes, base: vBase };

  function pintar(arriba) {
    const B = estado.B;
    $('#nav').innerHTML = VISTAS.map(([id, t]) => `<a href="#${id}/${estado.lunes}" ${estado.vista === id ? 'aria-current="page"' : ''}>${t}</a>`).join('');
    const i = B.semanas.indexOf(estado.lunes);
    $('#semana').innerHTML = `<button type="button" data-accion="semana" data-paso="1" ${i >= B.semanas.length - 1 ? 'disabled' : ''} aria-label="Semana anterior">‹</button>
      <select id="sel-semana" aria-label="Semana que se muestra">${B.semanas.map(l => `<option value="${l}" ${l === estado.lunes ? 'selected' : ''}>${rangoSemana(l)}</option>`).join('')}</select>
      <button type="button" data-accion="semana" data-paso="-1" ${i <= 0 ? 'disabled' : ''} aria-label="Semana siguiente">›</button>`;
    $('#semana').hidden = estado.vista === 'base';
    $('#vista').innerHTML = PINTAR[estado.vista]();
    $('#pie').textContent = B.actualizado ? `Base actualizada el ${momento(B.actualizado)}.` : '';
    document.title = `${VISTAS.find(v => v[0] === estado.vista)[1]} – Chequeo de precios`;
    if (arriba) window.scrollTo(0, 0);
  }

  function ruta() {
    const [v, l] = location.hash.replace(/^#/, '').split('/');
    const B = estado.B;
    const vista = PINTAR[v] ? v : 'precios';
    const lunes = B.semanas.includes(l) ? l : (B.semanas.includes(estado.lunes) ? estado.lunes : B.semanas[0]);
    const cambio = vista !== estado.vista;
    if (lunes !== estado.lunes || !estado.S) { estado.lunes = lunes; estado.S = Calculo.semana(B, lunes); }
    estado.vista = vista;
    pintar(cambio);
  }
  const ir = (vista, lunes) => { const h = `#${vista}/${lunes}`; if (location.hash === h) ruta(); else location.hash = h; };

  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-accion],[data-filtro]');
    if (!el) return;
    const f = estado.f;
    if (el.dataset.filtro) { f[el.dataset.filtro] = el.dataset.valor; f.limite = 200; pintar(false); return; }
    switch (el.dataset.accion) {
      case 'semana': { const B = estado.B; const l = B.semanas[B.semanas.indexOf(estado.lunes) + Number(el.dataset.paso)]; if (l) ir(estado.vista, l); break; }
      case 'tienda': f.tienda = el.dataset.siglas && f.tienda !== el.dataset.siglas ? el.dataset.siglas : null; pintar(false); break;
      case 'promotor': { const p = el.dataset.promotor; if (estado.abiertos.has(p)) estado.abiertos.delete(p); else estado.abiertos.add(p); pintar(false); break; }
      case 'mas': f.limite += 500; $('#base-tabla').innerHTML = tablaBase(); break;
      case 'csv': descargarCsv(); break;
      case 'salir': Cifrado.olvidar(); location.hash = ''; location.reload(); break;
    }
  });
  document.addEventListener('change', ev => { if (ev.target.id === 'sel-semana') ir(estado.vista, ev.target.value); });
  // Las búsquedas repintan solo la tabla para no perder el cursor.
  document.addEventListener('input', ev => {
    if (ev.target.id === 'q-prod') { estado.f.q = ev.target.value; const t = $('#t-productos'); t.tBodies[0].outerHTML = filasProductos(); }
    if (ev.target.id === 'q-base') { estado.f.qBase = ev.target.value; estado.f.limite = 200; $('#base-tabla').innerHTML = tablaBase(); }
  });
  window.addEventListener('hashchange', () => { if (estado.B) ruta(); });

  // ------------------------------------------------------------ acceso
  function cargarSobre() {
    return new Promise((ok, no) => {
      const s = document.createElement('script');
      const prueba = new URLSearchParams(location.search).has('prueba'); // base de ejemplo local; no se publica
      s.src = (prueba ? 'privado/prueba.js' : 'datos/base.js') + '?v=' + Date.now();
      s.onload = () => (window.BASE_CIFRADA ? ok(window.BASE_CIFRADA) : no(new Error('SIN BASE')));
      s.onerror = () => no(new Error('SIN BASE'));
      document.head.appendChild(s);
    });
  }

  function entrar(db) {
    estado.db = db;
    estado.B = Calculo.preparar(db);
    $('#acceso').hidden = true;
    $('#app').hidden = false;
    ruta();
  }

  async function iniciar() {
    const msg = $('#acceso-msg'), boton = $('#entrar'), campo = $('#clave');
    let sobre;
    try { sobre = await cargarSobre(); }
    catch (e) { msg.textContent = 'No se pudo descargar la base de datos. Revisa la conexión y vuelve a cargar la página.'; boton.disabled = true; return; }
    if (!window.crypto || !crypto.subtle || typeof DecompressionStream === 'undefined') {
      msg.textContent = 'Este navegador no puede abrir la base. Usa una versión reciente de Chrome, Edge, Safari o Firefox.'; boton.disabled = true; return;
    }
    $('#acceso-fecha').textContent = sobre.actualizado ? `Base actualizada el ${momento(sobre.actualizado)}` : '';
    const guardadas = Cifrado.recordadas(sobre);
    if (guardadas) {
      try { entrar(await Cifrado.abrir(sobre, guardadas)); return; } catch (e) { Cifrado.olvidar(); }
    }
    campo.focus();
    $('#form-acceso').addEventListener('submit', async ev => {
      ev.preventDefault();
      if (!campo.value.trim()) return;
      boton.disabled = true; boton.textContent = 'Abriendo…'; msg.textContent = '';
      try {
        const llaves = await Cifrado.derivar(campo.value, sobre);
        const db = await Cifrado.abrir(sobre, llaves);
        Cifrado.recordar(sobre, llaves, $('#recordar').checked);
        campo.value = '';
        entrar(db);
      } catch (e) {
        msg.textContent = e.message === 'CLAVE' ? 'La clave no coincide. Revisa mayúsculas, guiones y números.' : 'No se pudo abrir la base. Vuelve a cargar la página e intenta de nuevo.';
        campo.select();
      }
      boton.disabled = false; boton.textContent = 'Entrar';
    });
  }

  iniciar();
})();
