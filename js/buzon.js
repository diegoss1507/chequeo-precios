'use strict';
// Buzón de promotores: un repositorio aparte donde la página de promotores deja las comparativas y de donde
// Calidad-precio las lee. La llave que llega a los promotores solo alcanza ese repositorio. Aquí vive lo que
// comparten las dos páginas: hablar con GitHub, sellar y abrir envíos, y validar lo que llega.
// Todo lo que se lee del buzón es contenido ajeno: se valida aquí y se escapa al pintar.
const Buzon = (() => {
  const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
  const PRUEBA = LOCAL && new URLSearchParams(location.search).has('prueba');   // base de ejemplo y GitHub imitado
  const RAIZ = document.documentElement.dataset.raiz || '';
  const API = PRUEBA ? location.origin + '/api-prueba' : 'https://api.github.com';
  const RUTAS = PRUEBA ? { base: 'privado/prueba.js', buzon: 'privado/prueba-buzon.js', fotos: 'privado/prueba-fotos/' }
    : { base: 'datos/base.js', buzon: 'datos/buzon.js', fotos: 'datos/fotos/' };
  const CADENAS = ['Xalapeño', 'Scorpion', 'Tiendas 3B'];
  const MAX_FOTOS = 4, MAX_FOTO = 1048576, MAX_ENVIO = 16384, ESPERA_MAX = 60000;

  const espera = ms => new Promise(r => setTimeout(r, ms));
  const idAzar = prefijo => prefijo + [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
  const rutaUrl = ruta => ruta.split('/').map(encodeURIComponent).join('/');
  const url = (repo, resto) => `${API}/repos/${repo}${resto ? '/' + resto : ''}`;

  // Una petición a GitHub. Lanza RED (sin conexión o sin respuesta), LLAVE (vencida o revocada) o LIMITE.
  async function pedir(direccion, token, o = {}) {
    const corte = new AbortController(), reloj = setTimeout(() => corte.abort(), ESPERA_MAX);
    let r;
    try {
      r = await fetch(direccion, { method: o.method || 'GET', body: o.body, cache: 'no-store', signal: corte.signal,
        headers: { Authorization: 'Bearer ' + token, Accept: o.crudo ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
    } catch (e) { throw new Error('RED'); } finally { clearTimeout(reloj); }
    if (r.status === 401) throw new Error('LLAVE');
    if (r.status === 429) throw new Error('LIMITE');
    if (r.status === 403) {
      if (r.headers.get('x-ratelimit-remaining') === '0') throw new Error('LIMITE');
      const m = await r.clone().json().catch(() => null);
      if (m && /rate limit/i.test(m.message || '')) throw new Error('LIMITE');
    }
    return r;
  }

  // ------------------------------------------------------------ leer el repositorio
  async function arbol(cfg) {
    const r = await pedir(url(cfg.repo, `git/trees/${encodeURIComponent(cfg.rama || 'main')}?recursive=1`), cfg.token);
    if (r.status === 409) return { envios: [], fotos: new Map(), bytes: 0 };   // repositorio recién creado, sin archivos
    if (r.status === 403 || r.status === 404) throw new Error('REPO');
    if (!r.ok) throw new Error('RED');
    const j = await r.json(), envios = [], fotos = new Map();
    let bytes = 0, m;
    for (const e of (j && j.tree) || []) {
      if (!e || e.type !== 'blob' || typeof e.path !== 'string' || !/^[0-9a-f]{40}$/.test(e.sha || '')) continue;
      bytes += Number(e.size) || 0;
      // El id de la ficha es el nombre completo del archivo (fecha y código): dos archivos no pueden llamarse igual,
      // así que un envío no puede hacerse pasar por otro.
      if ((m = /^envios\/((\d{4}-\d{2}-\d{2})_[a-z0-9]{6,40})\.bin$/.exec(e.path))) envios.push({ ruta: e.path, sha: e.sha, fecha: m[2], id: m[1], size: Number(e.size) || 0 });
      else if ((m = /^fotos\/([a-z0-9]{6,40})\.bin$/.exec(e.path))) fotos.set(m[1], { ruta: e.path, sha: e.sha, size: Number(e.size) || 0 });
    }
    envios.sort((a, b) => (a.ruta < b.ruta ? 1 : a.ruta > b.ruta ? -1 : 0));   // lo más reciente primero
    return { envios, fotos, bytes };
  }

  // Los archivos del buzón no cambian (cada uno tiene nombre propio), así que se guardan, todavía cifrados,
  // en este navegador: cada lectura es una petición con llave y la cuenta tiene un tope por hora.
  let cacheP = null;
  function cache() {
    if (!cacheP) cacheP = new Promise(ok => {
      try {
        const p = indexedDB.open('chequeo-buzon', 1);
        p.onupgradeneeded = () => p.result.createObjectStore('blobs');
        p.onsuccess = () => ok(p.result);
        p.onerror = p.onblocked = () => ok(null);
      } catch (e) { ok(null); }
    });
    return cacheP;
  }
  const enCache = (modo, f) => cache().then(d => (d ? new Promise(ok => {
    try { const q = f(d.transaction('blobs', modo).objectStore('blobs')); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); } catch (e) { ok(null); }
  }) : null));

  async function blob(cfg, sha) {
    const guardado = await enCache('readonly', s => s.get(sha));
    if (guardado) return guardado;
    const r = await pedir(url(cfg.repo, 'git/blobs/' + sha), cfg.token, { crudo: true });
    if (r.status === 403 || r.status === 404) throw new Error('FALTA');
    if (!r.ok) throw new Error('RED');
    const buf = await r.arrayBuffer();
    enCache('readwrite', s => s.put(buf, sha));
    return buf;
  }

  // ------------------------------------------------------------ escribir
  const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };

  // ¿Lo publicado en esa ruta son exactamente estos bytes? (un intento anterior llegó y se perdió la respuesta)
  async function yaEsta(cfg, ruta, bytes) {
    const r = await pedir(url(cfg.repo, 'contents/' + rutaUrl(ruta)), cfg.token);
    if (!r.ok) return false;
    const j = await r.json().catch(() => null);
    return !!j && j.sha === await Cifrado.shaGit(bytes);
  }

  // Crea un archivo nuevo. Dos escrituras al mismo tiempo chocan (409): se reintenta. Si GitHub dice que ya
  // existe, solo se da por subido cuando lo publicado es idéntico. Lanza RED, LLAVE, LIMITE, PERMISO o CHOQUE.
  async function subir(cfg, ruta, bytes, mensaje) {
    const direccion = url(cfg.repo, 'contents/' + rutaUrl(ruta)), cuerpo = JSON.stringify({ message: mensaje, content: b64(bytes), branch: cfg.rama || 'main' });
    for (let intento = 0; ; intento++) {
      const r = await pedir(direccion, cfg.token, { method: 'PUT', body: cuerpo });
      if (r.ok) return;
      if (r.status === 403 || r.status === 404) throw new Error('PERMISO');
      if (r.status === 409 || r.status === 422) {
        if (await yaEsta(cfg, ruta, bytes)) return;
        if (r.status === 409 && intento < 4) { await espera(300 + Math.random() * 700 * (intento + 1)); continue; }
        throw new Error('CHOQUE');
      }
      if (r.status >= 500 && intento < 2) { await espera(700 * (intento + 1)); continue; }
      throw new Error('RED');
    }
  }

  async function borrar(cfg, ruta, sha, mensaje) {
    const direccion = url(cfg.repo, 'contents/' + rutaUrl(ruta)), cuerpo = JSON.stringify({ message: mensaje, sha, branch: cfg.rama || 'main' });
    for (let intento = 0; ; intento++) {
      const r = await pedir(direccion, cfg.token, { method: 'DELETE', body: cuerpo });
      if (r.ok || r.status === 404) return;
      if (r.status === 403) throw new Error('PERMISO');
      if (r.status === 409 && intento < 4) { await espera(300 + Math.random() * 700 * (intento + 1)); continue; }
      throw new Error(r.status === 409 ? 'CHOQUE' : 'RED');
    }
  }

  // ------------------------------------------------------------ envíos
  const sellarEnvio = (ficha, pub) => Cifrado.sellar(new TextEncoder().encode(JSON.stringify(ficha)), pub);
  const abrirEnvio = async (buf, priv) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await Cifrado.abrirSellado(buf, priv)));
  // Caracteres de control y saltos de línea Unicode (2028 y 2029), que no deben llegar a la pantalla.
  // Se arma con fromCharCode para no dejar esos caracteres escritos en este archivo.
  const CONTROL = new RegExp('[' + String.fromCharCode(0) + '-' + String.fromCharCode(0x1f, 0x7f) + '-' + String.fromCharCode(0x9f, 0x2028, 0x2029) + ']', 'g');

  const texto = (v, max) => {
    if (v == null) return '';
    if (typeof v !== 'string') return null;
    const t = v.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
    return t.length <= max ? t : null;
  };
  // Se redondea antes de revisar: un precio que queda en cero no sirve para comparar.
  const precio = v => { if (v == null) return null; if (typeof v !== 'number' || !Number.isFinite(v)) return NaN; const n = Math.round(v * 100) / 100; return n > 0 && n < 100000 ? n : NaN; };
  const estrellas = v => (v == null ? null : (Number.isInteger(v) && v >= 1 && v <= 5 ? v : NaN));
  const esDia = s => {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [a, m, d] = s.split('-').map(Number), f = new Date(Date.UTC(a, m - 1, d));
    return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
  };

  // Devuelve la ficha limpia (solo los campos conocidos, con sus tipos) o null si el envío no cumple.
  // El código y las siglas se revisan por forma y no contra la guía: una ficha vieja no debe desaparecer
  // porque la guía o el rutero cambiaron.
  function validar(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1) return null;
    const p = o.propio && typeof o.propio === 'object' ? o.propio : {}, r = o.rival && typeof o.rival === 'object' ? o.rival : null;
    if (!r) return null;
    const codigo = texto(o.codigo, 20), siglas = texto(o.siglas, 3), cadena = texto(r.cadena, 40), producto = texto(r.producto, 80), nota = texto(o.nota, 160), promotor = texto(o.promotor, 60);
    if (!codigo || !/^[A-Za-z0-9._-]+$/.test(codigo)) return null;
    if (siglas == null || (siglas && !/^[A-Z0-9]{3}$/.test(siglas))) return null;
    if (!esDia(o.fecha) || !cadena || producto == null || nota == null || promotor == null) return null;
    const pp = precio(p.precio), pr = precio(r.precio), ep = estrellas(p.estrellas), er = estrellas(r.estrellas);
    if (Number.isNaN(pp) || pr == null || Number.isNaN(pr) || Number.isNaN(ep) || Number.isNaN(er)) return null;
    if (!Array.isArray(o.fotos) || !o.fotos.length || o.fotos.length > MAX_FOTOS) return null;
    const fotos = [];
    for (const f of o.fotos) {
      if (!f || typeof f !== 'object' || typeof f.id !== 'string' || !/^[a-z0-9]{6,40}$/.test(f.id)) return null;
      if ((f.lado !== 'propio' && f.lado !== 'rival') || typeof f.k !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(f.k)) return null;
      fotos.push({ id: f.id, k: f.k, lado: f.lado, kb: Number.isFinite(f.kb) ? Math.max(0, Math.round(f.kb)) : 0, b: 1 });
    }
    if (!fotos.some(f => f.lado === 'propio')) return null;
    const enviado = typeof o.enviado === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(o.enviado) ? o.enviado : '';
    return { codigo, siglas, fecha: o.fecha, propio: { precio: pp, estrellas: ep }, rival: { cadena, producto, precio: pr, estrellas: er }, fotos, nota, promotor, enviado };
  }

  // Lee los envíos más recientes: los baja (o los toma de lo guardado), los abre y los valida.
  // cfg lleva además `priv`. Un envío que no se puede abrir o no cumple se cuenta en `malas` y no se muestra.
  async function leer(cfg, limite = 200) {
    const a = await arbol(cfg), fichas = [];
    // Antes de bajar nada se descartan, por su nombre y tamaño, los archivos que no pueden ser un envío bueno:
    // una ficha sellada pesa alrededor de 1 KB, y nadie envía con fecha de pasado mañana. Así tampoco ocupan
    // el lugar de los envíos recientes.
    const d = new Date(Date.now() + 86400000), tope = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const posibles = a.envios.filter(e => e.size <= MAX_ENVIO && e.fecha <= tope);
    const cola = posibles.slice(0, limite), cuantos = cola.length;
    let malas = a.envios.length - posibles.length;
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let e; (e = cola.shift());) {
        let f = null;
        try { f = validar(await abrirEnvio(await blob(cfg, e.sha), cfg.priv)); }
        catch (err) { if (['RED', 'LLAVE', 'LIMITE'].includes(err.message)) throw err; }
        if (f && (f.fecha > tope || f.fotos.some(x => (a.fotos.get(x.id) || { size: 0 }).size > MAX_FOTO + 4096))) f = null;
        if (f) fichas.push({ ...f, id: e.id, enviado: f.enviado || e.fecha + 'T00:00', _bz: { ruta: e.ruta, sha: e.sha } }); else malas++;
      }
    }));
    return { fichas, malas, fotos: a.fotos, bytes: a.bytes, total: a.envios.length, hayMas: posibles.length > cuantos };
  }

  // ------------------------------------------------------------ archivo de promotores y activación
  // Lo que la página de promotores necesita y nada más: a dónde enviar, con qué llave, con qué llave pública
  // sellar, y las listas para elegir producto, tienda y nombre. Sin precios ni rangos.
  function armarArchivo(db) {
    const b = db.config.buzon, tiendas = new Map(), rutas = new Map();
    for (const r of db.rutero || []) {
      if (!r || !r[0]) continue;
      if (!tiendas.get(r[0])) tiendas.set(r[0], r[1] || '');
      if (r[3]) { if (!rutas.has(r[3])) rutas.set(r[3], []); if (!rutas.get(r[3]).includes(r[0])) rutas.get(r[3]).push(r[0]); }
    }
    for (const l of (Array.isArray(db.config.lideres) ? db.config.lideres : [])) if (typeof l === 'string' && l && !rutas.has(l)) rutas.set(l, []);
    const orden = (x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0);
    return { v: 1, repo: b.repo, rama: b.rama || 'main', token: b.token, pub: b.pub,
      productos: (db.guia || []).map(g => [String(g[0]), g[3] || '', g[4] || '', g[1] || '']),
      tiendas: [...tiendas].sort(orden), rutas: [...rutas].sort(orden) };
  }

  // Prueba una llave para el buzón: debe poder leer y escribir ahí y NO poder escribir en el repositorio de
  // la página. GitHub no deja preguntar qué alcanza una llave, así que lo segundo es un intento de escritura
  // hecho para fallar (sha inventado): solo pasa si GitHub contesta que no tiene permiso.
  // Lanza MISMO, LLAVE, REPO, PERMISO, DEMASIADO, RED o LIMITE.
  async function probarLlave(repoBuzon, token, repoPagina) {
    if (!repoPagina || repoPagina.toLowerCase() === repoBuzon.toLowerCase()) throw new Error('MISMO');
    let r = await pedir(url(repoBuzon), token);
    if (r.status === 403 || r.status === 404) throw new Error('REPO');
    if (!r.ok) throw new Error('RED');
    const info = (await r.json().catch(() => null)) || {}, rama = info.default_branch || 'main';
    const ruta = `pruebas/${idAzar('t')}.txt`;
    r = await pedir(url(repoBuzon, 'contents/' + ruta), token, { method: 'PUT', body: JSON.stringify({ message: 'Prueba de la llave del buzon', content: btoa('ok'), branch: rama }) });
    if (r.status === 403 || r.status === 404) throw new Error('PERMISO');
    if (!r.ok) throw new Error('RED');
    const sha = (((await r.json().catch(() => null)) || {}).content || {}).sha;
    if (sha) await borrar({ repo: repoBuzon, rama, token }, ruta, sha, 'Quita la prueba de la llave del buzon').catch(() => {});
    r = await pedir(url(repoPagina, 'contents/datos/base.js'), token, { method: 'PUT', body: JSON.stringify({ message: 'Prueba que debe fallar', content: btoa('x'), sha: '0'.repeat(40) }) });
    if (r.status !== 403 && r.status !== 404) throw new Error('DEMASIADO');
    return { rama, privado: info.private === true };
  }

  return { PRUEBA, RAIZ, API, RUTAS, CADENAS, MAX_FOTOS, MAX_FOTO, idAzar, pedir, arbol, blob, yaEsta, subir, borrar, sellarEnvio, abrirEnvio, validar, leer, armarArchivo, probarLlave };
})();
