'use strict';

// El servidor anterior entrega los archivos públicos nuevos hasta que se reinicia Node.
async function consultarEliminados(apiFetch) {
  try {
    return { parcial: false, registros: await apiFetch('/eliminados') };
  } catch (error) {
    if (error.status !== 404 || error.message !== 'Ruta de API no encontrada.') throw error;
  }

  const [eventos, auditorias] = await Promise.all([apiFetch('/historial'), apiFetch('/auditorias')]);
  const activas = new Map(auditorias.map(a => [a.id, a]));
  const vistos = new Set();
  const registros = [];
  // El historial viene del más reciente al más antiguo, con un máximo de 500 eventos.
  for (const ev of eventos) {
    if (!ev.entidad_id || !['Eliminación', 'Restauración'].includes(ev.accion)) continue;
    const clave = `${ev.entidad}-${ev.entidad_id}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    if (ev.accion !== 'Eliminación') continue;

    const d = ev.detalles || {};
    let nombre;
    switch (ev.entidad) {
      case 'Auditoría': nombre = ev.auditoria_nombre; break;
      case 'Cronograma': nombre = d.actividad; break;
      case 'Evaluación': nombre = d.objetivo; break;
      case 'Hallazgo': nombre = [d.codigo, d.titulo].filter(Boolean).join(' · '); break;
      default: continue;
    }
    const audit = activas.get(ev.auditoria_id);
    let bloqueo = null;
    if (ev.entidad !== 'Auditoría') {
      if (!audit) bloqueo = 'Reactive primero la auditoría.';
      else if (audit.estado === 'Cerrada') bloqueo = 'Reabra primero la auditoría.';
    }
    registros.push({ ...ev, nombre: nombre || ev.descripcion, bloqueo,
      con_hallazgo: ev.entidad === 'Evaluación' && d.hallazgos?.length > 0 });
  }
  return { parcial: true, registros };
}

if (typeof module !== 'undefined') module.exports = { consultarEliminados };
