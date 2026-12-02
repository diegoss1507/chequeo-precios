'use strict';
// Guarda una copia de la pagina de promotores para que el formulario abra sin senal si ya se abrio antes en
// este telefono. Siempre intenta primero la red; la copia solo se usa cuando la red falla. No toca las
// peticiones a GitHub (otro origen) ni las que no son GET.
// El mismo nombre esta escrito en js/promotores.js (guardarCopia): si cambia aqui, cambia alla.
const COPIA = 'promotores-v1';
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', ev => {
  ev.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('promotores-') && k !== COPIA) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', ev => {
  const pedido = ev.request, u = new URL(pedido.url);
  if (pedido.method !== 'GET' || u.origin !== self.location.origin || u.pathname.includes('/api-prueba/')) return;
  ev.respondWith((async () => {
    const copia = await caches.open(COPIA), llave = u.origin + u.pathname;   // sin ?v= para no guardar una copia por visita
    try {
      const r = await fetch(pedido);
      if (r.ok) copia.put(llave, r.clone());
      return r;
    } catch (e) {
      const guardada = await copia.match(llave);
      if (guardada) return guardada;
      throw e;
    }
  })());
});
