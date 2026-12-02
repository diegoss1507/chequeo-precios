'use strict';
// Abre la base cifrada (datos/base.js) con la clave. Mismo esquema que herramientas/base.ps1:
// PBKDF2-SHA256 -> 64 bytes (32 AES-256-CBC + 32 HMAC-SHA256), datos comprimidos con gzip.
const Cifrado = (() => {
  const deB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const aB64 = b => btoa(String.fromCharCode(...b));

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

  // Vuelve a cifrar la base con las mismas llaves (misma sal) y un IV nuevo. Devuelve el sobre y el
  // texto completo de datos/base.js, igual al que escribe herramientas/base.ps1.
  async function cerrar(db, sobreAnterior, llaves) {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const ahora = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    db.actualizado = ahora;
    const json = new TextEncoder().encode(JSON.stringify(db));
    const gz = new Uint8Array(await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    const iv = crypto.getRandomValues(new Uint8Array(16));
    const kAes = await crypto.subtle.importKey('raw', llaves.slice(0, 32), 'AES-CBC', false, ['encrypt']);
    const datos = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, kAes, gz));
    const firmado = new Uint8Array(iv.length + datos.length);
    firmado.set(iv);
    firmado.set(datos, iv.length);
    const kMac = await crypto.subtle.importKey('raw', llaves.slice(32, 64), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', kMac, firmado));
    const b64 = b => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
    const sobre = { v: 1, kdf: 'PBKDF2-SHA256', cifrado: 'AES-256-CBC+HMAC-SHA256', compresion: 'gzip', iter: sobreAnterior.iter, sal: sobreAnterior.sal, iv: b64(iv), mac: b64(mac), actualizado: ahora, datos: b64(datos) };
    const texto = '// Base de datos cifrada del chequeo de precios. La escribe herramientas/base.ps1 o la propia pagina; no se edita a mano.\n' +
      'window.BASE_CIFRADA = ' + JSON.stringify(sobre) + ';\n';
    return { sobre, texto };
  }

  // Fotos: cada una se cifra con una llave propia de 64 bytes al azar (32 AES-256-CBC + 32 HMAC-SHA256) que
  // se guarda dentro de la base. El archivo es IV (16) + firma (32) + datos cifrados.
  async function cerrarBytes(bytes) {
    const llave = crypto.getRandomValues(new Uint8Array(64)), iv = crypto.getRandomValues(new Uint8Array(16));
    const kAes = await crypto.subtle.importKey('raw', llave.slice(0, 32), 'AES-CBC', false, ['encrypt']);
    const datos = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, kAes, bytes));
    const firmado = new Uint8Array(16 + datos.length);
    firmado.set(iv); firmado.set(datos, 16);
    const kMac = await crypto.subtle.importKey('raw', llave.slice(32, 64), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', kMac, firmado));
    const archivo = new Uint8Array(48 + datos.length);
    archivo.set(iv); archivo.set(mac, 16); archivo.set(datos, 48);
    return { k: aB64(llave), archivo };
  }
  // Lanza Error('FOTO') si el archivo no corresponde a la llave o está dañado.
  async function abrirBytes(buf, k) {
    const a = new Uint8Array(buf), llave = deB64(k);
    if (a.length < 64 || llave.length !== 64) throw new Error('FOTO');
    const iv = a.slice(0, 16), mac = a.slice(16, 48), datos = a.slice(48);
    const firmado = new Uint8Array(16 + datos.length);
    firmado.set(iv); firmado.set(datos, 16);
    const kMac = await crypto.subtle.importKey('raw', llave.slice(32, 64), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    if (!(await crypto.subtle.verify('HMAC', kMac, mac, firmado))) throw new Error('FOTO');
    const kAes = await crypto.subtle.importKey('raw', llave.slice(0, 32), 'AES-CBC', false, ['decrypt']);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, kAes, datos));
  }

  // Saca el sobre del texto de datos/base.js.
  function sobreDe(texto) {
    const m = /window\.BASE_CIFRADA\s*=\s*(\{[\s\S]*\})\s*;/.exec(texto);
    if (!m) throw new Error('FORMATO');
    return JSON.parse(m[1]);
  }

  // Las llaves ya derivadas se guardan (no la clave) para no pedirla en cada visita.
  const NOMBRE = 'chequeo.llaves';
  function recordar(sobre, llaves, siempre) {
    const v = JSON.stringify({ sal: sobre.sal, iter: sobre.iter, k: aB64(llaves) });
    try { sessionStorage.setItem(NOMBRE, v); if (siempre) localStorage.setItem(NOMBRE, v); } catch (e) { /* sin almacenamiento */ }
  }
  function recordadas(sobre) {
    for (const almacen of [sessionStorage, localStorage]) {
      try {
        const v = JSON.parse(almacen.getItem(NOMBRE) || 'null');
        if (v && v.sal === sobre.sal && v.iter === sobre.iter) return deB64(v.k);
      } catch (e) { /* sin almacenamiento */ }
    }
    return null;
  }
  function olvidar() {
    try { sessionStorage.removeItem(NOMBRE); localStorage.removeItem(NOMBRE); } catch (e) { /* sin almacenamiento */ }
  }

  return { derivar, abrir, cerrar, cerrarBytes, abrirBytes, sobreDe, recordar, recordadas, olvidar };
})();
