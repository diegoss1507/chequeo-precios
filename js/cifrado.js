'use strict';
// Abre la base cifrada (datos/base.js) con la clave. Mismo esquema que herramientas/base.ps1:
// PBKDF2-SHA256 -> 64 bytes (32 AES-256-CBC + 32 HMAC-SHA256), datos comprimidos con gzip.
const Cifrado = (() => {
  const ITER = 600000;
  const deB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const aB64 = b => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  const azar = n => crypto.getRandomValues(new Uint8Array(n));
  const nuevaSal = () => aB64(azar(16));

  async function derivar(clave, sobre) {
    const texto = new TextEncoder().encode(clave.trim().normalize('NFC'));
    const material = await crypto.subtle.importKey('raw', texto, 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: deB64(sobre.sal), iterations: sobre.iter }, material, 512);
    return new Uint8Array(bits);
  }

  // Lanza Error('CLAVE') si las llaves no corresponden a la base.
  async function abrir(sobre, llaves) {
    const iv = deB64(sobre.iv), datos = deB64(sobre.datos), mac = deB64(sobre.mac);
    const firmado = new Uint8Array(iv.length + datos.length);
    firmado.set(iv);
    firmado.set(datos, iv.length);
    const kMac = await crypto.subtle.importKey('raw', llaves.slice(32, 64), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    if (!(await crypto.subtle.verify('HMAC', kMac, mac, firmado))) throw new Error('CLAVE');
    const kAes = await crypto.subtle.importKey('raw', llaves.slice(0, 32), 'AES-CBC', false, ['decrypt']);
    const plano = await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, kAes, datos);
    const flujo = new Blob([plano]).stream().pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(flujo).text());
  }

  // Vuelve a cifrar con las mismas llaves (misma sal) y un IV nuevo. Devuelve el sobre y el texto completo
  // del archivo, igual al que escribe herramientas/base.ps1. `variable` es BASE_CIFRADA (datos/base.js) o
  // BUZON_CIFRADO (datos/buzon.js, el archivo de la página de promotores).
  async function cerrar(db, sobreAnterior, llaves, variable = 'BASE_CIFRADA') {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const ahora = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    db.actualizado = ahora;
    const json = new TextEncoder().encode(JSON.stringify(db));
    const gz = new Uint8Array(await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    const iv = azar(16);
    const kAes = await crypto.subtle.importKey('raw', llaves.slice(0, 32), 'AES-CBC', false, ['encrypt']);
    const datos = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, kAes, gz));
    const firmado = new Uint8Array(iv.length + datos.length);
    firmado.set(iv);
    firmado.set(datos, iv.length);
    const kMac = await crypto.subtle.importKey('raw', llaves.slice(32, 64), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', kMac, firmado));
    const sobre = { v: 1, kdf: 'PBKDF2-SHA256', cifrado: 'AES-256-CBC+HMAC-SHA256', compresion: 'gzip', iter: sobreAnterior.iter, sal: sobreAnterior.sal, iv: aB64(iv), mac: aB64(mac), actualizado: ahora, datos: aB64(datos) };
    const que = variable === 'BASE_CIFRADA' ? 'Base de datos cifrada del chequeo de precios' : 'Archivo cifrado de la pagina de promotores';
    const texto = `// ${que}. La escribe herramientas/base.ps1 o la propia pagina; no se edita a mano.\n` +
      `window.${variable} = ` + JSON.stringify(sobre) + ';\n';
    return { sobre, texto };
  }

  // Cifra bytes con una llave de 64 bytes (32 AES-256-CBC + 32 HMAC-SHA256): IV (16) + firma (32) + datos.
  async function cifrarCon(llave, bytes) {
    const iv = azar(16);
    const kAes = await crypto.subtle.importKey('raw', llave.slice(0, 32), 'AES-CBC', false, ['encrypt']);
    const datos = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, kAes, bytes));
    const firmado = new Uint8Array(16 + datos.length);
    firmado.set(iv); firmado.set(datos, 16);
    const kMac = await crypto.subtle.importKey('raw', llave.slice(32, 64), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', kMac, firmado));
    const archivo = new Uint8Array(48 + datos.length);
    archivo.set(iv); archivo.set(mac, 16); archivo.set(datos, 48);
    return archivo;
  }
  async function descifrarCon(llave, a, error) {
    if (a.length < 64 || llave.length !== 64) throw new Error(error);
    const iv = a.slice(0, 16), mac = a.slice(16, 48), datos = a.slice(48);
    const firmado = new Uint8Array(16 + datos.length);
    firmado.set(iv); firmado.set(datos, 16);
    const kMac = await crypto.subtle.importKey('raw', llave.slice(32, 64), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    if (!(await crypto.subtle.verify('HMAC', kMac, mac, firmado))) throw new Error(error);
    const kAes = await crypto.subtle.importKey('raw', llave.slice(0, 32), 'AES-CBC', false, ['decrypt']);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, kAes, datos));
  }

  // Fotos: cada una se cifra con una llave propia de 64 bytes al azar que se guarda dentro de la ficha.
  async function cerrarBytes(bytes) {
    const llave = azar(64);
    return { k: aB64(llave), archivo: await cifrarCon(llave, bytes) };
  }
  // Lanza Error('FOTO') si el archivo no corresponde a la llave o está dañado.
  async function abrirBytes(buf, k) {
    let llave;
    try { llave = deB64(k); } catch (e) { throw new Error('FOTO'); }
    return descifrarCon(llave, new Uint8Array(buf), 'FOTO');
  }

  // Envíos de promotores: se cifran con una llave al azar y esa llave se envuelve con la llave pública
  // (RSA-OAEP 2048, SHA-256). Solo quien tiene la llave privada (va dentro de la base) los puede abrir.
  // Archivo: versión (1) + llave envuelta (256) + IV (16) + firma (32) + datos.
  const RSA = { name: 'RSA-OAEP', hash: 'SHA-256' };
  async function generarPar() {
    const par = await crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['encrypt', 'decrypt']);
    return { pub: aB64(new Uint8Array(await crypto.subtle.exportKey('spki', par.publicKey))), priv: aB64(new Uint8Array(await crypto.subtle.exportKey('pkcs8', par.privateKey))) };
  }
  async function sellar(bytes, pub) {
    const llave = azar(64);
    const kPub = await crypto.subtle.importKey('spki', deB64(pub), RSA, false, ['encrypt']);
    const envuelta = new Uint8Array(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, kPub, llave));
    const cuerpo = await cifrarCon(llave, bytes);
    const a = new Uint8Array(1 + envuelta.length + cuerpo.length);
    a[0] = 1; a.set(envuelta, 1); a.set(cuerpo, 1 + envuelta.length);
    return a;
  }
  const privadas = new Map();   // llave privada ya importada, para abrir muchos envíos seguidos
  // Lanza Error('SELLO') si el archivo no se puede abrir con esa llave privada.
  async function abrirSellado(buf, priv) {
    const a = new Uint8Array(buf);
    if (a.length < 1 + 256 + 64 || a[0] !== 1) throw new Error('SELLO');
    try {
      if (!privadas.has(priv)) privadas.set(priv, crypto.subtle.importKey('pkcs8', deB64(priv), RSA, false, ['decrypt']));
      const llave = new Uint8Array(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, await privadas.get(priv), a.slice(1, 257)));
      return await descifrarCon(llave, a.slice(257), 'SELLO');
    } catch (e) { throw new Error('SELLO'); }
  }

  // Clave que viaja en un enlace: nadie la teclea, así que es larga y sin letras que se confundan.
  function claveAlAzar(n = 20) {
    const ABC = 'abcdefghjkmnpqrstuvwxyz23456789';
    let s = '';
    while (s.length < n) for (const b of azar(n * 2)) if (b < 248 && s.length < n) s += ABC[b % 31];
    return s;
  }

  // El sha con que git (y GitHub) identifica un archivo: sirve para saber si lo publicado es igual a lo que tenemos.
  async function shaGit(bytes) {
    const cab = new TextEncoder().encode(`blob ${bytes.length}\0`), todo = new Uint8Array(cab.length + bytes.length);
    todo.set(cab); todo.set(bytes, cab.length);
    return [...new Uint8Array(await crypto.subtle.digest('SHA-1', todo))].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // Saca el sobre del texto de datos/base.js (o de datos/buzon.js, con su nombre de variable).
  function sobreDe(texto, variable = 'BASE_CIFRADA') {
    const m = new RegExp('window\\.' + variable + '\\s*=\\s*(\\{[\\s\\S]*\\})\\s*;').exec(texto);
    if (!m) throw new Error('FORMATO');
    return JSON.parse(m[1]);
  }

  // Las llaves ya derivadas se guardan (no la clave) para no pedirla en cada visita.
  const NOMBRE = 'chequeo.llaves';
  function recordar(sobre, llaves, siempre, nombre = NOMBRE) {
    const v = JSON.stringify({ sal: sobre.sal, iter: sobre.iter, k: aB64(llaves) });
    try { sessionStorage.setItem(nombre, v); if (siempre) localStorage.setItem(nombre, v); } catch (e) { /* sin almacenamiento */ }
  }
  function recordadas(sobre, nombre = NOMBRE) {
    for (const almacen of [sessionStorage, localStorage]) {
      try {
        const v = JSON.parse(almacen.getItem(nombre) || 'null');
        if (v && v.sal === sobre.sal && v.iter === sobre.iter) return deB64(v.k);
      } catch (e) { /* sin almacenamiento */ }
    }
    return null;
  }
  function olvidar(nombre = NOMBRE) {
    try { sessionStorage.removeItem(nombre); localStorage.removeItem(nombre); } catch (e) { /* sin almacenamiento */ }
  }

  return { ITER, deB64, aB64, nuevaSal, derivar, abrir, cerrar, cerrarBytes, abrirBytes, generarPar, sellar, abrirSellado, claveAlAzar, shaGit, sobreDe, recordar, recordadas, olvidar };
})();
