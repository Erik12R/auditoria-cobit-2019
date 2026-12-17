'use strict';

async function abrirAplicacion() {
  const estado = document.getElementById('estado');
  try {
    const respuesta = await fetch('./publicacion.json', { cache: 'no-store' });
    if (!respuesta.ok) throw new Error('No se pudo leer la configuración.');
    const { url } = await respuesta.json();
    const destino = new URL(url);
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
