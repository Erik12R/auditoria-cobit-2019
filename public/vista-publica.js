'use strict';

// La vista de GitHub Pages usa únicamente datos de demostración.
async function cargarVistaPublica() {
  const respuesta = await fetch('./catalogo-publico.json');
  if (!respuesta.ok) throw new Error('No se pudo cargar el catálogo público.');
  const { dominios, objetivos } = await respuesta.json();

  const auditoria = {
    id: 1,
    codigo: 'DEMO-COBIT',
    nombre: 'Auditoría de gestión de TI',
    empresa: 'Organización de demostración',
    empresa_tipo: 'Privada',
    area_auditada: 'Tecnología de la información',
    auditor_lider: 'Equipo de demostración',
    auditor_cedula: '—',
    tipo_auditoria: 'integral',
    objetivos_alcance: objetivos.map(objetivo => objetivo.codigo),
    fecha_inicio: '2026-12-16',
    fecha_fin: '2027-03-17',
    estado: 'En revisión',
    alcance: 'Revisión de la estrategia de TI, la gestión de cambios y la continuidad operativa.',
  };

  const controles = [
    ['EDM01', 4, 'Se revisaron las actas de gobierno y la matriz de responsabilidades.'],
    ['APO02', 4, 'El plan de TI identifica sus objetivos y los indicadores de seguimiento.'],
    ['BAI06', 4, 'La muestra de cambios contiene aprobación, pruebas y registro de despliegue.'],
    ['DSS04', 3, 'El equipo dispone de un plan de continuidad y antecedentes de recuperación.'],
  ];
  const hallazgo = {
    id: 1,
    codigo: 'HAL-DEMO-01',
    titulo: 'Prueba de recuperación pendiente',
    descripcion: 'El plan está documentado. Queda por ejecutar un simulacro de recuperación de los servicios críticos.',
    severidad: 'Alto',
    impacto: 'Alto',
    probabilidad: 'Medio',
    estado: 'Abierto',
    fecha_deteccion: '2027-01-12',
    evidencia: 'Plan de continuidad y registro de restauraciones de respaldo de la auditoría de demostración.',
    recomendacion: {
      descripcion: 'Programar un simulacro y registrar los tiempos de recuperación obtenidos.',
      responsable: auditoria.auditor_lider,
      fecha_compromiso: '2027-01-29',
    },
    plan: {
      id: 1,
      descripcion: 'Ejecutar un simulacro de recuperación con los responsables de los servicios críticos.',
      responsable: auditoria.auditor_lider,
      fecha_inicio: '2027-01-18',
      fecha_cierre: '2027-02-12',
      estado: 'En curso',
      avance: 40,
    },
  };

  const evaluaciones = controles.map(([codigo, actual, evidencia], indice) => {
    const objetivo = objetivos.find(item => item.codigo === codigo);
    const meta = 4;
    return {
      id: indice + 1, objetivo_codigo: codigo, objetivo_nombre: objetivo.nombre,
      dominio_codigo: objetivo.dominio_codigo, nivel_actual: actual, nivel_objetivo: meta,
      brecha: meta - actual, evidencia,
      justificacion: 'La evaluación se basa en la documentación revisada y en una muestra de controles.',
      hallazgo: actual < meta ? hallazgo : null,
    };
  });
  const cronograma = [
    ['Planificación', 'Definir alcance y responsables', '2026-12-16', '2026-12-22', 100],
    ['Ejecución', 'Revisar controles y evidencias', '2026-12-23', '2027-01-15', 100],
    ['Informe', 'Presentar resultados de auditoría', '2027-01-18', '2027-01-22', 60],
    ['Seguimiento', 'Verificar el simulacro de recuperación', '2027-02-08', '2027-02-12', 0],
  ].map(([fase, actividad, fecha_inicio, fecha_fin, avance], indice) => ({
    id: indice + 1, orden: indice + 1, fase, actividad, fecha_inicio, fecha_fin, avance,
    responsable: auditoria.auditor_lider,
    estado: avance === 100 ? 'Completada' : (avance ? 'En curso' : 'Pendiente'),
  }));

  const secciones = dominios.map(dominio => ({
    dominio, objetivos: evaluaciones.filter(item => item.dominio_codigo === dominio.codigo),
  }));
  const promedio = (items, campo) => items.length
    ? items.reduce((total, item) => total + item[campo], 0) / items.length : 0;
  const kpis = {
    resumen: {
      total_objetivos: objetivos.length, total_evaluados: evaluaciones.length,
      promedio_actual: promedio(evaluaciones, 'nivel_actual'), promedio_objetivo: 4,
      conformes: 3, brechas: 1, cumplimiento_pct: 75,
    },
    dominios: secciones.map(({ dominio, objetivos: evaluados }) => ({
      ...dominio, evaluados: evaluados.length, actual: promedio(evaluados, 'nivel_actual'),
      objetivo: promedio(evaluados, 'nivel_objetivo'),
      cumplimiento_pct: evaluados.some(item => item.brecha === 0) ? 100 : 0,
    })),
    hallazgos: { total: 1, abiertos: 1, altos: 1, criticos: 0, criticos_abiertos: 0 },
    planes: { total: 1, completados: 0, vencidos: 0, avance_promedio: 40 },
  };
  const detalle = { ...auditoria, evaluaciones, cronograma, kpis, ...kpis.resumen };
  const informe = {
    auditoria, resumen: kpis.resumen, hallazgos: kpis.hallazgos, planes: kpis.planes,
    conclusion: 'En esta demostración, tres objetivos alcanzan la meta. La prioridad es completar el simulacro de recuperación.',
  };
  const evaluacionConBrecha = evaluaciones.find(item => item.brecha > 0);

  return new Map([
    ['/dominios', dominios],
    ['/objetivos', objetivos],
    ['/empresas', { empresas: [], tipos: [] }],
    ['/auditorias', [detalle]],
    ['/auditorias/1', detalle],
    ['/historial', [{
      id: 1, entidad: 'Auditoría', accion: 'Creación', descripcion: 'Se preparó la auditoría de demostración.',
      fecha_hora: '2026-12-16T15:00:00Z', auditoria_codigo: auditoria.codigo, actor_nombre: auditoria.auditor_lider,
    }]],
    ['/eliminados', []],
    ['/auditorias/1/informe/ejecutivo', {
      ...informe,
      cumplimiento_por_dominio: kpis.dominios,
      brechas_prioritarias: [{
        ...evaluacionConBrecha, hallazgo: hallazgo.titulo, severidad: hallazgo.severidad,
        plan_cierre: hallazgo.plan.fecha_cierre,
      }],
      cronograma: { total: cronograma.length, completadas: 2, avance_promedio: promedio(cronograma, 'avance') },
    }],
    ['/auditorias/1/informe/tecnico', {
      ...informe, secciones, cronograma,
      criterios: {
        escala: 'Capacidad del objetivo en una escala de 0 a 5.',
        matriz_riesgo: 'Impacto y probabilidad del hallazgo.',
        regla_brecha: 'La brecha corresponde a la diferencia entre la meta y el nivel actual.',
      },
    }],
  ]);
}
