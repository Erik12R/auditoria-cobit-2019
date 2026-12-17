'use strict';

// Calendario nacional compartido por el navegador y la API, sin consultas de red.
(function () {
  const calendarios = new Map();
  const extraordinarios = new Map([
    ['2025-01-02', 'Año Nuevo'], ['2025-01-03', 'Año Nuevo'],
    ['2025-04-17', 'Jueves Santo'], // Decreto 598
    ['2025-10-09', 'Independencia de Guayaquil'],
    ['2026-01-02', 'Año Nuevo'], // Decreto 249
    ['2026-04-30', 'Día del Trabajo'], // Decreto 354
    ['2026-11-20', 'Festival de Artes Vivas de Loja'], // Decreto 507
  ]);

  function fecha(iso) { return new Date(iso + 'T00:00:00Z'); }
  function mover(iso, dias) {
    const dia = fecha(iso);
    dia.setUTCDate(dia.getUTCDate() + dias);
    return dia.toISOString().slice(0, 10);
  }

  // Pascua gregoriana (Meeus/Jones/Butcher).
  function pascua(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - Math.floor(b / 4) - g + 15) % 30;
    const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const n = h + l - 7 * m + 114;
    return new Date(Date.UTC(year, Math.floor(n / 31) - 1, n % 31 + 1)).toISOString().slice(0, 10);
  }

  // Fechas de descanso efectivo según el calendario nacional de Ecuador 2025–2030.
  function generar(year) {
    const domingo = pascua(year);
    const dias = new Map([
      [year + '-01-01', 'Año Nuevo'], [year + '-12-25', 'Navidad'],
      [mover(domingo, -48), 'Carnaval'], [mover(domingo, -47), 'Carnaval'],
      [mover(domingo, -2), 'Viernes Santo'],
    ]);
    // Estas fechas son informativas. Solo el descanso efectivo bloquea la jornada.
    const fiestas = new Map();
    function celebrar(dia, nombre) {
      fiestas.set(dia, [fiestas.get(dia), nombre].filter(Boolean).join(' · '));
    }
    function trasladar(original, descanso, nombre) {
      dias.set(descanso, nombre);
      if (original !== descanso && !extraordinarios.has(original)) celebrar(original, nombre);
    }
    for (const [mesDia, nombre] of [
      ['01-06', 'Día de Reyes'], ['02-14', 'Día del Amor y la Amistad'],
      ['03-08', 'Día Internacional de la Mujer'], ['04-13', 'Día del Maestro'],
      ['06-01', 'Día del Niño'], ['09-26', 'Día de la Bandera'],
      ['10-31', 'Día del Escudo Nacional'], ['12-24', 'Nochebuena'],
      ['12-31', 'Nochevieja (Año Viejo)'],
    ]) celebrar(year + '-' + mesDia, nombre);
    for (const [offset, nombre] of [
      [-46, 'Miércoles de Ceniza'], [-7, 'Domingo de Ramos'], [-3, 'Jueves Santo'],
      [-1, 'Sábado de Gloria'], [0, 'Domingo de Pascua'],
    ]) celebrar(mover(domingo, offset), nombre);
    for (const [mes, semana, nombre] of [['05', 2, 'Día de la Madre'], ['06', 3, 'Día del Padre']]) {
      const primero = year + '-' + mes + '-01';
      celebrar(mover(primero, (7 - fecha(primero).getUTCDay()) % 7 + 7 * (semana - 1)), nombre);
    }

    const traslados = [1, 0, -1, 2, 1, 0, -1]; // Domingo a sábado.
    for (const [mesDia, nombre] of [
      ['05-01', 'Día del Trabajo'], ['05-24', 'Batalla de Pichincha'],
      ['08-10', 'Primer Grito de Independencia'], ['10-09', 'Independencia de Guayaquil'],
    ]) {
      const dia = year + '-' + mesDia;
      trasladar(dia, mover(dia, traslados[fecha(dia).getUTCDay()]), nombre);
    }
    // Los dos feriados consecutivos de noviembre se trasladan en conjunto.
    const noviembre = [[4, 3], [2, 3], [2, 1], [4, 3], [2, 3], [2, 1], [1, 4]];
    const [difuntos, cuenca] = noviembre[fecha(year + '-11-02').getUTCDay()];
    trasladar(year + '-11-02', year + '-11-0' + difuntos, 'Día de los Difuntos');
    trasladar(year + '-11-03', year + '-11-0' + cuenca, 'Independencia de Cuenca');
    for (const [dia, nombre] of extraordinarios) {
      if (!dia.startsWith(year + '-')) continue;
      dias.set(dia, nombre);
      if (fiestas.get(dia) === nombre) fiestas.delete(dia);
    }
    return { dias, fiestas };
  }

  function anual(year) {
    if (!calendarios.has(year)) calendarios.set(year, generar(year));
    return calendarios.get(year);
  }

  function feriado(iso) {
    return iso && anual(Number(iso.slice(0, 4))).dias.get(iso) || '';
  }

  function celebracion(iso) {
    return iso && anual(Number(iso.slice(0, 4))).fiestas.get(iso) || '';
  }

  function celebracionesDelAnio(year) {
    return [...anual(year).fiestas].sort(([a], [b]) => a.localeCompare(b));
  }

  function esFinDeSemana(iso) {
    const dia = fecha(iso).getUTCDay();
    return dia === 0 || dia === 6;
  }

  function diaHabil(iso, paso = 1) {
    while (iso && (esFinDeSemana(iso) || feriado(iso))) iso = mover(iso, paso);
    return iso;
  }

  // Cada bloque contiene al menos un feriado. Incluye los fines de semana
  // contiguos, incluso si el descanso comienza en otro mes o año.
  function descansosDelAnio(year) {
    const calendario = anual(year);
    if (calendario.descansos) return calendario.descansos;
    const primero = year + '-01-01';
    const ultimo = year + '-12-31';
    const desde = mover(diaHabil(primero, -1), 1);
    const hasta = mover(diaHabil(ultimo), -1);
    const fechas = [...calendario.dias.keys()];
    for (let dia = desde; dia < primero; dia = mover(dia, 1)) {
      if (feriado(dia)) fechas.push(dia);
    }
    for (let dia = hasta; dia > ultimo; dia = mover(dia, -1)) {
      if (feriado(dia)) fechas.push(dia);
    }
    const descansos = [];
    for (const dia of fechas.sort()) {
      const previo = descansos.at(-1);
      if (previo && dia <= previo.fin) continue;
      const inicio = mover(diaHabil(dia, -1), 1);
      const retorno = diaHabil(dia);
      const fin = mover(retorno, -1);
      const nombres = new Set();
      const especiales = [];
      let total = 0;
      for (let d = inicio; d <= fin; d = mover(d, 1)) {
        total++;
        if (feriado(d)) nombres.add(feriado(d));
        if (extraordinarios.has(d)) especiales.push(d);
      }
      descansos.push({ inicio, fin, retorno, total, nombre: [...nombres].join(' y '), especiales });
    }
    calendario.descansos = descansos;
    return descansos;
  }

  function errorFecha(iso) {
    if (!iso) return '';
    const nombre = feriado(iso);
    if (nombre) {
      const retorno = diaHabil(iso).split('-').reverse().join('/');
      return `Feriado nacional de Ecuador (${nombre}). Próximo día hábil: ${retorno}.`;
    }
    return esFinDeSemana(iso) ? 'Elija un día hábil de lunes a viernes.' : '';
  }

  const calendario = {
    esFinDeSemana, feriado, celebracion, celebracionesDelAnio, descansosDelAnio, errorFecha,
    siguienteDiaHabil: (iso) => diaHabil(iso),
    diaHabilAnterior: (iso) => diaHabil(iso, -1),
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = calendario;
  else window.calendarioEC = calendario;
})();
