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
  const identificador = document.getElementById('login-identificador');
  const password = document.getElementById('login-password');
  const boton = document.getElementById('login-submit');
  const cajaError = document.getElementById('login-error');
  const toggle = document.getElementById('toggle-password');

  if (!conexion.publica) {
    identificador.type = 'text';
    identificador.name = 'usuario';
    identificador.maxLength = 40;
    identificador.placeholder = 'Nombre de usuario';
    identificador.labels[0].textContent = 'Usuario';
  }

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

  [identificador, password].forEach((campo) => {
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

    identificador.value = identificador.value.trim();
    const clave = password.value;
    if (!identificador.checkValidity()) {
      mostrarError(conexion.publica ? 'Ingrese un correo electrónico válido.' : 'Ingrese su usuario.');
      identificador.focus();
      return;
    }
    if (!clave) {
      mostrarError('Ingrese su contraseña.');
      password.focus();
      return;
    }

    boton.disabled = true;
    boton.textContent = 'Verificando…';
    try {
      await conexion.iniciarSesion(identificador.value, clave);
      if (conexion.publica) {
        const respuesta = await conexion.solicitar('/api/auth/sesion').catch(() => null);
        if (!respuesta?.ok) {
          const datos = await respuesta?.json().catch(() => ({}));
          await conexion.salir().catch(() => {});
          throw new Error(datos?.error || 'La API de auditorías no respondió. Verifique el despliegue de la función cobit.');
        }
      }
      window.location.replace(conexion.inicio);
    } catch (error) {
      password.value = '';
      password.focus();
      mostrarError(error instanceof TypeError ? 'No se pudo conectar con el servicio de inicio de sesión.' : error.message);
    } finally {
      boton.disabled = false;
      boton.textContent = 'Iniciar sesión';
    }
  });
})();
