'use strict';

async function abrirAplicacion() {
  const estado = document.getElementById('estado');
  try {
    const publica = await fetch('./supabase-publicacion.json', { cache: 'no-store' });
    const { url: supabase, clave } = publica.ok ? await publica.json() : {};
    if (!supabase || !clave) throw new Error('Falta la configuración de Supabase.');
    const destino = new URL('./public/login.html', window.location.href);

    const acceso = document.getElementById('acceso');
    acceso.href = destino.href;
    acceso.hidden = false;
    window.location.replace(destino.href);
  } catch (_) {
    estado.textContent = 'La conexión a Supabase está pendiente de configuración.';
  }
}

abrirAplicacion();
