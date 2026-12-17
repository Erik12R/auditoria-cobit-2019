'use strict';

(() => {
  const conexion = window.conexionCOBIT;
  // Respeta el tema elegido en la aplicación principal.
  try {
    const guardado = localStorage.getItem('cobit-theme');
    const preferido = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.dataset.theme = guardado === 'dark' || (!guardado && preferido === 'dark') ? 'dark' : 'light';
  } catch (_) { /* sin preferencia visual */ }

  const form = document.getElementById('login-form');
  const usuario = document.getElementById('login-usuario');
  const password = document.getElementById('login-password');
  const boton = document.getElementById('login-submit');
  const cajaError = document.getElementById('login-error');
  const toggle = document.getElementById('toggle-password');

  // Si ya existe una sesión activa, se entra directamente a la aplicación.
  conexion.solicitar('/api/auth/sesion', { headers: { Accept: 'application/json' } })
    .then((respuesta) => {
      if (respuesta.ok) window.location.replace(conexion.inicio);
    })
    .catch(() => { /* el formulario seguirá disponible */ });

  function mostrarError(mensaje) {
    cajaError.textContent = mensaje;
    cajaError.hidden = false;
  }

  function limpiarError() {
    cajaError.hidden = true;
    cajaError.textContent = '';
  }

  [usuario, password].forEach((campo) => {
    campo.addEventListener('input', () => {
      limpiarError();
      campo.classList.remove('is-invalid');
    });
  });

  if (toggle) {
    toggle.addEventListener('click', () => {
      const oculto = password.type === 'password';
      password.type = oculto ? 'text' : 'password';
      toggle.textContent = oculto ? 'Ocultar' : 'Mostrar';
      toggle.setAttribute('aria-label', oculto ? 'Ocultar contraseña' : 'Mostrar contraseña');
      password.focus();
    });
  }

  if (!form) return;

  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    limpiarError();

    const nombreUsuario = usuario.value.trim();
    const clave = password.value;
    if (!nombreUsuario || !clave) {
      mostrarError('Ingrese su usuario y su contraseña.');
      (nombreUsuario ? password : usuario).focus();
      return;
    }

    boton.disabled = true;
    boton.textContent = 'Verificando…';
    try {
      const respuesta = await conexion.solicitar('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ usuario: nombreUsuario, password: clave }),
      });
      let datos = null;
      try { datos = await respuesta.json(); } catch (_) { datos = null; }

      if (!respuesta.ok) {
        password.value = '';
        password.focus();
        mostrarError(datos?.error || 'No fue posible iniciar sesión.');
        return;
      }
      conexion.guardarSesion(datos?.token);
      window.location.replace(conexion.inicio);
    } catch (error) {
      mostrarError(conexion.publica
        ? error.message
        : 'No se pudo conectar con el servidor. Verifique que la aplicación esté activa.');
    } finally {
      boton.disabled = false;
      boton.textContent = 'Iniciar sesión';
    }
  });
})();
