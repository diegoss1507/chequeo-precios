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
  const fDiaMes = F({ day: 'numeric', month: 'short' });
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
    f: { tienda: null, sentido: 'todos', razon: 'TODAS', estadoProd: 'todos', q: '', tipoFal: 'todos', razonFal: 'TODAS', cadena: null, tabla: 'precios', qBase: '', limite: 200 },
    abiertos: new Set(),
    rut: null,      // copia del rutero mientras se edita: { filas, vacios, descartar }
    aviso: '',      // mensaje que se muestra una vez arriba del rutero
    llaves: null, sobre: null,
  };
  const VISTAS = [['precios', 'Precios'], ['productos', 'Productos'], ['competencia', 'Competencias'], ['calidad', 'Calidad-precio'], ['mapa', 'Mapa'], ['cumplimiento', 'Cumplimiento'], ['faltantes', 'Faltantes y reportes'], ['rutero', 'Rutero'], ['presentacion', 'Presentación'], ['base', 'Base de datos'], ['llaves', 'Llaves']];

  // La semana se nombra siempre por su número del año (de lunes a domingo), sin importar cada cuándo se exporten los chats.
  const numSemana = lunes => Calculo.semanaDelAnio(lunes).n;
  function contexto() {
    const S = estado.S;
    const hasta = S.corte ? `Datos hasta el ${fecha(S.corte, fLarga)}.` : 'Sin datos cargados en esta semana.';
    return `<p class="contexto"><b>Semana ${numSemana(S.lunes)} del año:</b> ${rangoSemana(S.lunes, true)}. ${hasta}</p>`;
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
  // Los botones de razón social cambian la pestaña al resumen de esa razón: en qué tiendas está agotado cada
  // producto suyo. Sale de la semana elegida arriba, así que se actualiza solo con cada carga y cada cambio de semana.
  const ORDEN_RAZON = ['GRANOS DEL PAÍS', 'BENDA', 'OSSABA'];
  const razonSocial = r => nombre(r).replace(/ (Del|De|La|Las|Los|El|Y) /g, m => m.toLowerCase());
  const tiendaCorta = t => esc(t.nombre && !/^por confirmar$/i.test(t.nombre.trim()) ? t.nombre : t.siglas);
  const diaMes = s => fecha(s, fDiaMes);
  // cada elemento de una lista va entero en un renglón, con su separador pegado
  const enRenglon = (l, sep) => l.map((x, i) => `<span class="nw">${x}${i < l.length - 1 ? sep : ''}</span>`).join(' ');

  function barraRazon(X, actual) {
    const lugar = r => { const i = ORDEN_RAZON.indexOf(r); return i < 0 ? ORDEN_RAZON.length : i; };
    const razones = X.razones.slice().sort((a, b) => lugar(a) - lugar(b) || a.localeCompare(b, 'es'));
    if (!razones.length) return '';
    return `<div class="fr-barra no-imp"><b>Razón social</b>
      <div class="controles">${segmentos('razonFal', [['TODAS', 'Todas'], ...razones.map(r => [r, razonSocial(r)])], actual)}
      ${actual === 'TODAS' ? '' : '<button type="button" class="fr-imprimir" data-accion="imprimir">Imprimir o guardar en PDF</button>'}</div></div>`;
  }

  function faltantesRazon(R) {
    const rs = razonSocial(R.razon);
    const titulo = R.pares ? `${plural(R.tiendas.length, 'tienda tiene', 'tiendas tienen')} agotado algún producto de ${rs}.`
      : `Ninguna tienda reporta agotados de ${rs} esta semana.`;
    const sub = `De ${plural(R.visitadas, 'tienda visitada', 'tiendas visitadas')} esta semana. Cada producto cuenta una vez por tienda y vale el último aviso. «Siguen» son los que venían en la lista de faltantes más reciente que mandó su tienda; si ya no venían, pueden haberse resurtido.`;
    const max = Math.max(...R.productos.map(p => p.n), 1);
    const filasP = R.productos.map(p => {
      const sig = p.lista.filter(x => x.vigente).map(x => tiendaCorta(x.t));
      const ya = p.lista.filter(x => !x.vigente).map(x => `${tiendaCorta(x.t)} (${diaMes(x.fecha)})`);
      return `<tr class="${p.n ? '' : 'fr-cero'}"><td class="c-prod"><b>${esc(p.g.producto)}</b><span>${esc(p.g.codigo)}</span><span>${esc(p.g.familia)}</span></td>
        <td class="n fr-n" data-r="${p.n === 1 ? 'tienda' : 'tiendas'}"><b>${p.n}</b>${p.n ? `<span class="fr-medida" aria-hidden="true"><i style="width:${(p.n / max * 100).toFixed(1)}%"></i></span>` : ''}</td>
        <td class="n fr-n" data-r="${p.vigentes === 1 ? 'sigue' : 'siguen'}">${p.vigentes}</td>
        <td class="fr-lista">${p.n ? '' : 'Sin faltantes reportados esta semana.'}${sig.length ? `<p>${enRenglon(sig, ',')}</p>` : ''}${ya.length ? `<p class="fr-ya"><b>Ya no en el último reporte:</b> ${enRenglon(ya, ',')}</p>` : ''}</td></tr>`;
    }).join('');
    const filasT = R.tiendas.map(x => {
      const sig = x.lista.filter(y => y.vigente).map(y => esc(y.g.producto));
      const ya = x.lista.filter(y => !y.vigente).map(y => `${esc(y.g.producto)} (${diaMes(y.fecha)})`);
      return `<tr><td class="fr-tienda">${siglas(x.t.siglas)}<b>${tiendaCorta(x.t) === esc(x.t.siglas) ? 'Nombre por confirmar' : tiendaCorta(x.t)}</b>
          <small>${x.t.equipo ? nombre(x.t.equipo) + ' · ' : ''}último reporte: ${fecha(x.ultima)}</small></td>
        <td class="n fr-n" data-r="${x.n === 1 ? 'producto' : 'productos'}"><b>${x.n}</b></td>
        <td class="fr-lista">${sig.length ? `<p><b>Agotados en su último reporte:</b> ${enRenglon(sig, ' ·')}</p>` : ''}${ya.length ? `<p class="fr-ya"><b>Reportados antes, ya no en el último:</b> ${enRenglon(ya, ' ·')}</p>` : ''}</td></tr>`;
    }).join('');
    const masP = R.productos.filter(p => p.n).slice(0, 3).map(p => `${esc(p.g.producto)} (${plural(p.n, 'tienda', 'tiendas')})`);
    const masT = R.tiendas.slice(0, 5).map(x => `${tiendaCorta(x.t)} (${x.n})`);
    const notas = [`<b>Alcance.</b> ${plural(R.visitadas, 'tienda visitada', 'tiendas visitadas')} en la semana; ${plural(R.conLista, 'mandó', 'mandaron')} lista de faltantes de algún producto. Una tienda que no aparece aquí no reportó agotados de ${rs}, o no mandó lista.`];
    if (R.sinEtiqueta.length) notas.push(`<b>Sin etiqueta de precio</b> (hay producto y falta la etiqueta; no se cuentan): ${R.sinEtiqueta.map(x => `${esc(x.g.producto)} en ${tiendaCorta(x.t)} (${diaMes(x.fecha)})`).join('; ')}.`);
    if (R.dudosos.length) notas.push(`<b>Códigos por confirmar</b> (mal tecleados en la lista de faltantes; no están en la guía y no se cuentan): ${R.dudosos.map(x => `${esc(x.codigo)} en ${tiendaCorta(x.t)} el ${diaMes(x.fecha)}, puede ser ${x.parecidos.map(g => `${esc(g.producto)} (${esc(g.codigo)})`).join(' o ')}`).join('; ')}.`);

    return lema(titulo, sub) + cifras([
      [R.tiendas.length, 'Tiendas con algún producto agotado', 'fuerte'],
      [R.pares, 'Faltantes, uno por producto y tienda'],
      [R.vigentes, `Siguen en el último reporte de su tienda (${plural(R.tiendasVigentes, 'tienda', 'tiendas')})`, 'arriba'],
      [`${R.conFaltante} de ${R.guia}`, `Productos de ${rs} con faltante`],
    ]) + (R.pares ? `<ul class="fr-puntos">
        <li>Productos con más tiendas: ${enLista(masP)}.</li>
        <li>Tiendas con más productos agotados: ${enLista(masT)}.</li>
      </ul>` : '') + `
    <section class="panel fr"><h2>Por producto</h2>
      <p class="nota">Tiendas donde cada producto se reportó agotado. «Siguen» son las tiendas donde venía en su último reporte.</p>
      <div class="tabla-caja"><table>
        <thead><tr><th>Producto</th><th class="n">Tiendas</th><th class="n">Siguen</th><th>Tiendas con faltante</th></tr></thead>
        <tbody>${filasP}</tbody></table></div>
    </section>
    ${R.pares ? `<section class="panel fr"><h2>Por tienda</h2>
      <p class="nota">${plural(R.tiendas.length, 'tienda', 'tiendas')}, de la que tiene más productos agotados a la que tiene menos.</p>
      <div class="tabla-caja"><table>
        <thead><tr><th>Tienda</th><th class="n">Productos</th><th>Productos de ${rs} agotados</th></tr></thead>
        <tbody>${filasT}</tbody></table></div>
    </section>` : ''}
    <div class="fr-notas">${notas.map(n => `<p>${n}</p>`).join('')}</div>`;
  }

  function vFaltantes() {
    const X = estado.S.faltantes, f = estado.f;
    if (!X.razones.includes(f.razonFal)) f.razonFal = 'TODAS';
    const botones = barraRazon(X, f.razonFal);
    if (f.razonFal !== 'TODAS') return contexto() + botones + faltantesRazon(X.porRazon(f.razonFal));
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

    return contexto() + botones + lema(titulo, sub) + cifras([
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

  // ------------------------------------------------------------ Competencias
  // Precios que los promotores levantan en otras cadenas, contra el precio de Zorro del mismo producto.
  // «Positivo» es a favor de Zorro (vende más barato); «negativo», en contra (vende más caro). Sigue la semana elegida.
  const CADENAS_FIJAS = ['Xalapeño', 'Scorpion'];
  const VEREDICTO = { positivo: ['bien', 'Positivo'], negativo: ['falta', 'Negativo'], igual: ['nada', 'Mismo precio'] };
  const conSigno = v => (Math.abs(v) < 0.005 ? dinero(0) : (v > 0 ? '+' : '−') + dinero(Math.abs(v)));
  // menudeo en grande y mayoreo abajo; cuando solo hay un precio, ese
  const dosPrecios = (men, may) => (men == null && may == null ? '—'
    : `<b>${dinero(men != null ? men : may)}</b>${men != null && may != null ? `<small>mayoreo ${dinero(may)}</small>` : men == null ? '<small>mayoreo</small>' : ''}`);

  function origenZorro(x, q) {
    const r = x.ref;
    if (!r) return '';
    if (r.tipo === 'tienda') return `<small>${esc(r.siglas)}${r.fecha !== q.fecha ? ', ' + diaMes(r.fecha) : ''}</small>`;
    if (r.tipo === 'comun') return `<small>${r.de === 1 ? `solo lo capturó ${esc(r.siglas)}` : r.n > 1 ? `el más común: ${r.n} de ${r.de} tiendas` : `precio de en medio entre ${r.de} tiendas`}</small>`;
    return `<small>${esc(r.siglas)}, ${diaMes(r.fecha)} (captura anterior)</small>`;
  }

  function filaCompetencia(x, q) {
    const escrito = x.producto && x.g && !mayus(x.g.producto).includes(mayus(x.producto)) ? `<span>escrito: «${esc(x.producto)}»</span>` : '';
    const prod = `<td class="c-prod"><b>${esc(x.g ? x.g.producto : x.producto || x.codigo)}</b>${x.g && /^\d+$/.test(x.codigo) ? `<span>${esc(x.codigo)}</span>` : ''}${escrito}${x.nota ? `<span class="vs-nota">${esc(x.nota)}</span>` : ''}</td>`;
    const otra = `<td class="vs-p" data-r="${esc(q.cadena)}">${dosPrecios(x.men, x.may)}</td>`;
    if (!x.veredicto) {
      return `<tr class="vs-sin">${prod}${otra}<td class="vs-p" data-r="Zorro">${x.ref ? dosPrecios(x.ref.men, x.ref.may) + origenZorro(x, q) : '—'}</td>
        <td class="vs-d" data-r="Diferencia">—</td><td class="vs-v"><span class="chip nada">${x.ref ? 'No se puede comparar' : 'Sin precio de Zorro'}</span></td></tr>`;
    }
    const base = x.cMen || x.cMay, cls = x.veredicto === 'negativo' ? 't-arriba' : x.veredicto === 'positivo' ? 't-bien' : '';
    const dif = x.veredicto === 'igual' ? '<b>Igual</b>'
      : `<b class="${cls}">${conSigno(base.dif)}</b><small>${desv(base.pct)}${x.cMen ? '' : ' en mayoreo'}</small>`;
    const difMay = x.cMen && x.cMay ? `<small>mayoreo ${conSigno(x.cMay.dif)}</small>` : '';
    return `<tr>${prod}${otra}<td class="vs-p" data-r="Zorro">${dosPrecios(x.ref.men, x.ref.may)}${origenZorro(x, q)}</td>
      <td class="vs-d" data-r="Diferencia">${dif}${difMay}</td><td class="vs-v"><span class="chip ${VEREDICTO[x.veredicto][0]}">${VEREDICTO[x.veredicto][1]}</span></td></tr>`;
  }

  function chequeoCompetencia(q) {
    const titulo = `${esc(q.cadena)}${q.sucursal ? ' ' + esc(q.sucursal) : ''}`;
    const hay = q.comparadas.length + q.sinZorro.length;
    const contra = !hay ? '' : q.siglas ? ` Se compara con Zorro ${tiendaCorta(q.t)} (${esc(q.siglas)}), con los precios que mandó ese día.`
      : ' Se compara con el precio más común de Zorro en la semana, entre las tiendas que lo capturaron.';
    const cuenta = q.comparados ? `${plural(q.comparados, 'precio comparado', 'precios comparados')}: ${plural(q.positivos, 'positivo', 'positivos')}, ${plural(q.negativos, 'negativo', 'negativos')} y ${q.iguales} con el mismo precio.`
      : hay ? 'Ningún producto se pudo comparar.' : `${plural(q.sinGuia.length, 'precio anotado', 'precios anotados')}; ninguno es de un producto que esté en la guía de Zorro.`;
    const filas = [...q.comparadas, ...q.sinZorro].map(x => filaCompetencia(x, q)).join('');
    const otros = q.sinGuia.length ? `<div class="vs-otros"><h3>Sin producto igual en la guía de Zorro (${q.sinGuia.length})</h3>
        <p class="nota">Precios de ${esc(q.cadena)} que quedan anotados como los escribieron: son marcas o productos que Zorro no tiene con ese nombre.</p>
        <ul>${q.sinGuia.map(x => `<li><span>${esc(x.producto)}</span><span>${dinero(x.men != null ? x.men : x.may)}${x.men != null && x.may != null ? ` · mayoreo ${dinero(x.may)}` : ''}</span></li>`).join('')}</ul></div>` : '';
    return `<section class="panel vs"><h2>${titulo}${q.sucursal ? '' : ' <small>(sucursal sin anotar)</small>'}</h2>
      <p class="nota">Chequeo del ${fecha(q.fecha, fLarga)}.${contra} ${cuenta}</p>
      ${q.nota ? `<p class="vs-aviso"><b>Por confirmar.</b> ${esc(q.nota)}</p>` : ''}
      ${filas ? `<div class="tabla-caja"><table>
        <thead><tr><th>Producto</th><th class="n">${esc(q.cadena)}</th><th class="n">Zorro</th><th class="n">Diferencia de Zorro</th><th>Para Zorro</th></tr></thead>
        <tbody>${filas}</tbody></table></div>` : ''}
      ${otros}</section>`;
  }

  function vCompetencia() {
    const B = estado.B, C = estado.S.competencia, f = estado.f;
    const cadenas = [...CADENAS_FIJAS, ...[...new Set(B.competencia.map(c => c.cadena))].filter(c => !CADENAS_FIJAS.includes(c)).sort((a, b) => a.localeCompare(b, 'es'))];
    if (!cadenas.includes(f.cadena)) f.cadena = cadenas.find(c => C.porCadena.has(c)) || cadenas[0];
    const X = C.porCadena.get(f.cadena), cad = esc(f.cadena);
    const barra = `<div class="fr-barra no-imp"><b>Cadena</b>
      <div class="controles">${segmentos('cadena', cadenas.map(c => [c, esc(c)]), f.cadena)}
      ${X ? '<button type="button" class="fr-imprimir" data-accion="imprimir">Imprimir o guardar en PDF</button>' : ''}</div></div>`;
    if (!X) {
      const otras = B.semanas.filter(l => B.competencia.some(c => c.cadena === f.cadena && Calculo.lunesDe(c.fecha) === l));
      const sub = otras.length ? `Sí hay en ${enLista(otras.map(l => `<a href="#competencia/${l}">la semana ${numSemana(l)} (${rangoSemana(l)})</a>`))}.`
        : 'Todavía no se ha cargado ningún chequeo de esta cadena. Los promotores lo mandan por WhatsApp como «Precios Scorpion Xochimilco» y debajo un producto por renglón con su precio.';
      return contexto() + barra + lema(`Esta semana no hay chequeo de precios en ${cad}.`, sub);
    }
    const titulo = !X.comparados ? `${cad}: ${plural(X.nSinGuia + X.nSinZorro, 'precio capturado', 'precios capturados')}, ninguno con producto igual en la guía de Zorro.`
      : X.negativos ? `Zorro vende más caro que ${cad} en ${X.negativos} de ${plural(X.comparados, 'precio comparado', 'precios comparados')}.`
        : `Zorro no vende más caro que ${cad} en ninguno de los ${plural(X.comparados, 'precio comparado', 'precios comparados')}.`;
    const sub = `${plural(X.chequeos.length, 'chequeo', 'chequeos')} de ${cad} en la semana. <b>Positivo</b> es a favor de Zorro: vende más barato que ${cad}. <b>Negativo</b> es en contra: Zorro vende más caro. La diferencia es el precio de Zorro menos el de ${cad}; se compara el menudeo y, cuando no lo hay de los dos lados, el mayoreo.`;
    return contexto() + barra + lema(titulo, sub) + cifras([
      [X.comparados, 'Precios comparados', 'fuerte'],
      [X.positivos, 'Positivos: Zorro más barato', 'bien'],
      [X.negativos, 'Negativos: Zorro más caro', 'arriba'],
      [X.iguales, 'Con el mismo precio'],
      [X.nSinGuia + X.nSinZorro, 'Sin comparación'],
    ]) + X.chequeos.map(chequeoCompetencia).join('');
  }

  // ------------------------------------------------------------ Base de datos
  const si = v => (v ? 'Sí' : '');
  const TABLAS = {
    precios: { titulo: 'Capturas de precios', dinero: [5, 6], cols: ['Fecha', 'Hora', 'Siglas', 'Promotor', 'Código', 'Menudeo', 'Mayoreo', 'Texto original', 'Nota de la carga'], filas: db => db.precios },
    visitas: { titulo: 'Capturas de visitas', cols: ['Fecha', 'Siglas', 'Promotor', 'Entrada', 'Salida', 'Fotos antes', 'Fotos después', 'Precios capturados', 'Precios OK', 'Agotados', 'Sin etiqueta', 'Nota'], filas: db => db.visitas.map(r => r.map((v, i) => (i === 8 ? si(v) : v))) },
    faltantes: { titulo: 'Capturas de faltantes y reportes', cols: ['Fecha', 'Hora', 'Siglas', 'Promotor', 'Tipo', 'Código', 'Texto original', 'Análisis', 'Categoría del reporte'], filas: db => db.faltantes },
    competencia: { titulo: 'Capturas de competencia', dinero: [8, 9], cols: ['Fecha', 'Hora', 'Cadena', 'Sucursal', 'Tienda de Zorro', 'Promotor', 'Código', 'Producto como lo escribieron', 'Menudeo', 'Mayoreo', 'Renglón original', 'Nota'], filas: db => db.competencia || [] },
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

  // ------------------------------------------------------------ Rutero
  // Se ve y se edita a mano. Al editar se trabaja sobre una copia (estado.rut); nada cambia hasta guardar.
  const DIAS = ['L', 'MA', 'MI', 'J', 'V', 'S', 'D'];
  const DIA_ROT = ['L', 'Ma', 'Mi', 'J', 'V', 'S', 'D'];
  const DIA_NOMBRE = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  const mayus = s => String(s || '').normalize('NFD').replace(/\p{Mn}/gu, '').toUpperCase().replace(/\s+/g, ' ').trim();
  const diasDe = s => new Set(String(s || '').split(/\s+/).filter(Boolean));
  const diasTexto = set => DIAS.filter(d => set.has(d)).join(' ');
  const hayCambios = () => !!estado.rut && JSON.stringify(estado.rut.filas) !== JSON.stringify(estado.db.rutero);
  const fechaLarga = s => fecha(s, F({ day: 'numeric', month: 'long', year: 'numeric' }));

  function vRutero() {
    const R = estado.rut, edit = !!R;
    const filas = edit ? R.filas : estado.db.rutero;
    const grupos = new Map(), conRuta = new Set(), sinRuta = [];
    filas.forEach((r, i) => {
      if (!r[3]) return;
      if (!grupos.has(r[3])) grupos.set(r[3], { promotor: r[3], equipo: r[2] || '', filas: [] });
      grupos.get(r[3]).filas.push({ i, r });
      conRuta.add(r[0]);
    });
    filas.forEach((r, i) => { if (!r[3] && !conRuta.has(r[0])) sinRuta.push({ i, r }); });
    if (edit) for (const v of R.vacios) if (!grupos.has(v.promotor)) grupos.set(v.promotor, { promotor: v.promotor, equipo: v.equipo, filas: [] });
    const lista = [...grupos.values()].sort((a, b) => a.equipo.localeCompare(b.equipo) || a.promotor.localeCompare(b.promotor));
    const cuenta = g => g.filas.reduce((m, x) => m + diasDe(x.r[4]).size, 0);
    const rutas = lista.reduce((n, g) => n + g.filas.length, 0), visitas = lista.reduce((n, g) => n + cuenta(g), 0);

    const bloque = g => {
      const cuerpo = g.filas.map(({ i, r }) => {
        const d = diasDe(r[4]);
        const celdas = DIAS.map((c, k) => (edit
          ? `<td class="d"><button type="button" class="dia" data-accion="rt-dia" data-i="${i}" data-d="${c}" aria-pressed="${d.has(c)}" aria-label="${DIA_NOMBRE[k]}, ${esc(r[0])}"></button></td>`
          : `<td class="d"><span class="dia ${d.has(c) ? 'on' : ''}"${d.has(c) ? ` title="${DIA_NOMBRE[k]}"` : ''}></span></td>`)).join('');
        return `<tr><td class="rt-tienda">${siglas(r[0])} ${edit
          ? `<input class="rt-nombre" data-i="${i}" value="${esc(r[1])}" aria-label="Nombre de la tienda ${esc(r[0])}" placeholder="Nombre de la tienda">`
          : esc(r[1] || 'Sin nombre')}</td>${celdas}<td class="n rt-n">${d.size || (edit ? '0' : '')}</td>${edit
          ? `<td class="n"><button type="button" class="enlace" data-accion="rt-quitar" data-i="${i}" aria-label="Quitar ${esc(r[0])} de esta ruta">Quitar</button></td>` : ''}</tr>`;
      }).join('');
      const alta = edit ? `<form class="rt-form" data-form="rt-tienda" data-promotor="${esc(g.promotor)}" data-equipo="${esc(g.equipo)}">
          <input name="siglas" maxlength="3" size="4" placeholder="Siglas" list="rt-siglas" aria-label="Siglas de la tienda" autocomplete="off" required>
          <input name="tienda" placeholder="Nombre de la tienda" aria-label="Nombre de la tienda" autocomplete="off">
          <button type="submit" class="boton">Agregar tienda</button><output></output>
        </form>
        <details class="rt-mas"><summary>Cambiar el promotor de esta ruta</summary>
          <form class="rt-form" data-form="rt-renombrar" data-promotor="${esc(g.promotor)}">
            <input name="nombre" value="${esc(g.promotor)}" aria-label="Nombre completo del promotor" autocomplete="off" required>
            <button type="submit" class="boton">Cambiar</button><output></output>
          </form>
          <p class="nota">Úsalo cuando otra persona toma la ruta completa. Las capturas anteriores siguen a nombre de quien las hizo.</p>
        </details>` : '';
      return `<section class="panel rt">
        <header class="rt-cab"><h3>${nombre(g.promotor)}</h3><span>${plural(g.filas.length, 'tienda', 'tiendas')}, ${plural(cuenta(g), 'visita', 'visitas')} por semana</span></header>
        ${g.filas.length ? `<div class="tabla-caja"><table class="t-rutero">
          <thead><tr><th>Tienda</th>${DIA_ROT.map((x, k) => `<th class="d"><abbr title="${DIA_NOMBRE[k]}">${x}</abbr></th>`).join('')}<th class="n">Visitas</th>${edit ? '<th></th>' : ''}</tr></thead>
          <tbody>${cuerpo}</tbody></table></div>` : vacio('Todavía no tiene tiendas. Agrega la primera aquí abajo.')}
        ${alta}
      </section>`;
    };

    const equipos = [...new Set(lista.map(g => g.equipo))];
    const cuerpo = equipos.map(eq => `<h2 class="rt-equipo">Equipo ${nombre(eq) || 'sin asignar'}</h2><div class="rt-grid">${lista.filter(g => g.equipo === eq).map(bloque).join('')}</div>`).join('');

    const conocidas = new Map();
    for (const r of filas) if (!conocidas.has(r[0]) || (!conocidas.get(r[0]) && r[1])) conocidas.set(r[0], r[1] || '');
    const datos = edit ? `<datalist id="rt-siglas">${[...conocidas].sort().map(([s, n]) => `<option value="${esc(s)}">${esc(n)}</option>`).join('')}</datalist>` : '';

    const nuevoPromotor = edit ? `<section class="panel"><h2>Agregar un promotor</h2>
        <form class="rt-form" data-form="rt-promotor">
          <input name="nombre" placeholder="Nombre completo" aria-label="Nombre completo del promotor" autocomplete="off" required>
          <select name="equipo" aria-label="Equipo"><option value="NORTE">Equipo Norte</option><option value="SUR">Equipo Sur</option></select>
          <button type="submit" class="boton">Agregar promotor</button><output></output>
        </form>
        <p class="nota">El nombre debe ser el mismo con que aparece en el grupo de WhatsApp, para que sus capturas se le asignen.</p>
      </section>` : '';

    const filaSin = ({ i, r }) => `<tr><td>${siglas(r[0])}</td><td>${edit
      ? `<input class="rt-nombre" data-i="${i}" value="${esc(r[1])}" aria-label="Nombre de la tienda ${esc(r[0])}" placeholder="Nombre de la tienda">` : esc(r[1] || 'Sin nombre')}</td><td>${edit
      ? `<select class="rt-equipo-sel" data-i="${i}" aria-label="Equipo de ${esc(r[0])}">${['', 'NORTE', 'SUR'].map(e => `<option value="${e}" ${r[2] === e ? 'selected' : ''}>${e ? nombre(e) : 'Sin equipo'}</option>`).join('')}</select>` : nombre(r[2])}</td></tr>`;
    const sin = `<details class="panel rt-sin" ${edit ? 'open' : ''}><summary><h2>Tiendas sin ruta</h2><span>${sinRuta.length}</span></summary>
        <p class="nota">Tiendas que nadie visita por rutero. Están aquí para que sus siglas tengan nombre si alguien las reporta.</p>
        <div class="tabla-caja alta"><table><thead><tr><th>Siglas</th><th>Tienda</th><th>Equipo</th></tr></thead><tbody>${sinRuta.map(filaSin).join('')}</tbody></table></div>
        ${edit ? `<form class="rt-form" data-form="rt-nueva">
          <input name="siglas" maxlength="3" size="4" placeholder="Siglas" aria-label="Siglas de la tienda nueva" autocomplete="off" required>
          <input name="tienda" placeholder="Nombre de la tienda" aria-label="Nombre de la tienda nueva" autocomplete="off" required>
          <select name="equipo" aria-label="Equipo"><option value="NORTE">Equipo Norte</option><option value="SUR">Equipo Sur</option></select>
          <button type="submit" class="boton">Agregar tienda nueva</button><output></output>
        </form>` : ''}
      </details>`;

    const V = estado.B.versiones;
    const historial = V.length ? `<section class="panel"><h2>Ruteros anteriores</h2>
        <p class="nota">Cada cambio de ruta guarda el rutero de antes. El cumplimiento de cada semana se calcula con el que estaba vigente.</p>
        <ul class="rt-hist">${V.map(v => `<li>Vigente hasta el ${fechaLarga(v.hasta)}: ${plural(v.rutas.length, 'ruta', 'rutas')}, ${v.rutas.reduce((n, r) => n + r.dias.length, 0)} visitas por semana.</li>`).join('')}</ul>
      </section>` : '';

    const gh = GH.leer();
    let barra;
    if (!edit) {
      barra = `<div class="rt-barra"><button type="button" class="boton grande" data-accion="rt-editar">Editar rutero</button>
        <span class="nota">${gh ? `Esta página puede guardar en GitHub (${esc(gh.repo)}). <button type="button" class="enlace" data-accion="gh-quitar">Quitar la llave de este dispositivo</button>`
          : 'Para guardar desde aquí, conecta una vez la página con GitHub. <button type="button" class="enlace" data-accion="gh-conectar">Conectar con GitHub</button>'}</span></div>`;
    } else if (R.descartar) {
      barra = `<div class="rt-barra fija" role="alert"><b>¿Descartar los cambios del rutero?</b><span class="rt-esp"></span>
        <button type="button" class="b-claro" data-accion="rt-seguir">Seguir editando</button><button type="button" class="boton" data-accion="rt-descartar">Sí, descartar</button></div>`;
    } else {
      barra = `<div class="rt-barra fija"><b>${hayCambios() ? 'Hay cambios sin guardar.' : 'Editando el rutero. Aún no hay cambios.'}</b><span class="rt-esp"></span>
        <button type="button" class="b-claro" data-accion="rt-cancelar">Cancelar</button><button type="button" class="boton" data-accion="rt-guardar" ${hayCambios() ? '' : 'disabled'}>Guardar rutero</button></div>`;
    }
    const aviso = estado.aviso ? `<p class="rt-aviso" role="status">${esc(estado.aviso)}</p>` : '';
    estado.aviso = '';

    const titulo = `El rutero tiene ${plural(rutas, 'ruta', 'rutas')}: ${plural(lista.length, 'promotor', 'promotores')}, ${plural(conRuta.size, 'tienda', 'tiendas')} y ${plural(visitas, 'visita', 'visitas')} por semana.`;
    const sub = edit ? 'Marca los días de visita de cada tienda, agrega o quita tiendas y promotores. Nada cambia hasta que guardes.'
      : 'Es la base del cumplimiento: cada visita marcada aquí se espera en WhatsApp ese día, con sus seis pasos.';
    // Al editar, la barra de guardar va al final para quedar fija abajo mientras se recorre el rutero.
    return lema(titulo, sub) + avisoLlaves() + aviso + (edit ? '' : barra) + datos + cuerpo + nuevoPromotor + sin + historial + (edit ? barra : '');
  }

  // -------- guardar: directo en GitHub (con una llave que solo vive en este navegador) o como archivo
  const GH = {
    leer() { try { const v = JSON.parse(localStorage.getItem('chequeo.github') || 'null'); return v && v.repo && v.token ? v : null; } catch (e) { return null; } },
    guardar(v) { localStorage.setItem('chequeo.github', JSON.stringify(v)); },
    quitar() { try { localStorage.removeItem('chequeo.github'); } catch (e) { /* sin almacenamiento */ } },
    repoDeLaPagina() {
      const h = location.hostname, r = location.pathname.split('/').filter(Boolean)[0];
      return h.endsWith('.github.io') && r ? `${h.split('.')[0]}/${r}` : '';
    },
    cab(token) { return { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }; },
    async probar(repo, token) {
      let r;
      try { r = await fetch(Entorno.API + '/repos/' + repo, { headers: this.cab(token), cache: 'no-store' }); } catch (e) { throw new Error('RED'); }
      if (r.status === 401) throw new Error('LLAVE');
      if (r.status === 403 || r.status === 404) throw new Error('REPO');
      if (!r.ok) throw new Error('RED');
    },
    // Toma la base publicada más reciente, le aplica el cambio y la sube. Así no pisa una carga de chats
    // que se haya publicado mientras se editaba.
    async publicar(aplicar, mensaje) {
      const { repo, token } = this.leer();
      const url = `${Entorno.API}/repos/${repo}/contents/datos/base.js`;
      for (let intento = 0; intento < 2; intento++) {
        let r;
        try { r = await fetch(url, { headers: this.cab(token), cache: 'no-store' }); } catch (e) { throw new Error('RED'); }
        if (r.status === 401) throw new Error('LLAVE');
        if (!r.ok) throw new Error(r.status === 403 || r.status === 404 ? 'REPO' : 'RED');
        const meta = await r.json();
        let texto = meta.content ? atob(meta.content.replace(/\s/g, '')) : '';
        if (!texto) {
          const crudo = await fetch(url, { headers: { ...this.cab(token), Accept: 'application/vnd.github.raw+json' }, cache: 'no-store' });
          if (!crudo.ok) throw new Error('RED');
          texto = await crudo.text();
        }
        const db = await Cifrado.abrir(Cifrado.sobreDe(texto), estado.llaves);
        aplicar(db);
        const nuevo = await Cifrado.cerrar(db, Cifrado.sobreDe(texto), estado.llaves);
        let p;
        try { p = await fetch(url, { method: 'PUT', headers: this.cab(token), body: JSON.stringify({ message: mensaje, content: btoa(nuevo.texto), sha: meta.sha }) }); } catch (e) { throw new Error('RED'); }
        if (p.ok) return { db, sobre: nuevo.sobre };
        if (p.status === 401) throw new Error('LLAVE');
        if (p.status === 403 || p.status === 404) throw new Error('PERMISO');
        if (p.status !== 409 && p.status !== 422) throw new Error('RED');
      }
      throw new Error('CHOQUE');
    },
    // Crea un archivo nuevo en el repositorio (una foto ya cifrada). No pisa nada: cada foto tiene nombre propio.
    async subirArchivo(ruta, bytes, mensaje) {
      const { repo, token } = this.leer();
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      let p;
      try { p = await fetch(`${Entorno.API}/repos/${repo}/contents/${ruta}`, { method: 'PUT', headers: this.cab(token), body: JSON.stringify({ message: mensaje, content: btoa(s) }) }); } catch (e) { throw new Error('RED'); }
      if (p.ok) return;
      if (p.status === 401) throw new Error('LLAVE');
      if (p.status === 403 || p.status === 404) throw new Error('PERMISO');
      throw new Error('RED');
    },
  };
  const ERRORES = {
    LLAVE: 'GitHub no aceptó la llave. Puede haber vencido: conecta la página otra vez con una llave nueva.',
    REPO: 'La llave no alcanza ese repositorio. Revisa el nombre y que la llave lo incluya.',
    PERMISO: 'La llave de este dispositivo no puede escribir en la página. En GitHub esa llave debe incluir este repositorio («Only select repositories») y tener «Contents» en «Read and write».',
    CLAVE: 'La base publicada usa otra clave de acceso. Sal, vuelve a entrar con la clave nueva e intenta de nuevo.',
    CHOQUE: 'La base cambió mientras se guardaba. Intenta de nuevo.',
    RED: 'No se pudo conectar con GitHub. Revisa la conexión e intenta de nuevo.',
    FORMATO: 'La base publicada no se pudo leer.',
  };

  const dlg = () => $('#dlg');
  function abrirDialogo(html) { const d = dlg(); d.innerHTML = html; if (!d.open) d.showModal(); }

  function abrirGuardar() {
    const gh = GH.leer(), lunes = Calculo.lunesDe(Calculo.hoy());
    abrirDialogo(`<form data-form="rt-guardar" class="dlg-form">
      <h2>Guardar el rutero</h2>
      <label class="opcion"><input type="radio" name="modo" value="cambio" checked>
        <span><b>Es un cambio de ruta</b>Aplica desde <input type="date" name="desde" value="${lunes}" aria-label="Fecha desde la que aplica"> en adelante. Las semanas anteriores conservan el rutero de antes.</span></label>
      <label class="opcion"><input type="radio" name="modo" value="correccion">
        <span><b>Es una corrección</b>El rutero estaba mal capturado. También cambia el cumplimiento de las semanas que ya pasaron.</span></label>
      <p class="dlg-estado" role="status"></p>
      <div class="dlg-botones">
        <button type="button" class="b-claro" data-accion="dlg-cerrar">Cancelar</button>
        <button type="submit" name="via" value="archivo" class="b-claro">Descargar la base</button>
        ${gh ? '<button type="submit" name="via" value="github" class="boton">Guardar y publicar</button>'
          : '<button type="button" class="boton" data-accion="gh-conectar">Conectar con GitHub para guardar</button>'}
      </div>
      <p class="nota">${gh ? 'Guardar y publicar actualiza la página para todos en uno o dos minutos.' : 'Sin conectar, puedes descargar la base ya actualizada y entregarla para que se publique.'}</p>
    </form>`);
  }

  function abrirConectar() {
    const gh = GH.leer(), repo = (gh || {}).repo || GH.repoDeLaPagina() || (Entorno.PRUEBA ? 'prueba/pagina' : '');
    const anotada = gh && gh.id ? Llaves.registro(estado.db).find(l => l.id === gh.id) : Llaves.suelta(estado.db), hoy = Calculo.hoy();
    abrirDialogo(`<form data-form="gh-guardar" class="dlg-form">
      <h2>${gh ? 'Renovar la llave de este dispositivo' : 'Conectar la página con GitHub'}</h2>
      <p>${gh ? 'Para cuando la llave está por vencer o venció. En GitHub abre la llave, pulsa «Regenerate token» y pega aquí la nueva; también sirve crear una desde cero con estos pasos.'
        : 'Se hace una vez en este dispositivo. Con una llave, esta página puede guardar el rutero, el mapa y las comparativas sin pasar por nadie. Quien no tenga la llave solo puede ver.'}</p>
      <ol class="pasos">
        <li><b>Crea la llave</b>Abre <a href="https://github.com/settings/personal-access-tokens/new?name=Chequeo+de+precios&amp;description=Guardar+desde+la+pagina+del+chequeo+de+precios&amp;expires_in=365&amp;contents=write" target="_blank" rel="noopener">este enlace de GitHub</a>: ya trae el nombre, un año de vigencia y el permiso de escritura.</li>
        <li><b>Limítala a este repositorio</b>Es el paso que más se olvida y sin él la llave no puede guardar: en «Repository access» elige «Only select repositories» y marca el repositorio de esta página.</li>
        <li><b>Revisa el permiso</b>En «Permissions» debe decir «Contents: Read and write».</li>
        <li><b>Pégala aquí</b>Pulsa «Generate token», copia la llave y pégala abajo, con la fecha de «Expiration» que te muestra GitHub.</li>
      </ol>
      <label class="campo">Repositorio<input name="repo" value="${esc(repo)}" placeholder="usuario/repositorio" pattern="[^\\s\\/]+\\/[^\\s\\/]+" autocomplete="off" required></label>
      <label class="campo">Llave de GitHub<input name="token" type="password" autocomplete="off" spellcheck="false" required></label>
      <label class="campo">Nombre de este dispositivo<input name="nombre" value="${esc(anotada ? anotada.nombre : '')}" maxlength="50" placeholder="Por ejemplo: Laptop de la oficina" autocomplete="off" required></label>
      <div class="ll-vence">
        <label class="campo">La llave vence el<input type="date" name="vence" min="${hoy}"></label>
        <label class="campo-linea"><input type="checkbox" name="novence"> No vence</label>
      </div>
      <p class="nota">La llave se guarda solo en este navegador; en el registro de la sección Llaves quedan su nombre y su fecha, para avisar antes de que venza. Quien la tenga puede cambiar los archivos de ese repositorio: no la compartas.</p>
      <p class="dlg-estado" role="status"></p>
      <div class="dlg-botones">
        <button type="button" class="b-claro" data-accion="${estado.rut ? 'rt-guardar' : 'dlg-cerrar'}">Volver</button>
        <button type="submit" class="boton">Probar y guardar la llave</button>
      </div>
    </form>`);
  }

  // Aplica un cambio a la base y lo guarda: 'github' lo publica con la llave; cualquier otra vía descarga
  // el base.js ya cifrado. Deja la página trabajando con la base nueva. Lanza Error con una clave de ERRORES.
  function descargar(nombre, contenido, tipo) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([contenido], { type: tipo }));
    a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function aplicarEnBase(aplicar, via, commit) {
    let res;
    if (via === 'github') res = await GH.publicar(aplicar, commit);
    else {
      const db = JSON.parse(JSON.stringify(estado.db));
      aplicar(db);
      const nuevo = await Cifrado.cerrar(db, estado.sobre, estado.llaves);
      descargar('base.js', nuevo.texto, 'text/javascript');
      res = { db, sobre: nuevo.sobre };
    }
    Calidad.reponer(res.db);   // las comparativas que siguen sin publicar no se van de la pantalla
    ponerBase(res.db, res.sobre);
  }
  function ponerBase(db, sobre) {
    estado.db = db; estado.sobre = sobre; window.BASE_CIFRADA = sobre;
    estado.B = Calculo.preparar(db);
    estado.S = Calculo.semana(estado.B, estado.lunes);
  }
  // Cambia la base solo en esta pantalla (sin publicar ni descargar): para quitar algo que nunca llegó a la página.
  function cambiarSoloAqui(aplicar) {
    const db = JSON.parse(JSON.stringify(estado.db));
    aplicar(db);
    ponerBase(db, estado.sobre);
  }

  // Una foto ya cifrada: con llave va directo a GitHub; sin llave se descarga para entregarla junto con la base.
  async function subirFoto(id, bytes, via) {
    if (via === 'github') { await GH.subirArchivo(`datos/fotos/${id}.bin`, bytes, 'Agrega una foto de calidad-precio desde la pagina'); return; }
    descargar(`${id}.bin`, bytes, 'application/octet-stream');
  }

  const idLlaveLocal = () => (GH.leer() || {}).id || '';
  // Quita la llave de este dispositivo y, si se puede, lo anota en el registro.
  async function quitarLlave() {
    const id = idLlaveLocal();
    if (id) { try { await aplicarEnBase(db => Llaves.retirar(db, id, Calculo.hoy()), 'github', 'Retira una llave del registro desde la pagina'); } catch (e) { /* la llave ya no sirve: se quita igual */ } }
    GH.quitar();
  }

  async function guardarRutero(form, via) {
    const d = new FormData(form), modo = d.get('modo'), desde = d.get('desde');
    const est = $('.dlg-estado', form), botones = form.querySelectorAll('button');
    if (modo === 'cambio' && !/^\d{4}-\d{2}-\d{2}$/.test(desde || '')) { est.textContent = 'Elige la fecha desde la que aplica el cambio.'; return; }
    const filas = estado.rut.filas.map(r => r.slice());
    const aplicar = db => {
      if (modo === 'cambio') {
        const hasta = Calculo.sumar(desde, -1);
        const hist = Array.isArray(db.ruteroHistorial) ? db.ruteroHistorial : (db.ruteroHistorial = []);
        const ultimo = hist.reduce((m, h) => (h.hasta > m ? h.hasta : m), '');
        // Si el rutero vigente empezó después de esa fecha, no hay tramo que archivar: se reemplaza.
        if (!ultimo || ultimo < hasta) hist.push({ hasta, filas: db.rutero });
      }
      db.rutero = filas;
    };
    botones.forEach(b => { b.disabled = true; });
    est.textContent = via === 'github' ? 'Guardando en GitHub…' : 'Preparando el archivo…';
    try {
      await aplicarEnBase(aplicar, via, 'Actualiza el rutero desde la pagina');
      estado.rut = null;
      estado.aviso = via === 'github' ? 'Rutero guardado y publicado. Los demás lo verán en uno o dos minutos; si recargas antes, todavía sale el anterior.'
        : 'Se descargó base.js con el rutero nuevo. Mientras ese archivo no se publique en la carpeta datos, al recargar la página verás el rutero anterior.';
      dlg().close();
      pintar(true);
    } catch (e) {
      est.textContent = ERRORES[e.message] || 'No se pudo guardar. Intenta de nuevo.';
      botones.forEach(b => { b.disabled = false; });
    }
  }

  async function guardarLlave(form) {
    const d = new FormData(form), repo = String(d.get('repo')).trim(), token = String(d.get('token')).trim();
    const est = $('.dlg-estado', form), botones = form.querySelectorAll('button');
    const nombreLlave = String(d.get('nombre') || '').replace(/\s+/g, ' ').trim().slice(0, 50), vence = d.get('novence') ? '' : String(d.get('vence') || '');
    if (!nombreLlave) { est.textContent = 'Escribe un nombre para reconocer este dispositivo.'; return; }
    if (!d.get('novence') && !/^\d{4}-\d{2}-\d{2}$/.test(vence)) { est.textContent = 'Escribe la fecha en que vence la llave, o marca «No vence».'; return; }
    botones.forEach(b => { b.disabled = true; });
    est.textContent = 'Probando la llave…';
    const anterior = GH.leer();
    try {
      await GH.probar(repo, token);
      // Anotar la llave en el registro es también la prueba de que puede escribir.
      // Si el registro ya trae una llave anotada a mano y sin dispositivo, es esta: se toma en vez de crear otra fila.
      const suelta = anterior && anterior.id ? null : Llaves.suelta(estado.db);
      const id = (anterior && anterior.id) || (suelta && suelta.id) || Entorno.idAzar('d').slice(0, 9);
      GH.guardar({ repo, token, id });
      est.textContent = 'Anotando la llave en el registro…';
      try { await aplicarEnBase(db => { const e = Llaves.anotar(db, { id, tipo: 'github-pagina', nombre: nombreLlave, vence }, Calculo.hoy(), !!(anterior && anterior.id)); delete e.suelta; }, 'github', 'Registra una llave desde la pagina'); }
      catch (e) { if (anterior) GH.guardar(anterior); else GH.quitar(); throw e; }
      if (estado.rut) abrirGuardar();
      else { estado.aviso = 'Llave guardada en este dispositivo y anotada en el registro. Ya puedes guardar desde aquí.'; dlg().close(); pintar(false); }
    } catch (e) {
      est.textContent = ERRORES[e.message] || 'No se pudo probar la llave.';
      botones.forEach(b => { b.disabled = false; });
    }
  }

  // Formularios del rutero. Devuelve el texto del error, o '' si se aplicó.
  function altaRutero(tipo, f) {
    const d = new FormData(f), F = estado.rut.filas, R = estado.rut;
    const sig = mayus(d.get('siglas')).replace(/[^A-Z0-9]/g, '');
    if (tipo === 'rt-tienda' || tipo === 'rt-nueva') {
      if (!/^[A-Z0-9]{3}$/.test(sig)) return 'Las siglas son tres letras o números.';
      const conocida = F.find(r => r[0] === sig);
      const tienda = String(d.get('tienda') || '').trim() || (conocida ? conocida[1] : '');
      if (!tienda) return 'Escribe el nombre de la tienda.';
      if (tipo === 'rt-nueva') {
        if (conocida) return `Las siglas ${sig} ya existen: ${conocida[1] || 'sin nombre'}.`;
        F.push([sig, tienda, d.get('equipo'), '', '']);
        return '';
      }
      const prom = f.dataset.promotor, eq = f.dataset.equipo;
      if (F.some(r => r[0] === sig && r[3] === prom)) return 'Esa tienda ya está en esta ruta.';
      const libre = F.find(r => r[0] === sig && !r[3]);
      if (libre) { libre[1] = tienda; libre[2] = libre[2] || eq; libre[3] = prom; libre[4] = ''; }
      else F.push([sig, tienda, (conocida && conocida[2]) || eq, prom, '']);
      for (const r of F) if (r[0] === sig) r[1] = tienda;
      R.vacios = R.vacios.filter(v => v.promotor !== prom);
      return '';
    }
    const nom = mayus(d.get('nombre'));
    if (nom.length < 5) return 'Escribe el nombre completo.';
    if (tipo === 'rt-promotor') {
      if (F.some(r => r[3] === nom) || R.vacios.some(v => v.promotor === nom)) return 'Ese promotor ya está en el rutero.';
      R.vacios.push({ promotor: nom, equipo: d.get('equipo') });
      return '';
    }
    if (tipo === 'rt-renombrar') {
      const antes = f.dataset.promotor;
      if (nom === antes) return 'Es el mismo nombre.';
      for (const r of F) if (r[3] === antes) r[3] = nom;
      for (const v of R.vacios) if (v.promotor === antes) v.promotor = nom;
      return '';
    }
    return '';
  }

  // ------------------------------------------------------------ pintar y eventos
  const PINTAR = { precios: vPrecios, productos: vProductos, competencia: vCompetencia, cumplimiento: vCumplimiento, faltantes: vFaltantes, rutero: vRutero, presentacion: () => Presentacion.html({ db: estado.db, B: estado.B }),
    mapa: () => Mapa.html({ db: () => estado.db, B: () => estado.B, ordenRazon: ORDEN_RAZON, razonSocial, guardar: (aplicar, via) => aplicarEnBase(aplicar, via, 'Actualiza ubicaciones de tiendas desde la pagina'), conectado: () => !!GH.leer(), conectar: abrirConectar, dialogo: abrirDialogo, cerrarDialogo: () => dlg().close(), errores: ERRORES }),
    calidad: () => Calidad.html({ db: () => estado.db, B: () => estado.B, guardar: (aplicar, via) => aplicarEnBase(aplicar, via, 'Actualiza comparativas de calidad-precio desde la pagina'), subirFoto,
      conectado: () => !!GH.leer(), dialogo: abrirDialogo, cerrarDialogo: () => dlg().close(), errores: ERRORES, aviso: avisoLlaves, quitarLocal: cambiarSoloAqui }),
    llaves: () => Llaves.html({ db: () => estado.db, hoy: Calculo.hoy, guardar: (aplicar, via) => aplicarEnBase(aplicar, via, 'Actualiza el registro de llaves desde la pagina'),
      conectado: () => !!GH.leer(), gh: () => GH.leer(), fijarId: id => { const g = GH.leer(); if (g) GH.guardar({ ...g, id }); },
      conectar: abrirConectar, quitarLlave, dialogo: abrirDialogo, cerrarDialogo: () => dlg().close(), errores: ERRORES,
      avisoApp: () => { const a = estado.aviso; estado.aviso = ''; return a; } }),
    base: vBase };
  // Aviso de llave por vencer para las secciones que guardan: la llave de GitHub de este dispositivo.
  function avisoLlaves() { const id = idLlaveLocal(); return id ? Llaves.aviso(estado.db, Calculo.hoy(), l => l.id === id) : ''; }

  function pintar(arriba) {
    const B = estado.B;
    $('#nav').innerHTML = VISTAS.map(([id, t]) => `<a href="#${id}/${estado.lunes}" ${estado.vista === id ? 'aria-current="page"' : ''}>${t}</a>`).join('');
    const i = B.semanas.indexOf(estado.lunes);
    $('#semana').innerHTML = `<button type="button" data-accion="semana" data-paso="1" ${i >= B.semanas.length - 1 ? 'disabled' : ''} aria-label="Semana anterior">‹</button>
      <select id="sel-semana" aria-label="Semana que se muestra">${B.semanas.map(l => `<option value="${l}" ${l === estado.lunes ? 'selected' : ''}>Semana ${numSemana(l)} · ${rangoSemana(l)}</option>`).join('')}</select>
      <button type="button" data-accion="semana" data-paso="-1" ${i <= 0 ? 'disabled' : ''} aria-label="Semana siguiente">›</button>`;
    $('#semana').hidden = ['base', 'rutero', 'presentacion', 'mapa', 'calidad', 'llaves'].includes(estado.vista);
    $('#vista').innerHTML = PINTAR[estado.vista]();
    if (estado.vista === 'presentacion') Presentacion.montar();
    if (estado.vista === 'mapa') Mapa.montar();
    if (estado.vista === 'calidad') Calidad.montar();
    if (estado.vista === 'llaves') Llaves.montar();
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
      case 'imprimir': window.print(); break;
      case 'salir': Cifrado.olvidar(); estado.rut = null; location.hash = ''; location.reload(); break;

      case 'rt-editar': estado.rut = { filas: estado.db.rutero.map(r => r.slice()), vacios: [], descartar: false }; pintar(false); break;
      case 'rt-cancelar': if (hayCambios()) { estado.rut.descartar = true; pintar(false); } else { estado.rut = null; pintar(false); } break;
      case 'rt-seguir': estado.rut.descartar = false; pintar(false); break;
      case 'rt-descartar': estado.rut = null; pintar(false); break;
      case 'rt-dia': {
        const r = estado.rut.filas[Number(el.dataset.i)], d = diasDe(r[4]), x = el.dataset.d;
        if (d.has(x)) d.delete(x); else d.add(x);
        r[4] = diasTexto(d);
        pintar(false);
        const b = $(`[data-accion="rt-dia"][data-i="${el.dataset.i}"][data-d="${x}"]`);
        if (b) b.focus({ preventScroll: true });
        break;
      }
      case 'rt-quitar': {
        const R = estado.rut, F = R.filas, i = Number(el.dataset.i), r = F[i], prom = r[3], eq = r[2];
        // La última fila de una tienda se queda sin ruta, para no perder su nombre.
        if (F.some((x, k) => k !== i && x[0] === r[0])) F.splice(i, 1); else { r[3] = ''; r[4] = ''; }
        if (!F.some(x => x[3] === prom) && !R.vacios.some(v => v.promotor === prom)) R.vacios.push({ promotor: prom, equipo: eq });
        pintar(false);
        break;
      }
      case 'rt-guardar': abrirGuardar(); break;
      case 'gh-conectar': abrirConectar(); break;
      case 'gh-quitar': quitarLlave().then(() => pintar(false)); break;
      case 'dlg-cerrar': dlg().close(); break;
    }
  });
  document.addEventListener('submit', ev => {
    const f = ev.target, tipo = f.dataset && f.dataset.form;
    if (!tipo || !/^(rt|gh)-/.test(tipo)) return;   // los demás formularios los atiende su propio módulo
    ev.preventDefault();
    if (tipo === 'rt-guardar') { guardarRutero(f, ev.submitter && ev.submitter.value === 'github' ? 'github' : 'archivo'); return; }
    if (tipo === 'gh-guardar') { guardarLlave(f); return; }
    const error = altaRutero(tipo, f);
    if (error) { const o = $('output', f); if (o) o.textContent = error; return; }
    pintar(false);
  });
  document.addEventListener('change', ev => {
    const t = ev.target;
    if (t.id === 'sel-semana') ir(estado.vista, t.value);
    if (estado.rut && t.classList.contains('rt-nombre')) {
      const F = estado.rut.filas, sig = F[Number(t.dataset.i)][0];
      for (const r of F) if (r[0] === sig) r[1] = t.value.trim();
      pintar(false);
    }
    if (estado.rut && t.classList.contains('rt-equipo-sel')) { estado.rut.filas[Number(t.dataset.i)][2] = t.value; pintar(false); }
  });
  // Al escribir siglas que ya existen, se propone el nombre de la tienda.
  document.addEventListener('input', ev => {
    const t = ev.target;
    if (!estado.rut || t.name !== 'siglas' || !t.form || t.form.dataset.form !== 'rt-tienda') return;
    const sig = mayus(t.value), campo = t.form.elements.tienda, r = estado.rut.filas.find(x => x[0] === sig);
    if (r && r[1] && (!campo.value || campo.dataset.auto)) { campo.value = r[1]; campo.dataset.auto = '1'; }
    else if (!r && campo.dataset.auto) { campo.value = ''; delete campo.dataset.auto; }
  });
  window.addEventListener('beforeunload', ev => { if (hayCambios()) { ev.preventDefault(); ev.returnValue = ''; } });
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
      s.src = (prueba ? 'privado/prueba.js' : Entorno.RUTAS.base) + '?v=' + Date.now();
      s.onload = () => (window.BASE_CIFRADA ? ok(window.BASE_CIFRADA) : no(new Error('SIN BASE')));
      s.onerror = () => no(new Error('SIN BASE'));
      document.head.appendChild(s);
    });
  }

  function entrar(db, sobre, llaves) {
    estado.db = db;
    estado.sobre = sobre;
    estado.llaves = llaves;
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
      try { entrar(await Cifrado.abrir(sobre, guardadas), sobre, guardadas); return; } catch (e) { Cifrado.olvidar(); }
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
        entrar(db, sobre, llaves);
      } catch (e) {
        msg.textContent = e.message === 'CLAVE' ? 'La clave no coincide. Revisa mayúsculas, guiones y números.' : 'No se pudo abrir la base. Vuelve a cargar la página e intenta de nuevo.';
        campo.select();
      }
      boton.disabled = false; boton.textContent = 'Entrar';
    });
  }

  iniciar();
})();
