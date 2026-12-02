'use strict';
// Llaves: el registro de cada llave o clave que hace funcionar la página (para qué sirve, cuándo vence,
// cómo se repone) y el buzón de promotores (activarlo, renovar su llave, cortar el acceso anterior).
// El registro vive en db.config.llaves y guarda SOLO nombres y fechas, nunca una llave.
// La llave del buzón sí va en la base (db.config.buzon.token): la necesita quien abre la página para leer el buzón.
const Llaves = (() => {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const F = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
  const fecha = s => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? F.format(Calculo.aFecha(s)) : '');
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const PRONTO = 30, URGENTE = 7, TOPE_MB = 1000, AVISO_MB = 700;
  const GITHUB_LLAVES = 'https://github.com/settings/personal-access-tokens';

  let ctx = null, mensaje = '', uso = null;   // uso: { repo, bytes, envios, error, cuando }

  const registro = db => (db && db.config && Array.isArray(db.config.llaves) ? db.config.llaves : []);
  const diasPara = (vence, hoy) => Math.round((Calculo.aFecha(vence) - Calculo.aFecha(hoy)) / 86400000);

  // Estado de una entrada del registro: clase del chip, texto corto y días que faltan (null si no vence).
  function estadoDe(l, hoy) {
    if (l.retirada) return { clase: 'nada', texto: 'Retirada', dias: null };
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
    return `<p class="ll-aviso ${l.e.dias < 0 ? '' : 'pronto'}" role="status"><b>${esc(l.x.nombre)}</b> ${cuando}. ${l.e.dias < 0 ? 'Mientras no se renueve, lo que depende de ella no funciona.' : 'Renuévala antes para que nada se detenga.'} <a href="#llaves">Ir a Llaves</a></p>`;
  }

  // ------------------------------------------------------------ pantalla
  const QUE = {
    acceso: 'Abre la página. La tiene quien puede ver los datos.',
    'github-pagina': 'Deja que un dispositivo guarde el rutero, el mapa y las comparativas sin pasar por nadie.',
    'github-buzon': 'Con ella los promotores envían sus comparativas y la página las lee del buzón.',
    'enlace-promotores': 'Lo que se comparte con los promotores para que envíen comparativas desde su teléfono.',
  };
  const buzon = () => { const c = ctx.db().config; return c && c.buzon ? c.buzon : null; };
  const enlace = b => new URL('promotores/', location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '')).href + (Buzon.PRUEBA ? '?prueba=1' : '') + '#k=' + b.clave;
  const boton = (accion, texto, id) => `<button type="button" class="enlace" data-ll="${accion}"${id ? ` data-id="${esc(id)}"` : ''}>${texto}</button>`;

  function fila(l, hoy, acciones, marca) {
    const e = estadoDe(l, hoy);
    const vence = e.dias == null ? '<b>No vence</b>' : `<b>${fecha(l.vence)}</b>`;
    const faltan = e.dias == null ? '' : e.dias < 0 ? `Hace ${plural(-e.dias, 'día', 'días')}` : e.dias === 0 ? 'Hoy' : `Faltan ${plural(e.dias, 'día', 'días')}`;
    const ren = Array.isArray(l.renovaciones) && l.renovaciones.length ? ` · renovada ${plural(l.renovaciones.length, 'vez', 'veces')}, la última el ${fecha(l.renovaciones[l.renovaciones.length - 1])}` : '';
    return `<li class="ll-fila">
      <div><h3>${esc(l.nombre)}${marca ? ` <span class="chip cat">${marca}</span>` : ''}</h3><p>${QUE[l.tipo] || ''}</p>
        <p class="ll-hist">${l.creada ? `En uso desde el ${fecha(l.creada)}` : 'Sin fecha registrada'}${ren}</p></div>
      <div class="ll-fecha">${vence}<small>${faltan}</small></div>
      <div>${e.dias == null && !l.retirada ? '' : `<span class="chip ${e.clase}">${e.texto}</span>`}</div>
      <div class="ll-acciones">${acciones.join('')}</div>
    </li>`;
  }

  function cuerpo() {
    const db = ctx.db(), hoy = ctx.hoy(), reg = registro(db), gh = ctx.gh(), b = buzon(), conectado = !!gh;
    const activas = reg.filter(l => !l.retirada), retiradas = reg.filter(l => l.retirada);
    const filas = [];

    const acceso = activas.find(l => l.id === 'acceso') || { id: 'acceso', tipo: 'acceso', nombre: 'Clave de acceso de la página', creada: '', vence: '' };
    filas.push(fila(acceso, hoy, [boton('acceso', 'Cómo se cambia')]));

    for (const l of activas.filter(x => x.tipo === 'github-pagina')) {
      const esta = gh && gh.id === l.id;
      filas.push(fila(l, hoy, esta ? [boton('conectar', 'Renovar'), boton('fecha', 'Corregir fecha', l.id), boton('quitar', 'Quitar de este dispositivo')]
        : [boton('fecha', 'Corregir fecha', l.id), boton('baja', 'Dar de baja', l.id)], esta ? 'Este dispositivo' : ''));
    }
    if (conectado && !activas.some(l => l.id === gh.id)) {
      filas.push(fila({ id: 'este', tipo: 'github-pagina', nombre: 'Llave de GitHub de este dispositivo', creada: '', vence: '' }, hoy, [boton('fecha', 'Registrar su fecha', 'este'), boton('quitar', 'Quitar de este dispositivo')], 'Sin registrar'));
    }
    const lb = activas.find(l => l.id === 'buzon'), le = activas.find(l => l.id === 'enlace');
    if (b && lb) filas.push(fila(lb, hoy, [boton('buzon-renovar', 'Renovar'), boton('fecha', 'Corregir fecha', 'buzon')]));
    if (b && le) filas.push(fila(le, hoy, [boton('copiar', 'Copiar enlace'), boton('buzon-cortar', 'Cortar el acceso anterior')]));

    // titular
    const est = [acceso, ...activas.filter(l => l.id !== 'acceso' && (b || (l.id !== 'buzon' && l.id !== 'enlace')))].map(l => ({ l, e: estadoDe(l, hoy) }));
    const vencidas = est.filter(o => o.e.clase === 'falta'), pronto = est.filter(o => o.e.clase === 'parcial');
    const proxima = est.filter(o => o.e.dias != null && o.e.dias >= 0).sort((x, y) => x.e.dias - y.e.dias)[0];
    const titulo = vencidas.length ? `${plural(vencidas.length, 'llave vencida', 'llaves vencidas')}: lo que depende de ella no funciona hasta renovarla.`
      : pronto.length ? `${plural(pronto.length, 'llave vence', 'llaves vencen')} en los próximos ${PRONTO} días.`
        : proxima ? `Todas las llaves están vigentes. La primera en vencer es el ${fecha(proxima.l.vence)}.`
          : 'Ninguna llave con fecha de vencimiento registrada.';
    const sub = 'Cada llave o clave que hace funcionar la página: para qué sirve, cuándo vence y cómo se repone. Aquí se guardan solo nombres y fechas, nunca la llave.';
    const avisoHtml = mensaje ? `<p class="rt-aviso" role="status">${mensaje}</p>` : '';   // se queda hasta la siguiente acción

    const sinConectar = conectado ? '' : `<p class="nota ll-pie">Este dispositivo solo puede ver: no tiene llave de GitHub. ${boton('conectar', 'Conectar este dispositivo')}</p>`;
    const historial = retiradas.length ? `<details class="ll-retiradas"><summary>Llaves retiradas (${retiradas.length})</summary><ul>${retiradas.map(l => `<li>${esc(l.nombre)}: retirada el ${fecha(l.retirada)}.</li>`).join('')}</ul></details>` : '';

    let panelBuzon;
    if (!b) {
      panelBuzon = `<section class="panel"><h2>Buzón de promotores</h2>
        <p class="nota">Con el buzón, cada promotor envía comparativas de calidad-precio desde su teléfono con un enlace, y aparecen solas en Calidad-precio. Lo que reciben los promotores solo alcanza el buzón: no pueden ver ni cambiar nada más.</p>
        <button type="button" class="boton grande" data-ll="buzon-activar">Activar el buzón</button></section>`;
    } else {
      const u = uso && uso.repo === b.repo ? uso : null, mb = u && !u.error ? u.bytes / 1048576 : null;
      const ocupa = !u ? 'Revisando el buzón…' : u.error === 'LLAVE' ? 'La llave del buzón venció o se canceló: los promotores no pueden enviar. Usa «Renovar la llave del buzón».'
        : u.error ? esc(ctx.errores[u.error] || 'No se pudo revisar el buzón.')
        : `${plural(u.envios, 'comparativa recibida', 'comparativas recibidas')}. Ocupa ${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB de los ${TOPE_MB.toLocaleString('es-MX')} que conviene no pasar.`;
      panelBuzon = `<section class="panel"><div class="panel-cab"><h2>Buzón de promotores</h2><span class="chip bien">Activo</span></div>
        <p class="nota">Este es el enlace que se comparte con los promotores. Quien lo tenga puede enviar comparativas; no puede ver ni cambiar nada más.</p>
        <div class="ll-enlace"><input id="ll-enlace" value="${esc(enlace(b))}" readonly aria-label="Enlace para promotores"><button type="button" class="boton" data-ll="copiar">Copiar</button>${navigator.share ? '<button type="button" class="b-claro" data-ll="compartir">Compartir</button>' : ''}</div>
        <p class="ll-uso ${mb != null && mb >= AVISO_MB ? 'lleno' : ''}" id="ll-uso" role="status">${ocupa}</p>
        <p class="nota">Repositorio del buzón: <b>${esc(b.repo)}</b>.</p>
        <div class="ll-acciones izq">${boton('buzon-renovar', 'Renovar la llave del buzón')}${boton('buzon-cortar', 'Cortar el acceso anterior')}${boton('buzon-republicar', 'Volver a publicar el archivo de promotores')}${boton('buzon-desactivar', 'Desactivar el buzón')}</div>
      </section>`;
    }

    return `<div id="ll-vista"><header class="lema"><h1>${titulo}</h1><p>${sub}</p></header>${avisoHtml}
      <section class="panel"><h2>Llaves y claves</h2><ul class="ll-lista">${filas.join('')}</ul>${sinConectar}${historial}</section>
      ${panelBuzon}
      <section class="panel"><h2>Quién repone cada una</h2>
        <ul class="ll-quien">
          <li><b>Llaves de GitHub (página y buzón).</b> Solo las puede crear el dueño de la cuenta: GitHub pide su contraseña y muestra la llave una sola vez. «Renovar» da los pasos; se pega la llave nueva aquí y se anota su fecha.</li>
          <li><b>Enlace de promotores.</b> Lo genera esta página. Para dejar fuera a quien ya lo tiene hay que renovar también la llave del buzón: «Cortar el acceso anterior» hace las dos cosas.</li>
          <li><b>Clave de acceso.</b> Se cambia en la computadora donde se cargan los chats, a pedido. No vence sola.</li>
        </ul>
        <p class="nota">Cada lunes una tarea programada revisa este registro y avisa cuando a una llave le faltan ${PRONTO} días o menos.</p>
      </section></div>`;
  }

  function refrescar() { const v = $('#vista'); if (v && $('#ll-vista')) { v.innerHTML = cuerpo(); montar(); } }

  // Cuánto ocupa el buzón: se pregunta al entrar a la sección.
  function montar() {
    const b = ctx && buzon();
    if (!b || (uso && uso.repo === b.repo && Date.now() - uso.cuando < 60000)) return;
    const repo = b.repo;
    Buzon.arbol(b).then(a => { uso = { repo, bytes: a.bytes, envios: a.envios.length, cuando: Date.now() }; }, e => { uso = { repo, error: e.message, cuando: Date.now() }; }).then(refrescar);
  }

  // ------------------------------------------------------------ diálogos
  const hoyMasUnAnio = () => { const h = ctx.hoy(); return (Number(h.slice(0, 4)) + 1) + h.slice(4); };
  const campoVence = (valor, sinFecha) => `<div class="ll-vence">
      <label class="campo">Vence el<input type="date" name="vence" value="${esc(valor || '')}" min="${esc(ctx.hoy())}"></label>
      <label class="campo-linea"><input type="checkbox" name="novence" ${sinFecha ? 'checked' : ''}> No vence</label>
    </div><p class="nota">Es la fecha que GitHub muestra en «Expiration» al crear la llave. Recomendado: un año (${fecha(hoyMasUnAnio())}).</p>`;
  const botonesGuardar = (texto, textoArchivo) => {
    const c = ctx.conectado();
    return `<p class="dlg-estado" role="status"></p><div class="dlg-botones">
      <button type="button" class="b-claro" data-accion="dlg-cerrar">Cancelar</button>
      <button type="submit" name="via" value="archivo" class="b-claro">${textoArchivo}</button>
      ${c ? `<button type="submit" name="via" value="github" class="boton">${texto}</button>` : '<button type="button" class="boton" data-accion="gh-conectar">Conectar con GitHub para guardar</button>'}
    </div><p class="nota">${c ? 'Guardar y publicar deja el cambio listo para todos en uno o dos minutos.' : 'Sin conectar, se descargan los archivos ya cifrados para entregarlos a quien publica.'}</p>`;
  };
  function leerVence(d) {
    if (d.get('novence')) return '';
    const v = String(d.get('vence') || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('Escribe la fecha en que vence la llave, o marca «No vence».');
    return v;
  }

  function dialogoBuzon(modo) {
    const b = buzon(), pagina = ctx.repoPagina(), propuesto = pagina ? pagina.split('/')[0] + '/chequeo-buzon' : '';
    const titulo = { activar: 'Activar el buzón de promotores', renovar: 'Renovar la llave del buzón', cortar: 'Cortar el acceso anterior' }[modo];
    const intro = { activar: 'Se hace una vez. Al terminar tendrás el enlace para compartir con los promotores.',
      renovar: 'Para cuando la llave del buzón está por vencer. El enlace de los promotores no cambia.',
      cortar: 'Deja fuera a quien tenga el enlace actual (por ejemplo, alguien que ya no trabaja aquí). Los promotores necesitarán el enlace nuevo.' }[modo];
    const pasos = modo === 'activar' ? `
        <li><b>El repositorio del buzón</b>Debe existir en GitHub, privado y con al menos un archivo. Es distinto al de la página.</li>
        <li><b>Crea la llave</b>En GitHub abre <a href="${GITHUB_LLAVES}/new" target="_blank" rel="noopener">Fine-grained tokens</a>. En «Repository access» elige «Only select repositories» y marca <b>solo</b> el repositorio del buzón. En «Permissions», «Contents» en «Read and write».</li>
        <li><b>Pégala aquí</b>Con la fecha en que vence. La página comprueba que alcance el buzón y que no pueda tocar la página.</li>`
      : `
        <li><b>Regenera la llave en GitHub</b>Abre <a href="${GITHUB_LLAVES}" target="_blank" rel="noopener">tus llaves</a>, entra a la del buzón y pulsa «Regenerate token». La anterior deja de servir en ese momento.</li>
        <li><b>Pégala aquí</b>Con su nueva fecha de vencimiento.</li>`;
    ctx.dialogo(`<form data-form="ll-buzon" data-modo="${modo}" class="dlg-form">
      <h2>${titulo}</h2><p>${intro}</p>
      <ol class="pasos">${pasos}</ol>
      ${modo === 'activar' ? `<label class="campo">Repositorio del buzón<input name="repo" value="${esc(propuesto)}" placeholder="usuario/chequeo-buzon" pattern="[^/\\s]+/[^/\\s]+" autocomplete="off" required></label>`
        : `<p class="nota">Repositorio del buzón: <b>${esc(b.repo)}</b>.</p>`}
      <label class="campo">Llave del buzón<input name="token" type="password" autocomplete="off" spellcheck="false" required></label>
      ${campoVence('', false)}
      ${botonesGuardar(modo === 'activar' ? 'Probar y activar' : 'Probar y guardar', 'Probar y descargar archivos')}
    </form>`);
  }

  function mostrarEnlace(b, via, cortar) {
    ctx.dialogo(`<div class="dlg-form"><h2>${cortar ? 'Enlace nuevo listo' : 'Buzón listo'}</h2>
      <p>${cortar ? 'El enlace anterior ya no sirve. Comparte este con los promotores:' : 'Comparte este enlace con los promotores. Al abrirlo en su teléfono ya pueden enviar comparativas:'}</p>
      <div class="ll-enlace"><input id="ll-enlace-dlg" value="${esc(enlace(b))}" readonly aria-label="Enlace para promotores"><button type="button" class="boton" data-ll="copiar-dlg">Copiar</button></div>
      <p class="nota">${via === 'github' ? 'Empieza a funcionar en uno o dos minutos, cuando GitHub publique el cambio.' : 'Se descargaron base.js y buzon.js. El enlace funciona cuando esos dos archivos se publiquen en la carpeta datos.'} Lo encuentras otra vez en la sección Llaves.</p>
      <p class="dlg-estado" role="status"></p>
      <div class="dlg-botones"><button type="button" class="boton" data-accion="dlg-cerrar">Listo</button></div></div>`);
  }

  async function guardarBuzon(form, via) {
    const d = new FormData(form), modo = form.dataset.modo, actual = buzon(), estado = $('.dlg-estado', form), botones = form.querySelectorAll('button');
    const decir = t => { estado.textContent = t; };
    let vence;
    try { vence = leerVence(d); } catch (e) { return decir(e.message); }
    const repo = modo === 'activar' ? String(d.get('repo') || '').trim() : actual.repo, token = String(d.get('token') || '').trim();
    if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) return decir('El repositorio se escribe como usuario/nombre.');
    if (!token) return decir('Pega la llave del buzón.');
    if (modo === 'cortar' && token === actual.token) return decir('Esa es la llave anterior. Regenérala en GitHub y pega la nueva.');
    botones.forEach(x => { x.disabled = true; });
    try {
      decir('Probando la llave…');
      const info = await Buzon.probarLlave(repo, token, ctx.repoPagina());
      if (modo === 'cortar') {
        // El corte solo sirve si la llave anterior ya murió: quien tiene el enlace viejo la tiene.
        let viva = true;
        try { await Buzon.pedir(`${Buzon.API}/repos/${actual.repo}`, actual.token); } catch (e) { if (e.message === 'LLAVE') viva = false; else throw e; }
        if (viva) throw new Error('VIVA');
      }
      let nuevo;
      if (modo === 'renovar') nuevo = { ...actual, token, rama: info.rama };
      else {
        decir('Preparando el enlace…');
        const par = modo === 'activar' ? await Cifrado.generarPar() : { pub: actual.pub, priv: actual.priv };
        const clave = Cifrado.claveAlAzar(), sal = Cifrado.nuevaSal(), iter = Cifrado.ITER;
        const llaves = Cifrado.aB64(await Cifrado.derivar(clave, { sal, iter }));
        nuevo = { repo, rama: info.rama, token, clave, sal, iter, llaves, priv: par.priv, pub: par.pub };
      }
      decir(via === 'github' ? 'Guardando en GitHub…' : 'Preparando los archivos…');
      const hoy = ctx.hoy();
      await ctx.guardar(db => {
        if (!db.config) db.config = {};
        db.config.buzon = nuevo;
        anotar(db, { id: 'buzon', tipo: 'github-buzon', nombre: 'Llave del buzón de promotores', vence }, hoy, modo !== 'activar');
        anotar(db, { id: 'enlace', tipo: 'enlace-promotores', nombre: 'Enlace de promotores', vence: '' }, hoy, modo === 'cortar');
      }, via, { buzon: true });
      uso = null;
      if (modo === 'renovar') { ctx.cerrarDialogo(); mensaje = via === 'github' ? 'Llave del buzón renovada y publicada. El enlace de los promotores no cambió.' : 'Se descargaron base.js y buzon.js con la llave nueva. Los promotores no pueden enviar hasta que se publiquen.'; }
      else mostrarEnlace(nuevo, via, modo === 'cortar');
      refrescar();
    } catch (e) {
      decir(e.message === 'BUZON' ? ctx.errores.BUZON : ({
        LLAVE: 'GitHub no aceptó esa llave. Revisa que la copiaste completa y que no haya vencido.',
        REPO: 'La llave no alcanza ese repositorio. Revisa el nombre y que la llave lo incluya.',
        PERMISO: 'La llave no puede escribir en el buzón. Debe tener «Contents» en «Read and write».',
        DEMASIADO: 'Esa llave también puede escribir en el repositorio de la página. Crea una que incluya solo el repositorio del buzón.',
        MISMO: 'El buzón debe ser un repositorio distinto al de la página.',
        VIVA: 'La llave anterior todavía funciona, así que quien tiene el enlace viejo sigue pudiendo enviar. En GitHub usa «Regenerate token» en la llave del buzón (o bórrala) y pega la nueva.',
      }[e.message] || ctx.errores[e.message] || 'No se pudo guardar. Intenta de nuevo.'));
      if (e.message === 'BUZON') refrescar();
      botones.forEach(x => { x.disabled = false; });
    }
  }

  function dialogoFecha(id) {
    const l = registro(ctx.db()).find(x => x.id === id) || { id, nombre: '', vence: '' }, nueva = id === 'este';
    ctx.dialogo(`<form data-form="ll-fecha" data-id="${esc(id)}" class="dlg-form">
      <h2>${nueva ? 'Registrar la llave de este dispositivo' : 'Corregir la fecha'}</h2>
      <p>${nueva ? 'Este dispositivo ya tiene una llave de GitHub, pero no está en el registro. Anota su nombre y cuándo vence para que se avise a tiempo.' : 'Para cuando la fecha anotada no coincide con la que muestra GitHub. No cambia la llave.'}</p>
      <label class="campo">Nombre<input name="nombre" value="${esc(l.nombre)}" maxlength="50" placeholder="Por ejemplo: Laptop de la oficina" autocomplete="off" required></label>
      ${campoVence(l.vence, !nueva && !l.vence)}
      ${botonesGuardar('Guardar y publicar', 'Descargar la base')}
    </form>`);
  }

  function dialogoConfirmar(tipo, id) {
    const l = registro(ctx.db()).find(x => x.id === id), b = buzon();
    const textos = tipo === 'baja' ? ['Dar de baja la llave', `«${esc(l ? l.nombre : '')}» deja de aparecer en el registro y de dar avisos. Esto no la borra de GitHub: si el dispositivo se perdió, bórrala también en <a href="${GITHUB_LLAVES}" target="_blank" rel="noopener">tus llaves de GitHub</a>.`, 'Dar de baja y publicar', 'Dar de baja y descargar la base']
      : ['Desactivar el buzón', `Los promotores dejan de poder enviar y la página deja de leer el buzón (${esc(b ? b.repo : '')}). Las comparativas que ya se corrigieron y guardaron en la base se conservan, pero sus fotos siguen en el buzón. Después, borra la llave del buzón en <a href="${GITHUB_LLAVES}" target="_blank" rel="noopener">tus llaves de GitHub</a>.`, 'Desactivar y publicar', 'Desactivar y descargar archivos'];
    ctx.dialogo(`<form data-form="ll-confirmar" data-tipo="${tipo}" data-id="${esc(id || '')}" class="dlg-form"><h2>${textos[0]}</h2><p>${textos[1]}</p>${botonesGuardar(textos[2], textos[3])}</form>`);
  }

  async function guardarSimple(form, via, aplicar, opts, hecho) {
    const estado = $('.dlg-estado', form), botones = form.querySelectorAll('button');
    botones.forEach(x => { x.disabled = true; });
    estado.textContent = via === 'github' ? 'Guardando en GitHub…' : 'Preparando el archivo…';
    try {
      await ctx.guardar(aplicar, via, opts);
      ctx.cerrarDialogo();
      mensaje = hecho(via);
      refrescar();
    } catch (e) {
      estado.textContent = ctx.errores[e.message] || 'No se pudo guardar. Intenta de nuevo.';
      if (e.message === 'BUZON') refrescar();
      botones.forEach(x => { x.disabled = false; });
    }
  }

  async function copiar(input, donde) {
    if (!input) return;
    let ok = false;
    try { await navigator.clipboard.writeText(input.value); ok = true; }
    catch (e) { input.select(); try { ok = document.execCommand('copy'); } catch (e2) { ok = false; } }
    if (donde) donde.textContent = ok ? 'Enlace copiado.' : 'No se pudo copiar. Selecciona el enlace y cópialo a mano.';
  }

  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-ll]');
    if (!el || !ctx) return;
    const b = buzon();
    if (!/^copiar|^compartir/.test(el.dataset.ll)) mensaje = '';
    switch (el.dataset.ll) {
      case 'acceso': ctx.dialogo(`<div class="dlg-form"><h2>Cambiar la clave de acceso</h2>
        <p>La clave de acceso se genera en la computadora donde se cargan los chats. Para cambiarla, pídeselo a Claude en el chat del proyecto: genera una nueva, vuelve a cifrar la base, la publica y deja la clave en el archivo <b>privado/clave.txt</b> de esa computadora.</p>
        <p>Al cambiarla, todos los que usan la página necesitan la nueva. Las versiones de la base que ya se habían publicado se siguen abriendo con la clave anterior.</p>
        <div class="dlg-botones"><button type="button" class="boton" data-accion="dlg-cerrar">Entendido</button></div></div>`); break;
      case 'conectar': ctx.conectar(); break;
      case 'quitar': ctx.quitarLlave().then(() => { mensaje = 'Se quitó la llave de este dispositivo. Para dejarla sin efecto del todo, bórrala también en GitHub.'; refrescar(); }); break;
      case 'fecha': dialogoFecha(el.dataset.id); break;
      case 'baja': dialogoConfirmar('baja', el.dataset.id); break;
      case 'buzon-activar': dialogoBuzon('activar'); break;
      case 'buzon-renovar': if (b) dialogoBuzon('renovar'); break;
      case 'buzon-cortar': if (b) dialogoBuzon('cortar'); break;
      case 'buzon-desactivar': if (b) dialogoConfirmar('desactivar'); break;
      case 'buzon-republicar': {
        if (!b) break;
        const via = ctx.conectado() ? 'github' : 'archivo', p = $('#ll-uso');
        if (p) p.textContent = 'Publicando el archivo de promotores…';
        ctx.republicarBuzon(via).then(() => { mensaje = via === 'github' ? 'Archivo de promotores publicado.' : 'Se descargó buzon.js. Va en la carpeta datos.'; }, e => { mensaje = esc(ctx.errores[e.message] || 'No se pudo publicar el archivo de promotores.'); }).then(refrescar);
        break;
      }
      case 'copiar': copiar($('#ll-enlace') || (b ? Object.assign(document.createElement('input'), { value: enlace(b) }) : null), $('#ll-uso')); break;
      case 'copiar-dlg': copiar($('#ll-enlace-dlg'), $('#dlg .dlg-estado')); break;
      case 'compartir': if (b && navigator.share) navigator.share({ title: 'Comparativas calidad-precio', text: 'Enlace para enviar comparativas de calidad-precio:', url: enlace(b) }).catch(() => {}); break;
    }
  });

  document.addEventListener('submit', ev => {
    const f = ev.target, tipo = f.dataset && f.dataset.form;
    if (!ctx || !tipo || !/^ll-/.test(tipo)) return;
    ev.preventDefault();
    const via = ev.submitter && ev.submitter.value === 'github' ? 'github' : 'archivo', hoy = ctx.hoy();
    if (tipo === 'll-buzon') { guardarBuzon(f, via); return; }
    if (tipo === 'll-fecha') {
      const d = new FormData(f), nombre = String(d.get('nombre') || '').replace(/\s+/g, ' ').trim().slice(0, 50);
      let vence;
      try { vence = leerVence(d); } catch (e) { $('.dlg-estado', f).textContent = e.message; return; }
      if (!nombre) { $('.dlg-estado', f).textContent = 'Escribe un nombre para reconocer la llave.'; return; }
      let id = f.dataset.id;
      const actual = registro(ctx.db()).find(x => x.id === id);
      if (id === 'este') { id = Buzon.idAzar('d').slice(0, 9); }
      const tipoLlave = actual ? actual.tipo : 'github-pagina';
      guardarSimple(f, via, db => { anotar(db, { id, tipo: tipoLlave, nombre, vence }, hoy, false); }, {}, v => {
        if (f.dataset.id === 'este') ctx.fijarId(id);
        return v === 'github' ? 'Fecha guardada y publicada.' : 'Se descargó base.js con la fecha. Mientras no se publique, al recargar verás la anterior.';
      });
      return;
    }
    if (tipo === 'll-confirmar') {
      if (f.dataset.tipo === 'baja') guardarSimple(f, via, db => retirar(db, f.dataset.id, hoy), {}, v => (v === 'github' ? 'Llave dada de baja.' : 'Se descargó base.js sin esa llave en el registro.'));
      else guardarSimple(f, via, db => { if (db.config) delete db.config.buzon; retirar(db, 'buzon', hoy); retirar(db, 'enlace', hoy); }, { buzon: true },
        v => { uso = null; return v === 'github' ? 'Buzón desactivado. Falta borrar su llave en GitHub.' : 'Se descargaron base.js y buzon.js con el buzón desactivado. Falta publicarlos y borrar la llave en GitHub.'; });
    }
  });

  return {
    // Al entrar no sale un aviso viejo de esta sección; sí el que deja la página al conectar una llave.
    html(c) { ctx = c; mensaje = c.avisoApp ? esc(c.avisoApp()) : ''; return cuerpo(); },
    montar, estadoDe, anotar, retirar, aviso, registro,
  };
})();
