'use strict';
// Dónde están los datos y con quién habla la página. Publicada, usa la base de datos/ y GitHub. En esta
// computadora, con ?prueba=1, usa la base de ejemplo y la imitación de GitHub del servidor local
// (herramientas/servidor.ps1), para probar el guardado directo sin tocar nada real.
const Entorno = (() => {
  const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
  const PRUEBA = LOCAL && new URLSearchParams(location.search).has('prueba');
  const API = PRUEBA ? location.origin + '/api-prueba' : 'https://api.github.com';
  const RUTAS = PRUEBA ? { base: 'privado/prueba.js', fotos: 'privado/prueba-fotos/' } : { base: 'datos/base.js', fotos: 'datos/fotos/' };
  const idAzar = prefijo => prefijo + [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
  return { PRUEBA, API, RUTAS, idAzar };
})();
