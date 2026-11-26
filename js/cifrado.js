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

  return { derivar, abrir, recordar, recordadas, olvidar };
})();
