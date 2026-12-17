'use strict';

// Reglas de planificación de esta aplicación, compartidas por Node y el navegador.
(function () {
  const { siguienteDiaHabil } = typeof module !== 'undefined' ? require('./calendario') : window.calendarioEC;
  const TODOS = Object.entries({ EDM: 5, APO: 14, BAI: 11, DSS: 6, MEA: 4 })
    .flatMap(([dominio, cantidad]) => Array.from({ length: cantidad }, (_, i) => dominio + String(i + 1).padStart(2, '0')));
  const TIPOS = {
    diagnostico: {
      nombre: 'Diagnóstico rápido (Gap Analysis)', dias: 8, referencia: '60–80 horas', min: 5, max: 10,
      sugeridos: ['EDM01', 'APO01', 'APO12', 'APO13', 'BAI06', 'DSS01', 'DSS05', 'MEA01'],
      enfoque: 'Priorice los objetivos críticos según los factores de diseño de la empresa.',
    },
    itgc: {
      nombre: 'Controles generales de TI (ITGC)', dias: 10, referencia: '2–3 semanas', min: 6, max: 8,
      sugeridos: ['BAI06', 'BAI07', 'BAI10', 'DSS01', 'DSS02', 'DSS05'], fijos: 6,
      enfoque: 'Cambios, configuración, operaciones, incidentes y accesos.',
    },
    seguridad: {
      nombre: 'Seguridad y riesgos', dias: 20, referencia: '4–6 semanas', min: 6, max: 9,
      sugeridos: ['EDM03', 'APO12', 'APO13', 'APO14', 'DSS04', 'DSS05', 'MEA02', 'MEA03'], fijos: 6,
      enfoque: 'Protección de activos, gestión del riesgo y continuidad del negocio.',
    },
    cumplimiento: {
      nombre: 'Cumplimiento normativo (ISO / SOX / leyes)', dias: 30, referencia: '6 semanas', min: 4, max: 7,
      sugeridos: ['APO01', 'MEA01', 'MEA02', 'MEA03', 'MEA04'],
      enfoque: 'Seleccione los controles aplicables a la normativa auditada.',
    },
    gobierno: {
      nombre: 'Gobierno corporativo (EDM)', dias: 10, referencia: '2–4 semanas', min: 5, max: 7,
      sugeridos: ['EDM01', 'EDM02', 'EDM03', 'EDM04', 'EDM05', 'APO02', 'APO05'], fijos: 5,
      enfoque: 'Dirección, beneficios, riesgo, recursos y partes interesadas.',
    },
    integral: {
      nombre: 'Auditoría integral / Madurez total', meses: 3, referencia: '3–4 meses', min: 40, max: 40,
      sugeridos: TODOS, fijos: 40, enfoque: 'Todos los objetivos de los cinco dominios COBIT 2019.',
    },
  };

  function plazo(tipo) {
    return tipo.dias ? `${tipo.dias} días hábiles` : `${tipo.meses} meses calendario`;
  }

  function finMinimo(inicio, tipo) {
    if (!inicio || !tipo) return '';
    const [y, m, d] = inicio.split('-').map(Number);
    if (tipo.meses) {
      const fin = new Date(Date.UTC(y, m + tipo.meses, 0));
      fin.setUTCDate(Math.min(d, fin.getUTCDate()));
      return siguienteDiaHabil(fin.toISOString().slice(0, 10));
    }
    // El día hábil de inicio cuenta como primera jornada.
    let actual = siguienteDiaHabil(inicio);
    for (let i = 1; i < tipo.dias; i++) {
      const fecha = new Date(actual + 'T00:00:00Z');
      fecha.setUTCDate(fecha.getUTCDate() + 1);
      actual = siguienteDiaHabil(fecha.toISOString().slice(0, 10));
    }
    return actual;
  }

  function errorObjetivos(tipo, codigos) {
    if (!Array.isArray(codigos) || codigos.some(c => !TODOS.includes(c)) || new Set(codigos).size !== codigos.length) {
      return 'Seleccione objetivos COBIT válidos, sin repetir códigos.';
    }
    if (codigos.length < tipo.min || codigos.length > tipo.max) {
      return tipo.min === tipo.max ? 'La auditoría integral incluye los 40 objetivos.'
        : `Seleccione entre ${tipo.min} y ${tipo.max} objetivos.`;
    }
    const faltan = tipo.sugeridos.slice(0, tipo.fijos || 0).filter(c => !codigos.includes(c));
    return faltan.length ? `El tipo elegido requiere incluir ${faltan.join(', ')}.` : '';
  }

  function errorRuc(valor) {
    if (typeof valor !== 'string' || !/^\d{10}001$/.test(valor) || /^0{10}/.test(valor)) {
      return 'Ingrese el RUC de la empresa con 13 dígitos y terminación 001.';
    }
    return '';
  }

  const VERSION = '1.0';
  function textoContrato(a) {
    const fecha = iso => iso ? iso.split('-').reverse().join('/') : 'Por definir';
    const limpio = valor => String(valor || '').trim().replace(/\s+/g, ' ');
    return [
      `Contrato de auditoría de TI · COBIT 2019 · Versión ${VERSION}`,
      `Empresa auditada: ${a.empresa || 'Por seleccionar'} · RUC ${a.empresa_ruc || 'pendiente'}.\nAuditor líder: ${limpio(a.auditor_nombres)} ${limpio(a.auditor_apellidos)} · C.I. ${a.auditor_cedula || 'pendiente'}.`,
      `Objeto: ${limpio(a.nombre) || 'Por definir'}.\nTipo: ${TIPOS[a.tipo_auditoria].nombre}.\nÁrea: ${limpio(a.area_auditada) || 'Por definir'}.\nPeriodo: ${fecha(a.fecha_inicio)} al ${fecha(a.fecha_fin)}.`,
      `Alcance: ${limpio(a.alcance) || 'Por definir'}\nObjetivos (${a.objetivos_alcance.length}): ${a.objetivos_alcance.join(', ')}.`,
      'La empresa facilitará los accesos autorizados y las evidencias necesarias. El auditor ejecutará el cronograma, documentará los resultados y entregará los informes ejecutivo y técnico con los hallazgos y las recomendaciones correspondientes.',
      'Tratamiento de datos. La empresa autoriza al equipo auditor a registrar y consultar datos de identificación, responsabilidades y evidencias solo para ejecutar, documentar y dar seguimiento a esta auditoría. El equipo actuará bajo instrucciones de la empresa, mantendrá la confidencialidad y limitará el acceso al personal autorizado.',
      'No se utilizarán los datos para otros fines ni se comunicarán a terceros sin autorización o deber legal. Al finalizar el encargo, el equipo devolverá o eliminará los datos según las instrucciones documentadas de la empresa y los plazos de conservación aplicables. Las solicitudes de acceso, rectificación, eliminación o retiro de la autorización se dirigirán a la empresa auditada.',
    ].join('\n\n');
  }

  const alcance = { TIPOS, TODOS, VERSION, plazo, finMinimo, errorObjetivos, errorRuc, textoContrato };
  if (typeof module !== 'undefined') module.exports = alcance;
  else window.alcanceCOBIT = alcance;
})();
