'use strict';
// Llaves: el registro de cada llave o clave que hace funcionar la página (para qué sirve, cuándo vence,
// cómo se repone). El registro vive en db.config.llaves y guarda SOLO nombres y fechas, nunca una llave:
// la llave de GitHub de cada dispositivo vive en ese navegador y la clave de acceso, en la computadora
// donde se cargan los chats.
const Llaves = (() => {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const F = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
  const fecha = s => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? F.format(Calculo.aFecha(s)) : '');
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const PRONTO = 30, URGENTE = 7;
  const GITHUB_LLAVES = 'https://github.com/settings/personal-access-tokens';

  let ctx = null, mensaje = '';

  const registro = db => (db && db.config && Array.isArray(db.config.llaves) ? db.config.llaves : []);
  const diasPara = (vence, hoy) => Math.round((Calculo.aFecha(vence) - Calculo.aFecha(hoy)) / 86400000);

  // vence = '?' es una llave que existe pero de la que todavía no se anotó la fecha (no es lo mismo que «no vence»).
  const SIN_FECHA = '?';
  // Una entrada «suelta» se anotó a mano y todavía no está ligada a ningún dispositivo. Si hay exactamente una,
  // el dispositivo que se conecte (o que ya tenía una llave sin registrar) la toma en vez de crear otra fila.
  const suelta = db => { const l = registro(db).filter(x => !x.retirada && x.suelta && x.tipo === 'github-pagina'); return l.length === 1 ? l[0] : null; };

  // Estado de una entrada del registro: clase del chip, texto corto y días que faltan (null si no vence).
  function estadoDe(l, hoy) {
    if (l.retirada) return { clase: 'nada', texto: 'Retirada', dias: null };
    if (l.vence === SIN_FECHA) return { clase: 'parcial', texto: 'Fecha sin anotar', dias: null, sinFecha: true };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.vence || '')) return { clase: 'nada', texto: 'No vence', dias: null };
    const dias = diasPara(l.vence, hoy);
    if (dias < 0) return { clase: 'falta', texto: 'Vencida', dias };
    if (dias <= PRONTO) return { clase: 'parcial', texto: dias === 0 ? 'Vence hoy' : 'Vence pronto', dias };
    return { clase: 'bien', texto: 'Vigente', dias };
  }

  // Agrega o actualiza una entrada. `renueva` anota la fecha de hoy en su historial de renovaciones.
  function anotar(db, e, hoy, renueva) {
    if (!db.config) db.config = {};
    const lista = Array.isArray(db.config.llaves) ? db.config.llaves : (db.config.llaves = []);
    let l = lista.find(x => x.id === e.id);
    if (!l) { l = { id: e.id, tipo: e.tipo, nombre: e.nombre, creada: hoy, vence: e.vence || '', renovaciones: [], retirada: '' }; lista.push(l); return l; }
    l.tipo = e.tipo;
    if (e.nombre) l.nombre = e.nombre;
    l.vence = e.vence || '';
    l.retirada = '';
    if (!Array.isArray(l.renovaciones)) l.renovaciones = [];
    if (renueva) l.renovaciones.push(hoy);
    return l;
  }
  function retirar(db, id, hoy) { const l = registro(db).find(x => x.id === id); if (l) l.retirada = hoy; }

  // Aviso para arriba de una sección cuando una llave que usa vence en una semana o menos, o ya venció.
  function aviso(db, hoy, filtro) {
    const l = registro(db).filter(x => !x.retirada && filtro(x)).map(x => ({ x, e: estadoDe(x, hoy) })).filter(o => o.e.dias != null && o.e.dias <= URGENTE)
      .sort((a, b) => a.e.dias - b.e.dias)[0];
    if (!l) return '';
    const cuando = l.e.dias < 0 ? `venció el ${fecha(l.x.vence)}` : l.e.dias === 0 ? 'vence hoy' : `vence en ${plural(l.e.dias, 'día', 'días')}`;
    return `<p class="ll-aviso ${l.e.dias < 0 ? '' : 'pronto'}" role="status"><b>${esc(l.x.nombre)}</b> ${cuando}. ${l.e.dias < 0 ? 'Mientras no se renueve, este dispositivo no puede guardar.' : 'Renuévala antes para poder seguir guardando desde aquí.'} <a href="#llaves">Ir a Llaves</a></p>`;
  }

  // ------------------------------------------------------------ pantalla
  const QUE = {
    acceso: 'Abre la página. La tiene quien puede ver los datos.',
    'github-pagina': 'Es la única llave de GitHub que hace falta: con ella un dispositivo guarda el rutero, el mapa y las comparativas de calidad-precio.',
  };
  const boton = (accion, texto, id) => `<button type="button" class="enlace" data-ll="${accion}"${id ? ` data-id="${esc(id)}"` : ''}>${texto}</button>`;

  function fila(l, hoy, acciones, marca) {
    const e = estadoDe(l, hoy);
    const vence = e.sinFecha ? '<b>Sin anotar</b>' : e.dias == null ? '<b>No vence</b>' : `<b>${fecha(l.vence)}</b>`;
    const faltan = e.dias == null ? '' : e.dias < 0 ? `Hace ${plural(-e.dias, 'día', 'días')}` : e.dias === 0 ? 'Hoy' : `Faltan ${plural(e.dias, 'día', 'días')}`;
    const ren = Array.isArray(l.renovaciones) && l.renovaciones.length ? ` · renovada ${plural(l.renovaciones.length, 'vez', 'veces')}, la última el ${fecha(l.renovaciones[l.renovaciones.length - 1])}` : '';
    return `<li class="ll-fila">
      <div><h3>${esc(l.nombre)}${marca ? ` <span class="chip cat">${marca}</span>` : ''}</h3><p>${QUE[l.tipo] || ''}</p>
        ${l.creada || ren ? `<p class="ll-hist">${l.creada ? `En uso desde el ${fecha(l.creada)}` : 'Anotada'}${ren}</p>` : ''}</div>
      <div class="ll-fecha">${vence}<small>${faltan}</small></div>
      <div>${e.dias == null && !l.retirada && !e.sinFecha ? '' : `<span class="chip ${e.clase}">${e.texto}</span>`}</div>
      <div class="ll-acciones">${acciones.join('')}</div>
    </li>`;
  }

  function cuerpo() {
    const db = ctx.db(), hoy = ctx.hoy(), reg = registro(db), gh = ctx.gh(), conectado = !!gh;
    const activas = reg.filter(l => !l.retirada), retiradas = reg.filter(l => l.retirada);
    const filas = [];

    const acceso = activas.find(l => l.id === 'acceso') || { id: 'acceso', tipo: 'acceso', nombre: 'Clave de acceso de la página', creada: '', vence: '' };
    filas.push(fila(acceso, hoy, [boton('acceso', 'Cómo se cambia')]));

    // Este dispositivo tiene una llave guardada que no está en el registro: si hay una entrada suelta, es esa.
    const sinRegistrar = conectado && !activas.some(l => l.id === gh.id), adopta = sinRegistrar ? suelta(db) : null;
    for (const l of activas.filter(x => x.id !== 'acceso')) {
      const esta = (gh && gh.id === l.id) || l === adopta, textoFecha = l.vence === SIN_FECHA ? 'Anotar su fecha' : 'Corregir fecha';
      filas.push(fila(l, hoy, esta ? [boton('conectar', 'Renovar'), boton('fecha', textoFecha, l.id), boton('quitar', 'Quitar de este dispositivo')]
        : [boton('fecha', textoFecha, l.id), boton('baja', 'Dar de baja', l.id)], esta ? 'Este dispositivo' : ''));
    }
    if (sinRegistrar && !adopta) {
      filas.push(fila({ id: 'este', tipo: 'github-pagina', nombre: 'Llave de GitHub de este dispositivo', creada: '', vence: '' }, hoy, [boton('fecha', 'Registrar su fecha', 'este'), boton('quitar', 'Quitar de este dispositivo')], 'Sin registrar'));
    }

    const est = [acceso, ...activas.filter(l => l.id !== 'acceso')].map(l => ({ l, e: estadoDe(l, hoy) }));
    const vencidas = est.filter(o => o.e.clase === 'falta'), pronto = est.filter(o => o.e.clase === 'parcial' && !o.e.sinFecha), sinFecha = est.filter(o => o.e.sinFecha);
    const proxima = est.filter(o => o.e.dias != null && o.e.dias >= 0).sort((x, y) => x.e.dias - y.e.dias)[0];
    const titulo = vencidas.length ? `${plural(vencidas.length, 'llave vencida', 'llaves vencidas')}: lo que depende de ella no funciona hasta renovarla.`
      : pronto.length ? `${plural(pronto.length, 'llave vence', 'llaves vencen')} en los próximos ${PRONTO} días.`
        : sinFecha.length ? `Falta anotar cuándo vence ${sinFecha.length === 1 ? `«${esc(sinFecha[0].l.nombre)}»` : `${sinFecha.length} llaves`}.`
          : proxima ? `Todas las llaves están vigentes. La primera en vencer es el ${fecha(proxima.l.vence)}.`
            : 'Ninguna llave con fecha de vencimiento registrada.';
    const sub = 'Cada llave o clave que hace funcionar la página: para qué sirve, cuándo vence y cómo se repone. Aquí se guardan solo nombres y fechas, nunca la llave.';
    const avisoHtml = mensaje ? `<p class="rt-aviso" role="status">${mensaje}</p>` : '';   // se queda hasta la siguiente acción

    const sinConectar = conectado ? '' : `<p class="nota ll-pie">Este dispositivo solo puede ver: no tiene llave de GitHub. ${boton('conectar', 'Conectar este dispositivo')}</p>`;
    const historial = retiradas.length ? `<details class="ll-retiradas"><summary>Llaves retiradas (${retiradas.length})</summary><ul>${retiradas.map(l => `<li>${esc(l.nombre)}: retirada el ${fecha(l.retirada)}.</li>`).join('')}</ul></details>` : '';

    return `<div id="ll-vista"><header class="lema"><h1>${titulo}</h1><p>${sub}</p></header>${avisoHtml}
      <section class="panel"><h2>Llaves y claves</h2><ul class="ll-lista">${filas.join('')}</ul>${sinConectar}${historial}</section>
      <section class="panel"><h2>Quién repone cada una</h2>
        <ul class="ll-quien">
          <li><b>Llave de GitHub.</b> Con una sola basta para todo lo que la página guarda: el rutero, las ubicaciones del mapa, las comparativas de calidad-precio y este registro. No hace falta una por sección. Solo la puede crear el dueño de la cuenta: GitHub pide su contraseña y muestra la llave una sola vez. «Renovar» da los pasos; la llave nueva se pega aquí y se anota su fecha. Sin llave, el dispositivo puede ver todo y descargar los cambios para que alguien los publique.</li>
          <li><b>Clave de acceso.</b> Se cambia en la computadora donde se cargan los chats, a pedido. No vence sola.</li>
        </ul>
      </section></div>`;
  }

  function refrescar() { const v = $('#vista'); if (v && $('#ll-vista')) v.innerHTML = cuerpo(); }
  function montar() { /* esta sección no carga nada aparte */ }

  // ------------------------------------------------------------ diálogos
  const hoyMasUnAnio = () => { const h = ctx.hoy(); return (Number(h.slice(0, 4)) + 1) + h.slice(4); };
  const botonesGuardar = (texto, textoArchivo) => {
    const c = ctx.conectado();
    return `<p class="dlg-estado" role="status"></p><div class="dlg-botones">
      <button type="button" class="b-claro" data-accion="dlg-cerrar">Cancelar</button>
      <button type="submit" name="via" value="archivo" class="b-claro">${textoArchivo}</button>
      ${c ? `<button type="submit" name="via" value="github" class="boton">${texto}</button>` : '<button type="button" class="boton" data-accion="gh-conectar">Conectar con GitHub para guardar</button>'}
    </div><p class="nota">${c ? 'Guardar y publicar deja el cambio listo para todos en uno o dos minutos.' : 'Sin conectar, se descarga la base ya cifrada para entregarla a quien publica.'}</p>`;
  };

  function dialogoFecha(id) {
    const l = registro(ctx.db()).find(x => x.id === id) || { id, nombre: '', vence: '' }, nueva = id === 'este', falta = l.vence === SIN_FECHA;
    ctx.dialogo(`<form data-form="ll-fecha" data-id="${esc(id)}" class="dlg-form">
      <h2>${nueva ? 'Registrar la llave de este dispositivo' : falta ? 'Anotar cuándo vence la llave' : 'Corregir la fecha'}</h2>
      <p>${nueva ? 'Este dispositivo ya tiene una llave de GitHub, pero no está en el registro. Anota su nombre y cuándo vence para que se avise a tiempo.'
        : falta ? `La fecha está en <a href="${GITHUB_LLAVES}" target="_blank" rel="noopener">tus llaves de GitHub</a>: junto al nombre de la llave dice «Expires on…» y la fecha. No hace falta la llave, solo la fecha.`
          : 'Para cuando la fecha anotada no coincide con la que muestra GitHub. No cambia la llave.'}</p>
      <label class="campo">Nombre<input name="nombre" value="${esc(l.nombre)}" maxlength="50" placeholder="Por ejemplo: Laptop de la oficina" autocomplete="off" required></label>
      <div class="ll-vence">
        <label class="campo">Vence el<input type="date" name="vence" value="${esc(falta ? '' : l.vence || '')}"></label>
        <label class="campo-linea"><input type="checkbox" name="novence" ${!nueva && !l.vence ? 'checked' : ''}> No vence</label>
      </div><p class="nota">Es la fecha que GitHub muestra en «Expiration». Recomendado al crear una llave: un año (${fecha(hoyMasUnAnio())}).</p>
      ${botonesGuardar('Guardar y publicar', 'Descargar la base')}
    </form>`);
  }

  function dialogoBaja(id) {
    const l = registro(ctx.db()).find(x => x.id === id);
    ctx.dialogo(`<form data-form="ll-baja" data-id="${esc(id || '')}" class="dlg-form"><h2>Dar de baja la llave</h2>
      <p>«${esc(l ? l.nombre : '')}» deja de aparecer en el registro y de dar avisos. Esto no la borra de GitHub: si el dispositivo se perdió, bórrala también en <a href="${GITHUB_LLAVES}" target="_blank" rel="noopener">tus llaves de GitHub</a>.</p>
      ${botonesGuardar('Dar de baja y publicar', 'Dar de baja y descargar la base')}</form>`);
  }

  async function guardar(form, via, aplicar, hecho) {
    const estado = $('.dlg-estado', form), botones = form.querySelectorAll('button');
    botones.forEach(x => { x.disabled = true; });
    estado.textContent = via === 'github' ? 'Guardando en GitHub…' : 'Preparando el archivo…';
    try {
      await ctx.guardar(aplicar, via);
      ctx.cerrarDialogo();
      mensaje = hecho(via);
      refrescar();
    } catch (e) {
      estado.textContent = ctx.errores[e.message] || 'No se pudo guardar. Intenta de nuevo.';
      botones.forEach(x => { x.disabled = false; });
    }
  }

  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-ll]');
    if (!el || !ctx) return;
    mensaje = '';
    switch (el.dataset.ll) {
      case 'acceso': ctx.dialogo(`<div class="dlg-form"><h2>Cambiar la clave de acceso</h2>
        <p>La clave de acceso se genera en la computadora donde se cargan los chats. Para cambiarla, pídeselo a Claude en el chat del proyecto: genera una nueva, vuelve a cifrar la base, la publica y deja la clave en el archivo <b>privado/clave.txt</b> de esa computadora.</p>
        <p>Al cambiarla, todos los que usan la página necesitan la nueva. Las versiones de la base que ya se habían publicado se siguen abriendo con la clave anterior.</p>
        <div class="dlg-botones"><button type="button" class="boton" data-accion="dlg-cerrar">Entendido</button></div></div>`); break;
      case 'conectar': ctx.conectar(); break;
      case 'quitar': ctx.quitarLlave().then(() => { mensaje = 'Se quitó la llave de este dispositivo. Para dejarla sin efecto del todo, bórrala también en GitHub.'; refrescar(); }); break;
      case 'fecha': dialogoFecha(el.dataset.id); break;
      case 'baja': dialogoBaja(el.dataset.id); break;
    }
  });

  document.addEventListener('submit', ev => {
    const f = ev.target, tipo = f.dataset && f.dataset.form;
    if (!ctx || !tipo || !/^ll-/.test(tipo)) return;
    ev.preventDefault();
    const via = ev.submitter && ev.submitter.value === 'github' ? 'github' : 'archivo', hoy = ctx.hoy();
    if (tipo === 'll-fecha') {
      const d = new FormData(f), estado = $('.dlg-estado', f), nombre = String(d.get('nombre') || '').replace(/\s+/g, ' ').trim().slice(0, 50);
      const vence = d.get('novence') ? '' : String(d.get('vence') || '');
      if (!d.get('novence') && !/^\d{4}-\d{2}-\d{2}$/.test(vence)) { estado.textContent = 'Escribe la fecha en que vence la llave, o marca «No vence».'; return; }
      if (!nombre) { estado.textContent = 'Escribe un nombre para reconocer la llave.'; return; }
      const nueva = f.dataset.id === 'este', id = nueva ? Entorno.idAzar('d').slice(0, 9) : f.dataset.id;
      const actual = registro(ctx.db()).find(x => x.id === id), tipoLlave = actual ? actual.tipo : 'github-pagina';
      // Una entrada suelta pasa a ser la de este dispositivo si aquí hay una llave guardada sin registrar.
      const gh = ctx.gh(), adopta = !!(actual && actual.suelta && gh && !registro(ctx.db()).some(x => !x.retirada && x.id === gh.id));
      guardar(f, via, db => { const e = anotar(db, { id, tipo: tipoLlave, nombre, vence }, hoy, false); if (adopta) delete e.suelta; }, v => {
        if (nueva || adopta) ctx.fijarId(id);
        return v === 'github' ? 'Fecha guardada y publicada.' : 'Se descargó base.js con la fecha. Mientras no se publique, al recargar verás la anterior.';
      });
      return;
    }
    if (tipo === 'll-baja') guardar(f, via, db => retirar(db, f.dataset.id, hoy), v => (v === 'github' ? 'Llave dada de baja.' : 'Se descargó base.js sin esa llave en el registro.'));
  });

  return {
    // Al entrar no sale un aviso viejo de esta sección; sí el que deja la página al conectar una llave.
    html(c) { ctx = c; mensaje = c.avisoApp ? esc(c.avisoApp()) : ''; return cuerpo(); },
    montar, estadoDe, anotar, retirar, aviso, registro, suelta,
  };
})();
