'use strict';

(() => {
  const publica = new URL(document.currentScript.src).pathname.endsWith('/public/conexion.js');
  const claveSesion = 'cobit-sesion-supabase';
  let configuracion;

  async function cargar() {
    const respuesta = await fetch('../supabase-publicacion.json', { cache: 'no-store' });
    if (respuesta.ok) {
      const { url, clave } = await respuesta.json();
      if (/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) && typeof clave === 'string' && clave) {
        return { api: url + '/functions/v1/cobit', clave };
      }
    }
    throw new Error('La conexión a Supabase está pendiente de configuración.');
  }

  window.conexionCOBIT = {
    publica,
    inicio: publica ? './index.html' : '/',
    login: publica ? './login.html' : '/login.html',
    async solicitar(ruta, opciones = {}) {
      if (!publica) return fetch(ruta, opciones);
      const { api, clave } = await (configuracion ||= cargar());
      const headers = new Headers(opciones.headers);
      headers.set('apikey', clave);
      const sesion = sessionStorage.getItem(claveSesion);
      if (sesion) headers.set('X-Cobit-Session', sesion);
      return fetch(api + ruta, { ...opciones, headers, credentials: 'omit', redirect: 'error' });
    },
    guardarSesion(token) {
      if (!publica) return;
      if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('El servidor no devolvió una sesión válida.');
      sessionStorage.setItem(claveSesion, token);
    },
    cerrarSesion() {
      if (publica) sessionStorage.removeItem(claveSesion);
    },
  };
})();
