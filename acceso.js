'use strict';

async function abrirAplicacion() {
  const estado = document.getElementById('estado');
  try {
    const publica = await fetch('./supabase-publicacion.json', { cache: 'no-store' });
    const { url: supabase, clave } = publica.ok ? await publica.json() : {};
    let destino;
    if (supabase && clave) {
      destino = new URL('./public/login.html', window.location.href);
    } else {
      const respuesta = await fetch('./publicacion.json', { cache: 'no-store' });
      if (!respuesta.ok) throw new Error('No se pudo leer la configuración.');
      const { url } = await respuesta.json();
      destino = new URL(url);
    }
    if (destino.protocol !== 'https:' || destino.username || destino.password) {
      throw new Error('Se requiere una dirección HTTPS.');
    }

    const acceso = document.getElementById('acceso');
    acceso.href = destino.href;
    acceso.hidden = false;
    window.location.replace(destino.href);
  } catch (_) {
    estado.textContent = 'El servidor de auditorías está pendiente de publicación. Solicita al administrador el enlace de acceso.';
  }
}

abrirAplicacion();
