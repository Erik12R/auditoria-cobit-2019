'use strict';

(() => {
  const ejecutable = new URL(document.currentScript.src);
  const usaPages = ejecutable.pathname.endsWith('/public/conexion.js');
  const claveSesion = 'cobit-auth-supabase';
  let configuracion;
  let renovacion;

  async function cargar() {
    const respuesta = await fetch(new URL('../supabase-publicacion.json', ejecutable), { cache: 'no-store' });
    if (respuesta.ok) {
      const { url, clave } = await respuesta.json();
      if (/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) && typeof clave === 'string' && clave) {
        return { url, clave };
      }
    }
    throw new Error('La conexión a Supabase está pendiente de configuración.');
  }

  function obtenerConfiguracion() {
    return configuracion ||= cargar().catch((error) => {
      configuracion = null;
      throw error;
    });
  }

  function guardarSesion(datos) {
    const { access_token, refresh_token, expires_in } = datos;
    if (typeof access_token !== 'string' || !access_token
        || typeof refresh_token !== 'string' || !refresh_token
        || !Number.isFinite(expires_in) || expires_in <= 0) {
      throw new Error('Supabase no devolvió una sesión válida.');
    }
    sessionStorage.setItem(claveSesion, JSON.stringify({
      acceso: access_token,
      renovacion: refresh_token,
      vence: Date.now() + expires_in * 1000,
    }));
    return access_token;
  }

  async function auth(ruta, { cuerpo, token } = {}) {
    const { url, clave } = await obtenerConfiguracion();
    const headers = { apikey: clave };
    if (cuerpo) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    return fetch(url + '/auth/v1/' + ruta, {
      method: 'POST',
      headers,
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      credentials: 'omit',
      redirect: 'error',
    });
  }

  async function tokenActivo() {
    const almacenada = sessionStorage.getItem(claveSesion);
    const sesion = JSON.parse(almacenada || 'null');
    if (!sesion) return null;
    if (sesion.vence > Date.now() + 30000) return sesion.acceso;
    return renovacion ||= (async () => {
      const respuesta = await auth('token?grant_type=refresh_token', {
        cuerpo: { refresh_token: sesion.renovacion },
      });
      const datos = respuesta.ok ? await respuesta.json() : null;
      const actual = sessionStorage.getItem(claveSesion);
      if (actual !== almacenada) return JSON.parse(actual || 'null')?.acceso || null;
      if (datos) return guardarSesion(datos);
      if ([400, 401, 403].includes(respuesta.status)) {
        sessionStorage.removeItem(claveSesion);
        return null;
      }
      throw new Error('No se pudo renovar la sesión de Supabase.');
    })().finally(() => { renovacion = null; });
  }

  window.conexionCOBIT = {
    inicio: './index.html',
    login: './login.html',
    async solicitar(ruta, opciones = {}) {
      const headers = new Headers(opciones.headers);
      const token = await tokenActivo();
      if (token) headers.set('Authorization', 'Bearer ' + token);
      let destino = ruta;
      if (usaPages) {
        const { url, clave } = await obtenerConfiguracion();
        headers.set('apikey', clave);
        destino = url + '/functions/v1/cobit' + ruta;
      }
      return fetch(destino, {
        ...opciones, headers, credentials: 'omit', redirect: 'error',
      });
    },
    async iniciarSesion(email, password) {
      const respuesta = await auth('token?grant_type=password', { cuerpo: { email, password } });
      const datos = await respuesta.json().catch(() => ({}));
      if (!respuesta.ok) {
        if (datos.error_code === 'email_not_confirmed') {
          throw new Error('Confirme su correo electrónico antes de iniciar sesión.');
        }
        if (respuesta.status === 429) throw new Error('Demasiados intentos. Intente en unos minutos.');
        if ([400, 401].includes(respuesta.status)) {
          throw new Error('Correo electrónico o contraseña incorrectos.');
        }
        throw new Error('No fue posible iniciar sesión.');
      }
      guardarSesion(datos);
    },
    async salir() {
      try {
        const token = await tokenActivo();
        if (token) await auth('logout?scope=local', { token });
      } finally {
        sessionStorage.removeItem(claveSesion);
      }
    },
    cerrarSesion() {
      sessionStorage.removeItem(claveSesion);
    },
  };
})();
