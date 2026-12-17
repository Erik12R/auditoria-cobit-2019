/* ============================================================================
 * Auditoría de TI · COBIT 2019 — Lógica del frontend (Vanilla JS)
 * Consume la API de auditorías alojada en Supabase.
 * ========================================================================== */
'use strict';

(() => {
  const conexion = window.conexionCOBIT;
  const { TIPOS, VERSION, finMinimo, plazo, errorObjetivos, errorRuc, textoContrato } = window.alcanceCOBIT;
  const { feriado, celebracion, descansosDelAnio, celebracionesDelAnio,
    esFinDeSemana, errorFecha, siguienteDiaHabil, diaHabilAnterior } = window.calendarioEC;
  const CAP_LABELS = ['Incompleto', 'Ejecutado', 'Gestionado', 'Establecido', 'Predecible', 'Optimizado'];
  const SEV_ORDER = ['Crítico', 'Alto', 'Medio', 'Bajo'];
  const SEV_COLOR = {
    'Crítico': 'var(--sev-critica)',
    Alto: 'var(--sev-alta)',
    Medio: 'var(--sev-media)',
    Bajo: 'var(--sev-baja)',
  };
  const RISK_POINTS = { Bajo: 1, Medio: 2, Alto: 3 };
  const MAX_FILE_BYTES = 5 * 1024 * 1024;
  const EXTENSIONES_PERMITIDAS = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv',
    'png', 'jpg', 'jpeg', 'gif', 'webp', 'zip', 'rar', '7z'];
  const TEXT_RULES = {
    justificacion: { minLength: 30, minWords: 5 },
    evidencia: { minLength: 30, minWords: 5 },
    'hallazgo.titulo': { minLength: 12, minWords: 3 },
    'hallazgo.descripcion': { minLength: 40, minWords: 6 },
    'hallazgo.recomendacion.descripcion': { minLength: 40, minWords: 6 },
    'hallazgo.plan.descripcion': { minLength: 40, minWords: 6 },
  };
  const STATE_BADGE = {
    'Planificación': 'badge-info',
    'En ejecución': 'badge-accent',
    'En revisión': 'badge-warning',
    'Cerrada': 'badge-success',
  };
  const ACCION_BADGE = {
    'Creación': 'badge-success',
    'Actualización': 'badge-info',
    'Eliminación': 'badge-danger',
    'Restauración': 'badge-accent',
  };
  const PLACEHOLDERS = new Set([
    'prueba', 'test', 'testing', 'texto', 'texto de prueba', 'sin datos', 'sin informacion',
    'ninguno', 'ninguna', 'nada', 'n/a', 'na', 'xxx', 'asd', 'asdf', 'hola', '123',
    'lorem ipsum', 'lorem', 'ejemplo', 'ejemplo de texto', 'descripcion', 'descripción',
  ]);
  const KEYBOARD_SEQUENCES = ['asdf', 'sdfg', 'dfgh', 'fghj', 'qwer', 'wert', 'erty', 'rtyu',
    'zxcv', 'xcvb', 'cvbn', '1234', '2345', '3456', '4567', '5678', '6789'];

  const state = {
    todosDominios: [],
    catalogo: [],
    dominios: [],
    objetivos: [],
    empresas: [],
    tiposEmpresa: [],
    auditorias: [],
    audit: null,
    evaluaciones: [],
    cronograma: [],
    calendarMonth: null,
    historial: [],
    eliminados: null,
    kpis: null,
    view: 'panel',
    filters: { domain: '', status: '', q: '', sev: '', domainH: '', qH: '' },
    matrixPage: 0,
    selectedCode: null,
    editEvalId: null,
    editAuditId: null,
    editActivityId: null,
    planTarget: null,
    reportType: null,
    reportData: null,
    reportRequest: null,
  };

  /* ------------------------------- Utilidades ----------------------------- */
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  function normalizar(texto) {
    return texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const icon = (name, cls = 'icon') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;

  function todayISO() {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function addDaysISO(iso, days) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  }

  function addMonthsISO(iso, months) {
    const [y, m, d] = iso.split('-').map(Number);
    const fecha = new Date(Date.UTC(y, m + months, 0));
    fecha.setUTCDate(Math.min(d, fecha.getUTCDate()));
    return fecha.toISOString().slice(0, 10);
  }

  function maxISO(...values) {
    return values.filter(Boolean).sort().pop() || todayISO();
  }

  function dateOnly(value) {
    return value ? String(value).slice(0, 10) : '';
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const [y, m, d] = String(iso).slice(0, 10).split('-');
    return d && m && y ? `${d}/${m}/${y}` : String(iso);
  }

  function fmtDateTime(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleDateString('es-EC', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function fmtDateTimeFull(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleString('es-EC', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

  function daysBetween(a, b) {
    const toUTC = (iso) => {
      const [y, m, d] = iso.split('-').map(Number);
      return Date.UTC(y, m - 1, d);
    };
    return Math.round((toUTC(b) - toUTC(a)) / 86400000);
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function capacityLabel(level) {
    return `${level} · ${CAP_LABELS[level] || ''}`;
  }

  function riskExpected(impacto, probabilidad) {
    const p = (RISK_POINTS[impacto] || 0) * (RISK_POINTS[probabilidad] || 0);
    if (p === 1) return 'Bajo';
    if (p === 2) return 'Medio';
    if (p === 3 || p === 4) return 'Alto';
    if (p === 6 || p === 9) return 'Crítico';
    return null;
  }

  /** Valida la cédula ecuatoriana (10 dígitos + dígito verificador módulo 10). */
  function cedulaValida(value) {
    const cedula = String(value || '').trim();
    if (!/^\d{10}$/.test(cedula)) return false;
    const provincia = Number(cedula.slice(0, 2));
    if (provincia < 1 || provincia > 24) return false;
    const coeficientes = [2, 1, 2, 1, 2, 1, 2, 1, 2];
    let suma = 0;
    for (let i = 0; i < 9; i += 1) {
      let producto = Number(cedula[i]) * coeficientes[i];
      if (producto > 9) producto -= 9;
      suma += producto;
    }
    const verificador = (10 - (suma % 10)) % 10;
    return verificador === Number(cedula[9]);
  }

  /** Misma filosofía que el validador del servidor: rechaza relleno. */
  function isMeaningful(raw, { minLength, minWords = 1, minDistinctLetters = 5 }) {
    if (typeof raw !== 'string') return 'El campo es obligatorio.';
    const text = raw.replace(/\s+/g, ' ').trim();
    if (!text) return 'El campo no puede estar vacío.';
    if (/^[\s\p{P}\p{S}\d]+$/u.test(text)) return 'Debe contener texto descriptivo, no solo números o símbolos.';
    if (text.length < minLength) return `Debe tener al menos ${minLength} caracteres (actual: ${text.length}).`;
    const normalized = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (PLACEHOLDERS.has(normalized)) return 'El texto es un relleno; describa la situación real.';
    if (KEYBOARD_SEQUENCES.some((seq) => normalized.includes(seq))) return 'El texto contiene secuencias sin sentido (por ejemplo "asdf").';
    const words = text.match(/[\p{L}\p{N}]+/gu) || [];
    if (words.length < minWords) return `Escriba al menos ${minWords} palabra(s) significativa(s).`;
    if (words.length >= 3 && new Set(words.map((w) => w.toLowerCase())).size === 1) {
      return 'El texto repite la misma palabra; aporte información real.';
    }
    const letters = normalized.replace(/[^a-z]/g, '');
    if (new Set(letters).size < minDistinctLetters) return 'El texto no parece una descripción real (muy poca variedad de letras).';
    const vowels = (letters.match(/[aeiou]/g) || []).length;
    if (vowels < Math.max(2, Math.floor(letters.length * 0.2))) return 'El texto no parece una descripción legible.';
    if (/(.)\1{4,}/u.test(normalized)) return 'El texto contiene caracteres repetidos de forma anómala.';
    return null;
  }

  function validarNombrePersona(value, etiqueta) {
    const texto = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
    if (!texto) return `Indique ${etiqueta}.`;
    if (!/^[\p{L}][\p{L}\s'.-]{1,79}$/u.test(texto)) {
      return `${etiqueta} solo debe contener letras.`;
    }
    const letras = texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z]/g, '');
    if (letras.length < 2) return `${etiqueta} es demasiado corto.`;
    return null;
  }

  function nombreCompleto(nombres, apellidos) {
    return `${String(nombres || '').trim()} ${String(apellidos || '').trim()}`.replace(/\s+/g, ' ').trim();
  }

  /* --------------------------------- API ---------------------------------- */
  async function apiFetch(path, options = {}) {
    const headers = { Accept: 'application/json', ...(options.headers || {}) };
    if (state.audit) {
      headers['X-Auditor-Nombre'] = state.audit.auditor_lider || '';
      headers['X-Auditor-Cedula'] = state.audit.auditor_cedula || '';
    }
    const config = { ...options, headers };
    if (config.body && typeof config.body !== 'string') {
      config.headers['Content-Type'] = 'application/json';
      config.body = JSON.stringify(config.body);
    }
    let response;
    try {
      response = await conexion.solicitar('/api' + path, config);
    } catch (_) {
      const err = new Error('No fue posible conectar con la API de Supabase.');
      err.offline = true;
      throw err;
    }
    let data = null;
    try { data = await response.json(); } catch (_) { data = null; }
    if (response.status === 401) {
      conexion.cerrarSesion();
      window.location.replace(conexion.login);
      const err = new Error('La sesión expiró. Inicie sesión nuevamente.');
      err.status = 401;
      err.code = 'NO_AUTENTICADO';
      err.details = {};
      throw err;
    }
    if (!response.ok) {
      const err = new Error(data?.error || `Error ${response.status}`);
      err.status = response.status;
      err.code = data?.code;
      err.details = data?.detalles || {};
      throw err;
    }
    return data;
  }

  function flattenErrors(details, prefix = '', out = {}) {
    if (!details || typeof details !== 'object') return out;
    Object.entries(details).forEach(([key, value]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        flattenErrors(value, path, out);
      } else if (value) {
        out[path] = String(value);
      }
    });
    return out;
  }

  /* -------------------------------- Toasts -------------------------------- */
  function toast(type, title, message = '') {
    const host = $('#toasts');
    if (!host) return;
    const node = document.createElement('div');
    node.className = `toast show ${type}`;
    const glyph = { success: 'check', error: 'alert', warning: 'alert', info: 'report' }[type] || 'report';
    node.innerHTML = `${icon(glyph)}<div><strong>${esc(title)}</strong>${message ? `<p>${esc(message)}</p>` : ''}</div>`;
    host.appendChild(node);
    const remove = () => {
      node.classList.add('is-leaving');
      setTimeout(() => node.remove(), 200);
    };
    node.addEventListener('click', remove);
    setTimeout(remove, 6200);
  }

  function setApiStatus(ok, label) {
    const el = $('#api-status');
    if (!el) return;
    el.textContent = label;
    el.style.color = ok ? 'var(--success)' : 'var(--danger)';
    el.closest('.sidebar-status')?.classList.toggle('is-down', !ok);
  }

  function showModal(id) {
    const dialog = document.getElementById(id);
    if (dialog && !dialog.open) {
      dialog.showModal();
      dialog.querySelector('.modal-body').scrollTop = 0;
    }
  }

  function closeModal(id) {
    const dialog = document.getElementById(id);
    if (dialog && dialog.open) dialog.close();
  }

  let confirmacionPendiente = false;

  function confirmarAccion({ titulo, mensaje, accion, destructiva = false }) {
    if (confirmacionPendiente) return Promise.resolve(false);
    const dialog = $('#confirm-modal');
    const boton = $('#confirm-action');
    $('#confirm-title').textContent = titulo;
    $('#confirm-message').textContent = mensaje;
    boton.textContent = accion;
    boton.classList.toggle('btn-danger', destructiva);
    boton.classList.toggle('btn-primary', !destructiva);
    dialog.returnValue = '';
    confirmacionPendiente = true;

    return new Promise((resolve) => {
      dialog.addEventListener('close', () => {
        confirmacionPendiente = false;
        resolve(dialog.returnValue === 'confirmar');
      }, { once: true });
      showModal('confirm-modal');
    });
  }

  /* ------------------------------ Estado/UI ------------------------------- */
  function auditIsEditable() {
    if (!state.audit) {
      toast('warning', 'Sin auditoría activa', 'Cree o seleccione una auditoría para continuar.');
      return false;
    }
    if (state.audit.estado === 'Cerrada') {
      toast('error', 'Auditoría cerrada', 'Reabra la auditoría para modificar evaluaciones, hallazgos o cronograma.');
      return false;
    }
    return true;
  }

  function cronogramaRegistrado() {
    return Boolean(state.cronograma && state.cronograma.length);
  }

  function switchView(view) {
    state.view = view;
    $$('.view').forEach((section) => {
      const active = section.id === `view-${view}`;
      section.hidden = !active;
      section.classList.toggle('is-active', active);
    });
    $$('.tab').forEach((tab) => {
      const active = tab.dataset.view === view;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active) {
        const label = view === 'matriz' ? 'Matriz COBIT 2019' : tab.querySelector('span')?.textContent?.trim();
        const title = $('#view-title');
        if (title && label) title.textContent = view === 'panel' ? 'Panel de Auditoría' : label;
        document.title = label ? `${label} · Auditoría TI COBIT 2019` : 'Auditoría TI · COBIT 2019';
      }
    });
    window.scrollTo(0, 0);
    if (view === 'eliminados') cargarEliminados();
    if (view === 'historial') loadHistorial().then(renderHistorial).catch(() => renderHistorial());
  }

  function setTheme(theme) {
    document.documentElement.dataset.bsTheme = theme;
    const boton = $('#theme-toggle');
    const accion = theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
    boton.setAttribute('aria-label', accion);
    boton.title = accion;
    try { localStorage.setItem('cobit-theme', theme); } catch (_) { /* preferencia visual */ }
  }

  function clearFieldErrors(form) {
    $$('.field-error', form).forEach((el) => { el.textContent = ''; el.classList.remove('is-visible'); });
    $$('.is-invalid, .is-valid', form).forEach((el) => {
      el.classList.remove('is-invalid', 'is-valid');
      el.removeAttribute('aria-invalid');
    });
  }

  const FIELD_IDS = {
    nombre: 'a-nombre', area_auditada: 'a-area', empresa: 'a-empresa',
    auditor_nombres: 'a-nombres', auditor_apellidos: 'a-apellidos', auditor_cedula: 'a-cedula',
    fecha_inicio: 'a-inicio', fecha_fin: 'a-fin', estado: 'a-estado', alcance: 'a-alcance',
    dominio_codigo: 'f-dominio', objetivo_codigo: 'f-objetivo',
    nivel_actual: 'f-nivel-actual', nivel_objetivo: 'f-nivel-objetivo',
    justificacion: 'f-justificacion', evidencia: 'f-evidencia',
    evidencia_enlace: 'f-evidencia-enlace', evidencia_adjunto: 'f-evidencia-archivo',
    'hallazgo.titulo': 'f-h-titulo', 'hallazgo.descripcion': 'f-h-desc', 'hallazgo.impacto': 'f-h-impacto',
    'hallazgo.probabilidad': 'f-h-probabilidad', 'hallazgo.severidad': 'f-h-severidad',
    'hallazgo.fecha_deteccion': 'f-h-fecha',
    'hallazgo.estado': 'f-h-estado',
    'hallazgo.recomendacion.descripcion': 'f-r-desc', 'hallazgo.recomendacion.responsable': 'f-r-resp',
    'hallazgo.recomendacion.fecha_compromiso': 'f-r-fecha',
    'hallazgo.plan.descripcion': 'f-p-desc', 'hallazgo.plan.responsable': 'f-p-resp',
    'hallazgo.plan.fecha_cierre': 'f-p-cierre',
    'hallazgo.plan.estado': 'f-p-estado', 'hallazgo.plan.avance': 'f-p-avance',
    actividad: 'c-actividad', responsable: 'c-responsable', fase: 'c-fase', orden: 'c-orden',
    avance: 'c-avance',
  };

  function setFieldError(key, message) {
    const form = $('dialog[open] form') || document.activeElement?.closest('form') || document;
    const errorEl = form.querySelector(`[data-error-for="${key}"]`);
    const inputEl = form.querySelector(`[name="${key}"]`) || document.getElementById(FIELD_IDS[key] || '');
    if (inputEl) {
      inputEl.classList.add('is-invalid');
      inputEl.classList.remove('is-valid');
      inputEl.setAttribute('aria-invalid', 'true');
    }
    if (errorEl) {
      if (inputEl) {
        errorEl.id = `${inputEl.id}-error`;
        inputEl.setAttribute('aria-errormessage', errorEl.id);
      }
      errorEl.textContent = message;
      errorEl.classList.add('is-visible');
      return true;
    }
    return false;
  }

  function limpiarErrorCampo(key) {
    const form = $('dialog[open] form') || document;
    const errorEl = form.querySelector(`[data-error-for="${key}"]`);
    const inputEl = form.querySelector(`[name="${key}"]`) || document.getElementById(FIELD_IDS[key] || '');
    if (errorEl) {
      errorEl.textContent = '';
      errorEl.classList.remove('is-visible');
    }
    if (inputEl) {
      inputEl.classList.remove('is-invalid');
      inputEl.removeAttribute('aria-invalid');
    }
  }

  /** Mantiene la fecha elegida visible para que el usuario pueda corregirla. */
  function validarDiaHabil(input, key) {
    if (!input || !input.value) return true;
    const motivo = errorFecha(input.value);
    if (!motivo) {
      limpiarErrorCampo(key);
      return true;
    }
    setFieldError(key, motivo);
    return false;
  }

  function focusFirstError() {
    const first = $('dialog[open] .is-invalid:not(:disabled):not([readonly])');
    if (!first) return;
    first.focus({ preventScroll: true });
    first.scrollIntoView({ block: 'center' });
  }

  function showServerErrors(error) {
    const flat = flattenErrors(error.details);
    const keys = Object.keys(flat);
    if (!keys.length) {
      toast('error', 'No se pudo guardar', error.message);
      return;
    }
    let shown = 0;
    keys.forEach((key) => {
      if (setFieldError(key, flat[key])) shown += 1;
    });
    toast('error', 'Revise el formulario', shown ? 'Hay campos con errores de validación.' : error.message);
    focusFirstError();
  }

  function setLoading(button, loading) {
    if (!button) return;
    button.classList.toggle('is-loading', loading);
    button.disabled = loading;
  }

  /* ------------------------------- Carga ---------------------------------- */
  function aplicarCatalogos({ dominios, objetivos, empresas }) {
    state.todosDominios = dominios;
    state.versionContrato = empresas.version_contrato;
    // El catálogo llega en orden alfabético. Agrupar según el orden de las pestañas.
    const orden = dominios.map((d) => d.codigo);
    state.catalogo = objetivos.sort((a, b) =>
      orden.indexOf(a.dominio_codigo) - orden.indexOf(b.dominio_codigo) || a.codigo.localeCompare(b.codigo));
    // Node puede seguir usando el catálogo en memoria después de actualizar los archivos públicos.
    state.empresas = window.catalogoEmpresas.empresasConRuc(empresas.empresas || []);
    state.tiposEmpresa = empresas.tipos || [];
  }

  function aplicarAlcance(audit) {
    const alcance = audit?.objetivos_alcance;
    state.objetivos = alcance ? state.catalogo.filter(o => alcance.includes(o.codigo)) : state.catalogo;
    state.dominios = state.todosDominios.filter(d => state.objetivos.some(o => o.dominio_codigo === d.codigo));
    if (!state.dominios.some(d => d.codigo === state.filters.domainH)) state.filters.domainH = '';
    for (const option of $('#filter-domain-h').options) {
      option.hidden = Boolean(option.value) && !state.dominios.some(d => d.codigo === option.value);
    }
    $('#filter-domain-h').value = state.filters.domainH;
    $('#scope-domains').textContent = `${state.dominios.length} ${state.dominios.length === 1 ? 'dominio' : 'dominios'}`;
    renderDomains();
  }

  async function loadAudits() {
    state.auditorias = await apiFetch('/auditorias');
  }

  function aplicarAuditoria(audit) {
    if (Number(state.audit?.id) !== Number(audit.id)
        || state.audit?.objetivos_alcance?.join() !== audit.objetivos_alcance?.join()) {
      aplicarAlcance(audit);
      resetMatrix();
      state.calendarMonth = null;
    }
    state.audit = audit;
    state.evaluaciones = audit.evaluaciones || [];
    state.cronograma = audit.cronograma || [];
    state.kpis = audit.kpis;
    try { localStorage.setItem('cobit-audit-id', String(audit.id)); } catch (_) { /* preferencia visual */ }
  }

  async function loadAudit(id) {
    if (!id) return null;
    const audit = await apiFetch(`/auditorias/${id}`);
    aplicarAuditoria(audit);
    return audit;
  }

  async function loadHistorial() {
    state.historial = await apiFetch('/historial');
  }

  async function selectAudit(id) {
    try {
      await Promise.all([loadAudit(id), loadAudits()]);
      state.reportType = null;
      state.reportData = null;
      renderAll();
      renderReportPlaceholder();
      switchView(state.view);
    } catch (error) {
      toast('error', 'No se pudo cargar la auditoría', error.message);
    }
  }

  async function refresh({ keepReport = false } = {}) {
    if (!state.audit) { renderAll(); return; }
    const auditId = state.audit.id;
    const reportType = state.reportType;
    await loadAudit(auditId);
    await Promise.all([loadAudits(), loadHistorial()]);
    renderAll();
    if (keepReport && reportType) {
      await renderReport(reportType, true);
    } else {
      state.reportType = null;
      state.reportData = null;
      renderReportPlaceholder();
    }
  }

  /* ------------------------------ Render: shell ---------------------------- */
  function renderHeader() {
    const select = $('#audit-select');
    if (!select) return;
    if (!state.auditorias.length) {
      select.innerHTML = '<option value="">Sin auditorías</option>';
      select.disabled = true;
    } else {
      select.disabled = false;
      select.innerHTML = state.auditorias.map((a) =>
        `<option value="${a.id}">${esc(a.codigo)} · ${esc(a.nombre)}</option>`
      ).join('');
      if (state.audit) select.value = String(state.audit.id);
    }

    const findings = state.evaluaciones.filter((e) => e.hallazgo).length;
    $('#nav-findings').hidden = !findings;
    $('#nav-findings').textContent = findings;
    $('#topbar-finding-indicator').hidden = !state.evaluaciones.some((e) => e.hallazgo && e.hallazgo.estado !== 'Cerrado');
    const badge = $('#audit-state');
    badge.hidden = !state.audit;
    select.title = select.selectedOptions[0]?.textContent || '';
    if (!state.audit) {
      badge.className = 'badge';
      badge.textContent = 'Sin auditoría';
    } else {
      badge.className = `badge ${STATE_BADGE[state.audit.estado] || 'badge'}`;
      badge.textContent = state.audit.estado;
    }
    badge.title = badge.textContent;

    const printBtn = $('#btn-print');
    if (printBtn) printBtn.disabled = !state.reportType || !state.audit;
    const excelBtn = $('#btn-export-excel');
    if (excelBtn) excelBtn.disabled = !state.reportType || !state.audit || state.reportType === 'contrato';
    $('#btn-report-contract').disabled = !state.audit;
    $('#contract-status').textContent = state.audit?.contrato
      ? `Aceptado el ${fmtDateTime(state.audit.contrato.aceptado_en)} · Ver o imprimir`
      : 'Pendiente de formalizar en la ficha de auditoría.';
  }

  function renderPanel() {
    const empty = $('#panel-empty');
    const content = $('#panel-content');
    if (!state.audit) {
      empty.hidden = false;
      content.hidden = true;
      return;
    }
    empty.hidden = true;
    content.hidden = false;

    const audit = state.audit;
    const kpis = state.kpis || { resumen: {}, dominios: [], hallazgos: {}, planes: {} };
    const r = kpis.resumen || {};
    const total = r.total_evaluados || 0;
    const actual = Number(r.promedio_actual || 0);
    const meta = Number(r.promedio_objetivo || 0);
    const cumplimiento = Number(r.cumplimiento_pct || 0);

    $('#hero-periodo').textContent = `${fmtDate(audit.fecha_inicio)} — ${fmtDate(audit.fecha_fin)}`;
    $('#panel-code').textContent = audit.codigo;
    $('#panel-title').textContent = audit.nombre;
    $('#panel-type').textContent = TIPOS[audit.tipo_auditoria || 'integral'].nombre;
    $('#audit-progress').max = state.objetivos.length || 40;
    $('#audit-progress').value = total;
    $('#meta-empresa').textContent = audit.empresa || '—';
    $('#meta-auditor').textContent = audit.auditor_lider;
    $('#meta-area').textContent = audit.area_auditada;
    $('#meta-objetivos').textContent = `${total} de ${state.objetivos.length || 40}`;
    const warning = $('#panel-schedule-warning');
    const programada = cronogramaRegistrado();
    const cerrada = audit.estado === 'Cerrada';
    if (warning) warning.hidden = programada || cerrada;
    const siguiente = $('#panel-next');
    siguiente.hidden = cerrada || total >= state.objetivos.length;
    siguiente.dataset.action = programada ? 'new-eval' : 'new-activity';
    $('span', siguiente).textContent = programada ? 'Registrar evaluación' : 'Agregar primera actividad';

    $('#kpi-madurez').textContent = total ? actual.toFixed(2) : '—';
    $('#kpi-madurez-sub').textContent = total
      ? `Meta promedio ${meta.toFixed(2)} · ${actual >= meta ? 'meta alcanzada' : `${(meta - actual).toFixed(2)} por debajo`}`
      : 'Sin evaluaciones registradas';

    const h = kpis.hallazgos || {};
    $('#kpi-criticos').textContent = h.criticos_abiertos ?? 0;
    $('#kpi-criticos-sub').textContent = h.total
      ?  `${h.abiertos || 0} abiertos de ${h.total} hallazgos`
      : 'Sin hallazgos registrados';

    $('#kpi-cumplimiento').textContent = `${cumplimiento.toFixed(cumplimiento % 1 ? 1 : 0)}%`;
    $('#kpi-cumplimiento-sub').textContent = total
      ? `${r.conformes || 0} conformes de ${total} evaluados`
      : '0 conformes de 0 evaluados';

    const p = kpis.planes || {};
    $('#kpi-planes').textContent = p.total ?? 0;
    $('#kpi-planes-sub').textContent = p.total
      ? `${p.vencidos || 0} vencidos · ${p.proximos || 0} por vencer`
      : 'Sin planes registrados';

    renderDomainBars(kpis.dominios || []);
    renderPriorityGaps();
    renderSeverity(kpis.hallazgos || {});
    renderPlanSummary(kpis.planes || {});
  }

  function renderDomainBars(dominios) {
    const host = $('#domain-bars');
    if (!host) return;
    host.innerHTML = dominios.map((d) => {
      const tiene = d.evaluados > 0;
      const actual = Number(d.actual || 0);
      const objetivo = Number(d.objetivo || 0);
      const width = tiene ? clamp((actual / 5) * 100, 0, 100) : 0;
      const target = clamp((objetivo / 5) * 100, 0, 100);
      let cls = '';
      if (tiene && actual < 2) cls = 'is-low';
      else if (tiene && actual < objetivo) cls = 'is-mid';
      const estado = !tiene ? 'Sin evaluar' : actual >= objetivo ? 'Meta alcanzada' : `${(objetivo - actual).toFixed(2)} de brecha`;
      return `
        <div class="domain-row">
          <div class="domain-row-head">
            <div class="domain-name">
              <span class="domain-code">${esc(d.codigo)}</span>
              <span title="${esc(d.nombre)}">${esc(d.nombre)}</span>
            </div>
            <span class="domain-score">${tiene ? `${actual.toFixed(2)} / 5.00` : '— / 5.00'}</span>
          </div>
          <div class="track" role="img" aria-label="${esc(d.codigo)}: capacidad ${tiene ? actual.toFixed(2) : 'sin evaluar'} de 5, meta ${objetivo.toFixed(2)}">
            <div class="track-fill ${cls}" style="width:${width}%"></div>
            ${tiene ? `<span class="track-target" style="left:${target}%" title="Meta ${objetivo.toFixed(2)}"></span>` : ''}
          </div>
          <div class="domain-meta">
            <span>${esc(estado)}</span>
            <span>${d.evaluados} ${d.evaluados === 1 ? 'objetivo' : 'objetivos'} · ${Number(d.cumplimiento_pct || 0).toFixed(0)}% conforme</span>
          </div>
        </div>`;
    }).join('');
  }

  function renderPriorityGaps() {
    const host = $('#priority-gaps');
    const count = $('#gaps-count');
    if (!host) return;
    const gaps = state.evaluaciones
      .filter((e) => e.brecha > 0)
      .sort((a, b) => b.brecha - a.brecha || (SEV_ORDER.indexOf(a.hallazgo?.severidad) - SEV_ORDER.indexOf(b.hallazgo?.severidad)))
      .slice(0, 4);
    const total = state.evaluaciones.filter((e) => e.brecha > 0).length;
    count.textContent = total === 1 ? '1 brecha' : `${total} brechas`;
    count.classList.toggle('badge-danger', total > 0);

    if (!gaps.length) {
      host.innerHTML = '<div class="empty-inline"><p>No hay brechas positivas registradas.</p></div>';
      return;
    }
    host.innerHTML = gaps.map((e) => `
      <button type="button" class="gap-item" data-open-objective="${esc(e.objetivo_codigo)}">
        <span class="gap-item-head">
          <span class="gap-code">${esc(e.objetivo_codigo)} · ${esc(e.hallazgo?.severidad || 'Sin hallazgo')}</span>
          <span class="gap-sev" style="color:${SEV_COLOR[e.hallazgo?.severidad] || 'var(--muted)'}">Brecha ${e.brecha}</span>
        </span>
        <p>${esc(e.hallazgo?.titulo || e.objetivo_nombre)}</p>
        <span class="gap-meta">
          <span>${esc(e.objetivo_nombre)}</span>
          <span>${e.nivel_actual} → ${e.nivel_objetivo}</span>
        </span>
      </button>`).join('');
  }

  function renderSeverity(h) {
    const donut = $('#severity-donut');
    const legend = $('#severity-legend');
    const totalEl = $('#donut-total');
    if (!donut || !legend) return;
    const counts = { 'Crítico': h.criticos || 0, Alto: h.altos || 0, Medio: h.medios || 0, Bajo: h.bajos || 0 };
    const total = Object.values(counts).reduce((s, n) => s + n, 0);
    totalEl.textContent = total;
    let cursor = 0;
    const stops = [];
    SEV_ORDER.forEach((sev) => {
      const n = counts[sev];
      if (!n) return;
      const deg = (n / total) * 360;
      stops.push(`${SEV_COLOR[sev]} ${cursor.toFixed(2)}deg ${(cursor + deg).toFixed(2)}deg`);
      cursor += deg;
    });
    donut.style.background = total
      ? `conic-gradient(${stops.join(', ')})`
      : 'conic-gradient(var(--surface-3) 0deg 360deg)';
    donut.setAttribute('aria-label', total
      ? `Hallazgos: ${SEV_ORDER.map((s) => `${s} ${counts[s]}`).join(', ')}`
      : 'Sin hallazgos registrados');

    legend.innerHTML = SEV_ORDER.map((sev) => `
      <li>
        <span><span class="dot" style="background:${SEV_COLOR[sev]}"></span>${esc(sev)}</span>
        <strong>${counts[sev]}</strong>
      </li>`).join('');
  }

  function renderPlanSummary(p) {
    $('#plan-vencidos').textContent = p.vencidos || 0;
    $('#plan-proximos').textContent = p.proximos || 0;
    $('#plan-completados').textContent = p.completados || 0;
    const avance = Number(p.avance_promedio || 0);
    const progreso = clamp(avance, 0, 100);
    const barra = $('#plan-progress-bar');
    barra.style.width = `${progreso}%`;
    barra.parentElement.setAttribute('aria-valuenow', String(progreso));
    $('#plan-progress-label').textContent = `${avance.toFixed(0)}% de avance promedio`;
  }

  /* ------------------------------ Render: matriz --------------------------- */
  const MATRIX_PAGE_SIZE = 8;

  function resetMatrix(domain = '') {
    Object.assign(state.filters, { domain, status: '', q: '' });
    $('#filter-status').value = '';
    $('#search-matrix').value = '';
    state.selectedCode = null;
    state.matrixPage = 0;
  }

  function renderDomains() {
    const domains = state.dominios.map((d) => ({
      ...d, count: state.objetivos.filter((o) => o.dominio_codigo === d.codigo).length,
    }));
    const total = state.objetivos.length;
    $('#nav-objectives').textContent = total || '';
    $('#catalog-count').textContent = `${total} objetivos`;
    $('#catalog-domains').innerHTML = domains.map((d) => `
      <button type="button" data-open-domain="${esc(d.codigo)}">
        <span class="domain-code">${esc(d.codigo)}</span>
        <span>${esc(d.nombre)}</span><span class="mono">${d.count}</span>${icon('next')}
      </button>`).join('');
    $('#domain-tabs').innerHTML = [{ codigo: '', count: total }, ...domains].map((d) => `
      <button type="button" class="domain-tab nav-link" data-domain="${esc(d.codigo)}"
        aria-pressed="false" title="${esc(d.nombre || 'Todos los dominios')}">${esc(d.codigo || 'Todos')} (${d.count})</button>`).join('');
  }

  function objectiveStatus(e) {
    if (!e) return '<span class="badge">Sin evaluar</span>';
    if (e.brecha < 0) return '<span class="badge badge-danger">Revisar niveles</span>';
    if (e.brecha === 0) return '<span class="badge badge-success">Conforme</span>';
    const critical = e.hallazgo?.severidad === 'Crítico' && e.hallazgo.estado !== 'Cerrado';
    return critical ? '<span class="badge badge-danger">Crítico</span>' : '<span class="badge badge-warning">Con brecha</span>';
  }

  function renderMatrix() {
    const { domain, status, q } = state.filters;
    const evaluaciones = new Map(state.evaluaciones.map((e) => [e.objetivo_codigo, e]));
    const query = normalizar(q.trim());
    const rows = state.objetivos.filter((o) => {
      const e = evaluaciones.get(o.codigo);
      if (domain && o.dominio_codigo !== domain) return false;
      if (status === 'pendiente' && e) return false;
      if (status === 'evaluado' && !e) return false;
      if (status === 'brecha' && !(e?.brecha > 0)) return false;
      if (status === 'conforme' && e?.brecha !== 0) return false;
      if (status === 'hallazgo' && !e?.hallazgo) return false;
      return !query || [o.codigo, o.nombre, e?.hallazgo?.titulo, e?.hallazgo?.descripcion]
        .some((value) => value && normalizar(value).includes(query));
    });
    $$('.domain-tab').forEach((btn) => {
      const activo = btn.dataset.domain === domain;
      btn.classList.toggle('active', activo);
      btn.setAttribute('aria-pressed', String(activo));
    });
    const pages = Math.ceil(rows.length / MATRIX_PAGE_SIZE);
    const selected = rows.findIndex((o) => o.codigo === state.selectedCode);
    state.matrixPage = selected >= 0 ? Math.floor(selected / MATRIX_PAGE_SIZE)
      : clamp(state.matrixPage, 0, Math.max(0, pages - 1));
    const start = state.matrixPage * MATRIX_PAGE_SIZE;
    const visible = rows.slice(start, start + MATRIX_PAGE_SIZE);
    const current = rows[selected] || visible[0];
    state.selectedCode = current?.codigo || null;
    $('#matrix-progress').textContent = state.audit
      ? `${evaluaciones.size} de ${state.objetivos.length} evaluados` : 'Catálogo COBIT 2019';
    $('#matrix-count').textContent = rows.length ? `${start + 1}–${start + visible.length} de ${rows.length} objetivos` : 'Sin resultados';
    $('#matrix-page').textContent = `${state.matrixPage + 1} / ${pages}`;
    $('.page-controls').hidden = pages < 2;
    $('#matrix-prev').disabled = !state.matrixPage;
    $('#matrix-next').disabled = state.matrixPage + 1 >= pages;
    $('#matrix-empty').hidden = !!current;
    $('#matrix-body').innerHTML = visible.map((o) => {
      const e = evaluaciones.get(o.codigo);
      return `
        <tr class="matrix-row" data-code="${esc(o.codigo)}">
          <td><button class="matrix-code" type="button" aria-controls="matrix-detail"
            aria-label="Ver ${esc(o.codigo)} · ${esc(o.nombre)}">${esc(o.codigo)}</button></td>
          <td><span class="domain-code">${esc(o.dominio_codigo)}</span></td>
          <td>${esc(o.nombre)}</td>
          <td class="matrix-level mono">${e ? `${e.nivel_actual} / 5` : '—'}</td>
          <td>${objectiveStatus(e)}</td>
        </tr>`;
    }).join('');
    showObjective(current);
  }

  function showObjective(o) {
    const inspector = $('#matrix-detail');
    inspector.hidden = !o;
    if (!o) { inspector.replaceChildren(); return; }
    state.selectedCode = o.codigo;
    $$('.matrix-row').forEach((row) => {
      const active = row.dataset.code === o.codigo;
      row.classList.toggle('is-selected', active);
      $('.matrix-code', row).setAttribute('aria-pressed', String(active));
    });
    const domain = state.dominios.find((d) => d.codigo === o.dominio_codigo);
    const e = state.evaluaciones.find((ev) => ev.objetivo_codigo === o.codigo);
    const h = e?.hallazgo;
    const meta = e?.nivel_objetivo ?? o.nivel_objetivo_defecto;
    let action;
    if (!state.audit) {
      action = '<button type="button" class="btn btn-primary" data-action="new-audit">Crear auditoría</button>';
    } else if (state.audit.estado === 'Cerrada') {
      action = '<span class="muted">Auditoría cerrada · Solo lectura</span>';
    } else if (e) {
      action = `<button type="button" class="btn btn-outline-danger btn-icon" data-del-eval="${e.id}" title="Eliminar evaluación" aria-label="Eliminar evaluación ${esc(o.codigo)}">${icon('trash')}</button>
        <button type="button" class="btn btn-primary" data-edit-eval="${e.id}">${icon('edit')}Editar evaluación</button>`;
    } else if (!cronogramaRegistrado()) {
      action = '<button type="button" class="btn btn-primary" data-view-link="cronograma">Registrar cronograma</button>';
    } else {
      action = `<button type="button" class="btn btn-primary" data-action="new-eval" data-objective="${esc(o.codigo)}">${icon('plus')}Evaluar objetivo</button>`;
    }
    inspector.innerHTML = `
      <button type="button" class="back-to-matrix link-btn">${icon('prev')}Volver a los objetivos</button>
      <header>
        <div class="inspector-meta"><span class="mono">${esc(o.codigo)} · ${esc(domain?.tipo)}</span>${objectiveStatus(e)}</div>
        <h3>${esc(o.nombre)}</h3>
        <p>${esc(o.descripcion)}</p>
      </header>
      <div class="levels">
        <div><span>Actual</span><strong>${e?.nivel_actual ?? '—'}</strong></div>
        <div><span>${e ? 'Meta' : 'Meta sugerida'}</span><strong>${meta}</strong></div>
        <div><span>Brecha</span><strong class="${e ? (e.brecha > 0 ? 'danger' : 'success') : ''}">${e ? Math.max(e.brecha, 0) : '—'}</strong></div>
      </div>
      <div class="level-scale">
        <span>${e ? 'Nivel de capacidad' : 'Nivel objetivo sugerido'}</span>
        <strong>${esc(capacityLabel(e?.nivel_actual ?? meta))}</strong>
        <div aria-hidden="true">${[1, 2, 3, 4, 5].map((n) => `<i class="${n <= (e?.nivel_actual ?? meta) ? 'filled' : ''}"></i>`).join('')}</div>
      </div>
      ${state.audit ? `<div class="inspector-person">${icon('user')}<div><span>Auditor líder</span><strong>${esc(state.audit.auditor_lider)}</strong></div></div>` : ''}
      ${e ? `<div class="objective-evidence">
        <h4>Evidencia</h4><p>${esc(e.evidencia)}</p>
        ${e.evidencia_enlace ? linkOrDash(e.evidencia_enlace) : ''}
        ${e.evidencia_archivo ? fileOrDash(e.evidencia_archivo, e.evidencia_archivo_nombre) : ''}
        <details><summary>Justificación</summary><p>${esc(e.justificacion)}</p></details>
      </div>` : `<p class="objective-note">${!state.audit ? 'Cree una auditoría para evaluar este objetivo.' : state.audit.estado === 'Cerrada' ? 'Este objetivo no se evaluó durante la auditoría.' : !cronogramaRegistrado() ? 'Agregue una actividad al cronograma antes de evaluar.' : 'Al evaluar, podrá ajustar la meta y adjuntar la evidencia.'}</p>`}
      ${h ? `<div class="objective-finding"><div>Hallazgo ${sevBadge(h.severidad, h.estado)}</div><p>${esc(h.titulo)}</p></div>` : ''}
      <footer>${action}</footer>`;
  }

  function focusStackedDetail() {
    if (!$('.back-to-matrix')?.offsetWidth) return;
    $('#matrix-detail').focus({ preventScroll: true });
    $('#matrix-detail').scrollIntoView({ block: 'start' });
  }

  function bindMatrix() {
    $('#domain-tabs').addEventListener('click', (event) => {
      const button = event.target.closest('[data-domain]');
      if (!button) return;
      state.filters.domain = button.dataset.domain;
      state.selectedCode = null;
      state.matrixPage = 0;
      renderMatrix();
    });
    for (const [id, type, key] of [['filter-status', 'change', 'status'], ['search-matrix', 'input', 'q']]) {
      $('#' + id).addEventListener(type, (event) => {
        state.filters[key] = event.target.value;
        state.selectedCode = null;
        state.matrixPage = 0;
        renderMatrix();
      });
    }
    $('#matrix-reset').addEventListener('click', () => {
      resetMatrix();
      renderMatrix();
      $('#search-matrix').focus();
    });
    for (const button of [$('#matrix-prev'), $('#matrix-next')]) {
      button.addEventListener('click', () => {
        state.matrixPage += button.id === 'matrix-prev' ? -1 : 1;
        state.selectedCode = null;
        renderMatrix();
        if ($('.matrix-heading').getBoundingClientRect().top < $('.topbar').offsetHeight) {
          $('.matrix-heading').scrollIntoView({ block: 'start' });
        }
      });
    }
    $('#matrix-body').addEventListener('click', (event) => {
      const row = event.target.closest('[data-code]');
      if (!row) return;
      showObjective(state.objetivos.find((o) => o.codigo === row.dataset.code));
      focusStackedDetail();
    });
    $('#matrix-detail').addEventListener('click', (event) => {
      if (event.target.closest('.back-to-matrix')) {
        const selected = $('.is-selected .matrix-code');
        selected.focus({ preventScroll: true });
        selected.scrollIntoView({ block: 'center' });
      }
    });
  }

  function sevBadge(severidad, estado) {
    const cls = severidad === 'Crítico' || severidad === 'Alto'
      ? 'badge-danger'
      : severidad === 'Medio' ? 'badge-warning' : 'badge-success';
    const estadoTxt = estado && estado !== 'Abierto' ? ` · ${estado}` : '';
    return `<span class="badge ${cls}"><span class="sev-dot sev-${esc(severidad)}"></span>${esc(severidad)}${esc(estadoTxt)}</span>`;
  }

  function linkOrDash(url) {
    if (!url) return '—';
    return `<a class="evidence-link" href="${esc(url)}" target="_blank" rel="noopener">${icon('doc')}<span>Abrir enlace</span></a>`;
  }

  function fileOrDash(url, nombre) {
    if (!url) return '—';
    return `<a class="evidence-link" href="${esc(url)}" target="_blank" rel="noopener">${icon('doc')}<span>${esc(nombre || 'Archivo adjunto')}</span></a>`;
  }

  /* ---------------------------- Render: hallazgos ------------------------- */
  function filteredFindings() {
    const f = state.filters;
    const q = f.qH.trim().toLowerCase();
    return state.evaluaciones.filter((e) => {
      if (!e.hallazgo) return false;
      if (f.sev && e.hallazgo.severidad !== f.sev) return false;
      if (f.domainH && e.dominio_codigo !== f.domainH) return false;
      if (q) {
        const hay = [e.hallazgo.codigo, e.hallazgo.titulo, e.hallazgo.descripcion, e.objetivo_codigo]
          .some((value) => String(value).toLowerCase().includes(q));
        if (!hay) return false;
      }
      return true;
    });
  }

  function renderFindings() {
    const host = $('#findings-list');
    const empty = $('#findings-empty');
    if (!host) return;
    const rows = filteredFindings();
    $('#findings-count').textContent = `${rows.length} hallazgo${rows.length === 1 ? '' : 's'}`;
    if (!rows.length) {
      host.innerHTML = '';
      empty.hidden = false;
      return;
    }
    empty.hidden = true;

    host.innerHTML = rows.map((e) => {
      const h = e.hallazgo;
      const plan = h.plan;
      const late = plan && plan.estado !== 'Completado' && plan.fecha_cierre < todayISO();
      return `
        <article class="finding" data-sev="${esc(h.severidad)}" data-finding="${e.id}">
          <button type="button" class="finding-head" data-toggle-finding aria-expanded="false">
            <div class="finding-title-wrap">
              <span class="finding-code">${esc(h.codigo)} · ${esc(e.objetivo_codigo)}</span>
              <span class="finding-title">${esc(h.titulo)}</span>
              <span class="finding-sub">${esc(e.objetivo_nombre)} · ${esc(e.dominio_codigo)} · evidencia del ${fmtDate(h.fecha_deteccion)}</span>
            </div>
            <div class="finding-badges">
              ${sevBadge(h.severidad, h.estado)}
              <span class="badge ${late ? 'badge-danger' : 'badge-info'}">${late ? 'Plan vencido' : 'Plan ' + esc(plan?.estado || '—')}</span>
              ${icon('next', 'icon finding-chevron')}
            </div>
          </button>
          <div class="finding-body">
            <div class="finding-grid">
              <div class="finding-block">
                <h4>Descripción</h4>
                <p>${esc(h.descripcion)}</p>
              </div>
              <div class="finding-block">
                <h4>Evidencia</h4>
                <p>${esc(h.evidencia)}</p>
                <dl>
                  <dt>Enlace</dt><dd>${linkOrDash(h.evidencia_enlace)}</dd>
                  <dt>Archivo</dt><dd>${fileOrDash(h.evidencia_archivo, h.evidencia_archivo_nombre)}</dd>
                  <dt>Impacto</dt><dd>${esc(h.impacto)}</dd>
                  <dt>Probabilidad</dt><dd>${esc(h.probabilidad)}</dd>
                  <dt>Severidad</dt><dd>${esc(h.severidad)}</dd>
                  <dt>Objetivo</dt><dd>${e.nivel_actual} → ${e.nivel_objetivo} (brecha ${e.brecha})</dd>
                </dl>
              </div>
            </div>
            <div class="finding-grid">
              <div class="finding-block">
                <h4>Recomendación</h4>
                <p>${esc(h.recomendacion?.descripcion || '—')}</p>
                <dl>
                  <dt>Responsable</dt><dd>${esc(h.recomendacion?.responsable || '—')}</dd>
                  <dt>Compromiso</dt><dd>${fmtDate(h.recomendacion?.fecha_compromiso)}</dd>
                </dl>
              </div>
              <div class="finding-block finding-plan">
                <h4>Plan de acción</h4>
                <p>${esc(plan?.descripcion || '—')}</p>
                <div class="progress"><div class="progress-bar" style="width:${clamp(Number(plan?.avance || 0), 0, 100)}%"></div></div>
                <div class="plan-line">
                  <span>${esc(plan?.responsable || '—')}</span>
                  <span class="mono">${Number(plan?.avance || 0)}% · ${fmtDate(plan?.fecha_inicio)} → ${fmtDate(plan?.fecha_cierre)}</span>
                </div>
                <div class="plan-line">
                  <span class="badge ${plan?.estado === 'Completado' ? 'badge-success' : late ? 'badge-danger' : 'badge-info'}">${esc(plan?.estado || '—')}</span>
                  <span class="muted">${late ? 'Fecha de cierre vencida' : 'Cierre ' + fmtDate(plan?.fecha_cierre)}</span>
                </div>
              </div>
            </div>
            <div class="finding-actions">
              <button type="button" class="btn btn-outline-secondary btn-sm" data-edit-eval="${e.id}">${icon('edit')}<span>Editar evaluación</span></button>
              ${plan ? `<button type="button" class="btn btn-outline-secondary btn-sm" data-plan-id="${plan.id}" data-plan-eval="${e.id}">${icon('clock')}<span>Actualizar avance</span></button>` : ''}
              <button type="button" class="btn btn-outline-danger btn-sm" data-del-finding="${h.id}">${icon('trash')}<span>Eliminar hallazgo</span></button>
            </div>
          </div>
        </article>`;
    }).join('');
  }

  /* --------------------------- Render: cronograma ------------------------- */
  function phaseSlug(fase) {
    return String(fase || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  function monthLabel(year, month) {
    return new Date(Date.UTC(year, month, 1))
      .toLocaleDateString('es-EC', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }

  const fechaCorta = new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  function fechaMes(iso) {
    return fechaCorta.format(new Date(iso + 'T00:00:00Z')).replace('.', '');
  }

  function listaDescansos(descansos) {
    return descansos.map(({ inicio, fin, nombre, total, retorno, especiales }) => {
      const cruzaAnio = inicio.slice(0, 4) !== retorno.slice(0, 4);
      const mostrar = iso => cruzaAnio ? fmtDate(iso) : fechaMes(iso);
      const periodo = inicio === fin ? mostrar(inicio) : `${mostrar(inicio)} – ${mostrar(fin)}`;
      const extra = especiales.length ? ` · Por decreto el ${especiales.map(fechaMes).join(' y el ')}` : '';
      return `<li><strong>${esc(nombre)}</strong>
        <span>${periodo} · ${total} ${total === 1 ? 'día' : 'días'} de descanso${extra}</span>
        <span>Regreso el ${mostrar(retorno)}</span></li>`;
    }).join('');
  }

  function listaCelebraciones(fiestas) {
    return fiestas.map(([iso, nombre]) => {
      const jornada = feriado(iso) ? 'Feriado' : esFinDeSemana(iso) ? 'Fin de semana' : 'Día laborable';
      return `<li><strong>${esc(nombre)}</strong><span>${fechaMes(iso)} · ${jornada}</span></li>`;
    }).join('');
  }

  function resumenFechas(year, mes = '') {
    const descansos = descansosDelAnio(year).filter(d => !mes || (d.inicio.slice(0, 7) <= mes && d.fin.slice(0, 7) >= mes));
    const fiestas = celebracionesDelAnio(year).filter(([iso]) => iso.startsWith(mes));
    if (!descansos.length && !fiestas.length) return '';
    return `<div class="cal-holidays">
      ${descansos.length ? `<div><h5>Feriados y descansos</h5><ul>${listaDescansos(descansos)}</ul></div>` : ''}
      ${fiestas.length ? `<div class="cal-observances"><h5>Celebraciones y conmemoraciones</h5><ul>${listaCelebraciones(fiestas)}</ul></div>` : ''}
    </div>`;
  }

  function renderAnuario(year) {
    const selector = $('#cal-year');
    if (![...selector.options].some(o => Number(o.value) === year)) selector.add(new Option(year, year));
    selector.value = String(year);
    $('#cal-year-list').innerHTML = resumenFechas(year);
    $('#cal-projection').hidden = year >= 2025 && year <= 2030;
  }

  function renderCalendar(actividades, audit) {
    const host = $('#schedule-calendar');
    const hoy = todayISO();
    const start = dateOnly(audit?.fecha_inicio) || '2025-01-01';
    const end = dateOnly(audit?.fecha_fin) || '2030-12-31';
    const inicio = start.slice(0, 7);
    const fin = end.slice(0, 7);
    const mesActual = hoy.slice(0, 7);
    const mes = state.calendarMonth || mesActual;
    state.calendarMonth = mes < inicio ? inicio : mes > fin ? fin : mes;
    const [yy, mm] = state.calendarMonth.split('-').map(Number);
    const descansos = descansosDelAnio(yy);
    renderAnuario(yy);
    $('#cal-nav').hidden = false;
    const label = monthLabel(yy, mm - 1);
    $('#cal-title').textContent = label.charAt(0).toUpperCase() + label.slice(1);
    $('#cal-prev').disabled = state.calendarMonth === inicio;
    $('#cal-next').disabled = state.calendarMonth === fin;
    $('#cal-today').hidden = hoy < start || hoy > end;
    $('#cal-today').disabled = state.calendarMonth === mesActual;
    const weekdays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
    const first = new Date(Date.UTC(yy, mm - 1, 1));
    const offset = (first.getUTCDay() + 6) % 7;
    const totalDias = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    const cells = [];
    for (let i = 0; i < offset; i += 1) cells.push('<div class="cal-cell is-empty" aria-hidden="true"></div>');
    for (let day = 1; day <= totalDias; day += 1) {
      const iso = `${yy}-${String(mm).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const finde = esFinDeSemana(iso);
      const festivo = feriado(iso);
      const fiesta = celebracion(iso);
      const descanso = descansos.find(d => d.inicio <= iso && iso <= d.fin);
      const detalle = [festivo || (descanso && descanso.nombre), fiesta,
        descanso && `Regreso el ${fechaMes(descanso.retorno)}`].filter(Boolean).join(' · ');
      const fuera = iso < start || iso > end;
      const eventos = festivo || finde || fuera ? [] : actividades.filter((a) =>
        dateOnly(a.fecha_inicio) <= iso && iso <= dateOnly(a.fecha_fin));
      const chips = eventos.map((a) => `
        <span class="cal-chip fase-${phaseSlug(a.fase)}" title="${esc(a.actividad)} (${esc(a.estado)} · ${a.avance}%)">${esc(a.actividad)}</span>
      `).join('');

      const cls = ['cal-cell',
        festivo ? 'is-holiday' : finde ? 'is-weekend' : '',
        descanso && finde ? 'is-break' : '',
        fiesta ? 'has-celebration' : '',
        fuera ? 'is-outside' : '',
        iso === hoy ? 'is-today' : ''].filter(Boolean).join(' ');
      cells.push(`
        <div class="${cls}" data-date="${iso}"${detalle ? ` title="${esc(detalle)}"` : ''}>
          <span class="cal-day">${day}</span>
          ${festivo ? `<span class="cal-holiday-tag">${esc(festivo)}</span>` :
            finde ? `<span class="cal-weekend-tag">${descanso ? 'Descanso' : 'Fin de semana'}</span>` : ''}
          ${fiesta ? `<span class="cal-celebration">${esc(fiesta)}</span>` : ''}
          ${chips}
        </div>`);
    }
    host.innerHTML = `
      <div class="cal-grid cal-head">${weekdays.map((w) => `<span>${w}</span>`).join('')}</div>
      <div class="cal-grid">${cells.join('')}</div>
      ${resumenFechas(yy, state.calendarMonth)}`;
  }

  // En pantallas estrechas los encabezados acompañan a cada valor de la fila.
  function labelTableCells(body) {
    const labels = Array.from(body.closest('table').tHead.rows[0].cells, (th) => th.textContent);
    for (const row of body.rows) {
      for (const cell of row.cells) cell.dataset.label = labels[cell.cellIndex];
    }
  }

  function renderCronograma() {
    const host = $('#schedule-timeline');
    const body = $('#schedule-list');
    const empty = $('#schedule-empty');
    const requiredNote = $('#schedule-required');
    $('#schedule-next').hidden = !state.audit || state.audit.estado === 'Cerrada'
      || !cronogramaRegistrado() || state.evaluaciones.length > 0;
    if (!host || !body) return;

    const audit = state.audit;
    const periodo = $('#schedule-period');
    if (!audit) {
      periodo.textContent = 'Cree o seleccione una auditoría para agregar actividades.';
      host.innerHTML = '<div class="timeline-empty">Seleccione una auditoría para ver su cronograma.</div>';
      body.innerHTML = '';
      empty.hidden = false;
      renderCalendar([], null);
      if (requiredNote) requiredNote.hidden = true;
      return;
    }
    periodo.textContent = `Periodo de auditoría: ${fmtDate(audit.fecha_inicio)} — ${fmtDate(audit.fecha_fin)}`;

    const actividades = [...(state.cronograma || [])].sort((a, b) => (a.orden - b.orden) || String(a.fecha_inicio).localeCompare(String(b.fecha_inicio)));
    if (requiredNote) requiredNote.hidden = actividades.length > 0;
    renderCalendar(actividades, audit);

    if (!actividades.length) {
      host.innerHTML = '<div class="timeline-empty">El cronograma está vacío.</div>';
      body.innerHTML = '';
      empty.hidden = false;
      return;
    }
    empty.hidden = true;

    const start = dateOnly(audit.fecha_inicio);
    const end = dateOnly(audit.fecha_fin);
    const totalDias = Math.max(1, daysBetween(start, end));
    const hoy = todayISO();
    const todayPct = (hoy >= start && hoy <= end) ? clamp((daysBetween(start, hoy) / totalDias) * 100, 0, 100) : null;

    host.innerHTML = actividades.map((a) => {
      const ini = dateOnly(a.fecha_inicio);
      const fin = dateOnly(a.fecha_fin);
      const left = clamp((daysBetween(start, ini) / totalDias) * 100, 0, 100);
      const right = clamp((daysBetween(start, fin) / totalDias) * 100, 0, 100);
      const width = Math.max(1.2, right - left);
      const late = a.estado !== 'Completada' && fin < hoy;
      return `
        <div class="timeline-row">
          <div class="timeline-label">
            <strong title="${esc(a.actividad)}">${esc(a.actividad)}</strong>
            <span>${esc(a.fase)} · ${esc(a.responsable)} · ${a.avance}%</span>
          </div>
          <div class="timeline-track">
            ${todayPct === null ? '' : `<span class="timeline-today" style="left:${todayPct}%"></span>`}
            <span class="timeline-bar fase-${phaseSlug(a.fase)}${late ? ' is-late' : ''}" style="left:${left}%;width:${width}%" title="${esc(a.actividad)}: ${fmtDate(ini)} → ${fmtDate(fin)} (${a.avance}%)">${a.avance}%</span>
          </div>
        </div>`;
    }).join('') + `
      <div class="timeline-scale">
        <span>${fmtDate(start)}</span><span>${fmtDate(end)}</span>
      </div>`;

    body.innerHTML = actividades.map((a) => `
      <tr>
        <td class="mono">${a.orden}</td>
        <td><span class="badge badge-info">${esc(a.fase)}</span></td>
        <td>${esc(a.actividad)}</td>
        <td>${esc(a.responsable)}</td>
        <td class="mono">${fmtDate(a.fecha_inicio)}</td>
        <td class="mono">${fmtDate(a.fecha_fin)}</td>
        <td><span class="badge ${a.estado === 'Completada' ? 'badge-success' : a.estado === 'En curso' ? 'badge-accent' : 'badge-warning'}">${esc(a.estado)}</span></td>
        <td>
          <span class="cap-cell">
            <span class="cap-num">${a.avance}%</span>
            <span class="cap-bar"><span style="width:${clamp(Number(a.avance || 0), 0, 100)}%"></span></span>
          </span>
        </td>
        <td class="actions-col">
          <span class="row-actions">
            <button type="button" class="btn btn-outline-secondary icon-btn" data-edit-activity="${a.id}" title="Editar actividad" aria-label="Editar actividad">${icon('edit')}</button>
            <button type="button" class="btn btn-outline-danger icon-btn" data-del-activity="${a.id}" title="Eliminar actividad" aria-label="Eliminar actividad">${icon('trash')}</button>
          </span>
        </td>
      </tr>`).join('');
    labelTableCells(body);
  }

  /* ---------------------------- Render: auditorías ------------------------ */
  function renderAudits() {
    const body = $('#audits-body');
    const empty = $('#audits-empty');
    if (!body) return;
    if (!state.auditorias.length) {
      body.innerHTML = '';
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    body.innerHTML = state.auditorias.map((a) => {
      const activa = state.audit && Number(state.audit.id) === Number(a.id);
      return `
        <tr${activa ? ' style="background:var(--surface-2)"' : ''}>
          <td><span class="obj-code">${esc(a.codigo)}</span>${activa ? ' <span class="badge badge-accent">Activa</span>' : ''}</td>
          <td><span class="audit-name">${esc(a.nombre)}</span><span class="obj-name" title="${esc(a.alcance)}">${esc(a.empresa)} · ${esc(TIPOS[a.tipo_auditoria || 'integral'].nombre)}</span></td>
          <td><span class="badge badge-info">${esc(a.empresa_tipo)}</span></td>
          <td>${esc(a.auditor_lider)}<span class="obj-name">C.I. ${esc(a.auditor_cedula)}</span></td>
          <td class="mono">${fmtDate(a.fecha_inicio)} → ${fmtDate(a.fecha_fin)}</td>
          <td><span class="badge ${STATE_BADGE[a.estado] || 'badge'}">${esc(a.estado)}</span></td>
          <td class="num">${a.total_evaluados ?? 0}</td>
          <td class="num">${Number(a.promedio_actual || 0).toFixed(2)}</td>
          <td class="num ${Number(a.criticos_abiertos) > 0 ? 'gap-neg' : 'gap-zero'}">${a.criticos_abiertos ?? 0}</td>
          <td class="actions-col">
            <span class="row-actions">
              <button type="button" class="btn btn-outline-secondary icon-btn" data-open-audit="${a.id}" title="Abrir auditoría" aria-label="Abrir auditoría">${icon('arrow')}</button>
              <button type="button" class="btn btn-outline-secondary icon-btn" data-edit-audit="${a.id}" title="Editar auditoría" aria-label="Editar auditoría">${icon('edit')}</button>
              <button type="button" class="btn btn-outline-danger icon-btn" data-del-audit="${a.id}" title="Eliminar auditoría" aria-label="Eliminar auditoría">${icon('trash')}</button>
            </span>
          </td>
        </tr>`;
    }).join('');
    labelTableCells(body);
  }

  /* ---------------------------- Render: historial ------------------------- */
  async function cargarEliminados() {
    const refresh = $('#btn-refresh-deleted');
    if (refresh.disabled) return;
    refresh.disabled = true;
    $('#deleted-table').hidden = true;
    $('#deleted-empty').hidden = false;
    $('#deleted-empty').textContent = 'Consultando registros…';
    $('#deleted-count').textContent = '';
    state.eliminados = null;
    $('#deleted-partial').hidden = true;
    try {
      const { registros, parcial } = await window.consultarEliminados(apiFetch);
      state.eliminados = registros;
      $('#deleted-partial').hidden = !parcial;
      renderEliminados();
    } catch (error) {
      $('#deleted-empty').textContent = 'No se pudo cargar la lista. Pulse Actualizar para volver a intentarlo.';
      toast('error', 'Error al consultar eliminados', error.message);
    } finally {
      refresh.disabled = false;
    }
  }

  function renderEliminados() {
    if (!state.eliminados) return;
    const tipo = $('#deleted-type').value;
    const buscar = normalizar($('#deleted-search').value.trim());
    const lista = state.eliminados.filter((r) =>
      (!tipo || tipo === r.entidad) &&
      normalizar([r.nombre, r.auditoria_codigo, r.auditoria_nombre, r.actor_nombre].join(' ')).includes(buscar));
    $('#deleted-count').textContent = `${lista.length} ${lista.length === 1 ? 'registro' : 'registros'}`;
    $('#deleted-empty').hidden = lista.length > 0;
    $('#deleted-empty').textContent = state.eliminados.length
      ? 'No hay coincidencias con los filtros elegidos.' : 'No hay registros eliminados.';
    $('#deleted-table').hidden = !lista.length;
    const body = $('#deleted-body');
    body.innerHTML = lista.map((r) => `
      <tr>
        <td>${fmtDateTimeFull(r.fecha_hora).replace(', ', '<br>')}</td>
        <td><span class="obj-code" title="${esc(r.auditoria_nombre)}">${esc(r.auditoria_codigo)}</span></td>
        <td><span class="badge badge-info">${r.entidad === 'Cronograma' ? 'Actividad' : esc(r.entidad)}</span></td>
        <td>${esc(r.nombre)}${r.con_hallazgo ? '<small class="muted">Incluye el hallazgo y su plan de acción</small>' : ''}</td>
        <td>${esc(r.actor_nombre)}</td>
        <td>${r.bloqueo ? `<small class="muted">${esc(r.bloqueo)}</small>` :
          `<button type="button" class="btn btn-outline-secondary btn-sm" data-restore-history="${r.id}" aria-label="Reactivar ${esc(r.nombre)}">${icon('restore')}Reactivar</button>`}</td>
      </tr>`).join('');
    labelTableCells(body);
  }

  function renderHistorial() {
    const body = $('#history-body');
    const empty = $('#history-empty');
    if (!body) return;
    const eventos = state.historial || [];
    if (!eventos.length) {
      body.innerHTML = '';
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    const restaurables = ['Auditoría', 'Evaluación', 'Hallazgo', 'Cronograma'];
    const vistos = new Set();
    body.innerHTML = eventos.map((ev) => {
      const registro = `${ev.entidad}-${ev.entidad_id}`;
      const puedeRestaurar = ev.accion === 'Eliminación' && ev.entidad_id
        && restaurables.includes(ev.entidad) && !vistos.has(registro);
      vistos.add(registro);
      return `
        <tr>
          <td class="mono nowrap">${fmtDateTimeFull(ev.fecha_hora)}</td>
          <td>${ev.auditoria_codigo ? `<span class="obj-code">${esc(ev.auditoria_codigo)}</span>` : '<span class="muted">—</span>'}</td>
          <td>${esc(ev.entidad)}</td>
          <td><span class="badge ${ACCION_BADGE[ev.accion] || 'badge'}">${esc(ev.accion)}</span></td>
          <td>${esc(ev.descripcion)}</td>
          <td>${esc(ev.actor_nombre)}${ev.actor_cedula ? `<span class="obj-name">C.I. ${esc(ev.actor_cedula)}</span>` : ''}</td>
          <td class="actions-col">
            ${puedeRestaurar ? `<span class="row-actions"><button type="button" class="btn btn-outline-secondary icon-btn" data-restore-history="${ev.id}" title="Restaurar registro" aria-label="Restaurar registro">${icon('restore')}</button></span>` : '<span class="muted">—</span>'}
          </td>
        </tr>`;
    }).join('');
    labelTableCells(body);
  }

  function renderConclusions() {
    const ej = $('#audit-conclusion-ejecutiva');
    const te = $('#audit-conclusion-tecnica');
    if (!ej || !te) return;
    ej.value = state.audit?.conclusion_ejecutiva || '';
    te.value = state.audit?.conclusion_tecnica || '';
    ej.disabled = !state.audit;
    te.disabled = !state.audit;
    const btn = $('#btn-save-conclusions');
    if (btn) btn.disabled = !state.audit;
  }

  function renderAll() {
    renderHeader();
    renderPanel();
    renderMatrix();
    renderFindings();
    renderCronograma();
    renderAudits();
    renderHistorial();
    renderConclusions();
  }

  /* -------------------------------- Informes ------------------------------ */
  function renderReportPlaceholder() {
    state.reportRequest = null;
    state.reportType = null;
    state.reportData = null;
    const host = $('#report-output');
    if (!host) return;
    host.innerHTML = '<div class="empty-inline"><p>Seleccione un tipo de informe para generarlo con los datos actuales de la base de datos.</p></div>';
    const btn = $('#btn-print');
    if (btn) btn.disabled = true;
    const excelBtn = $('#btn-export-excel');
    if (excelBtn) excelBtn.disabled = true;
  }

  function reportHeader(audit) {
    return `
      <header>
        <span class="report-kicker">Auditoría de TI · COBIT 2019</span>
        <h2>${esc(audit.nombre)}</h2>
        <p class="muted">${esc(audit.codigo)} · ${esc(audit.area_auditada)}</p>
      </header>
      <dl class="report-meta">
        <div><dt>Empresa auditada</dt><dd>${esc(audit.empresa)} · RUC ${esc(audit.empresa_ruc || 'pendiente')}</dd></div>
        <div><dt>Tipo de auditoría</dt><dd>${esc(TIPOS[audit.tipo_auditoria || 'integral'].nombre)}</dd></div>
        <div><dt>Objetivos en alcance</dt><dd>${esc(audit.objetivos_alcance?.join(', ') || 'Los 40 objetivos')}</dd></div>
        <div><dt>Auditor líder</dt><dd>${esc(audit.auditor_lider)} · C.I. ${esc(audit.auditor_cedula)}</dd></div>
        <div><dt>Periodo</dt><dd>${fmtDate(audit.fecha_inicio)} — ${fmtDate(audit.fecha_fin)}</dd></div>
        <div><dt>Estado</dt><dd>${esc(audit.estado)}</dd></div>
        <div><dt>Generado</dt><dd>${fmtDateTime(new Date().toISOString())}</dd></div>
      </dl>`;
  }

  function reportStats(r) {
    return `
      <div class="stat-strip">
        <div><span>${Number(r.promedio_actual || 0).toFixed(2)}</span><small>Capacidad promedio / 5</small></div>
        <div><span>${Number(r.promedio_objetivo || 0).toFixed(2)}</span><small>Meta promedio / 5</small></div>
        <div><span>${Number(r.cumplimiento_pct || 0).toFixed(1)}%</span><small>Cumplimiento de objetivos</small></div>
        <div><span>${r.brechas ?? 0}</span><small>Objetivos con brecha</small></div>
      </div>`;
  }

  function renderExecutiveReport(data) {
    const audit = data.auditoria;
    const dominios = data.cumplimiento_por_dominio || [];
    const brechas = data.brechas_prioritarias || [];
    return `
      <article class="report-doc">
        ${reportHeader(audit)}
        <p><strong>Alcance.</strong> ${esc(audit.alcance)}</p>
        ${reportStats(data.resumen || {})}

        <h3>Resultado global</h3>
        <p>Se evaluaron <strong>${data.resumen?.total_evaluados ?? 0} de ${data.resumen.total_objetivos || state.objetivos.length}</strong> objetivos COBIT 2019. La capacidad promedio alcanzada es <strong>${Number(data.resumen?.promedio_actual || 0).toFixed(2)}</strong> frente a una meta promedio de <strong>${Number(data.resumen?.promedio_objetivo || 0).toFixed(2)}</strong>, con un cumplimiento del <strong>${Number(data.resumen?.cumplimiento_pct || 0).toFixed(1)}%</strong>. Se registraron <strong>${data.hallazgos?.total ?? 0}</strong> hallazgos, de los cuales <strong>${data.hallazgos?.criticos ?? 0}</strong> son críticos y <strong>${data.hallazgos?.criticos_abiertos ?? 0}</strong> críticos permanecen abiertos.</p>

        <h3>Cumplimiento por dominio</h3>
        <table>
          <thead><tr><th>Dominio</th><th>Tipo</th><th class="num">Evaluados</th><th class="num">Actual</th><th class="num">Meta</th><th class="num">Cumplimiento</th></tr></thead>
          <tbody>
            ${dominios.map((d) => `<tr>
              <td><strong>${esc(d.codigo)}</strong> · ${esc(d.nombre)}</td>
              <td>${esc(d.tipo)}</td>
              <td class="num">${d.evaluados}</td>
              <td class="num">${Number(d.actual || 0).toFixed(2)}</td>
              <td class="num">${Number(d.objetivo || 0).toFixed(2)}</td>
              <td class="num">${Number(d.cumplimiento_pct || 0).toFixed(1)}%</td>
            </tr>`).join('')}
          </tbody>
        </table>

        <h3>Brechas prioritarias</h3>
        ${brechas.length ? `
        <table>
          <thead><tr><th>Objetivo</th><th>Hallazgo</th><th>Severidad</th><th class="num">Actual → Meta</th><th class="num">Brecha</th><th>Cierre del plan</th></tr></thead>
          <tbody>
            ${brechas.map((b) => `<tr>
              <td><strong>${esc(b.objetivo_codigo)}</strong> · ${esc(b.objetivo_nombre)}</td>
              <td>${esc(b.hallazgo)}</td>
              <td>${esc(b.severidad)}</td>
              <td class="num">${b.nivel_actual} → ${b.nivel_objetivo}</td>
              <td class="num">${b.brecha}</td>
              <td>${fmtDate(b.plan_cierre)}</td>
            </tr>`).join('')}
          </tbody>
        </table>` : '<p class="muted">No se registraron brechas positivas.</p>'}

        <h3>Seguimiento y cronograma</h3>
        <p>Planes de acción registrados: <strong>${data.planes?.total ?? 0}</strong>; completados: <strong>${data.planes?.completados ?? 0}</strong>; vencidos: <strong>${data.planes?.vencidos ?? 0}</strong>; avance promedio: <strong>${Number(data.planes?.avance_promedio || 0).toFixed(0)}%</strong>. El cronograma contiene <strong>${data.cronograma?.total ?? 0}</strong> actividades, con <strong>${data.cronograma?.completadas ?? 0}</strong> completadas y un avance promedio de <strong>${data.cronograma?.avance_promedio ?? 0}%</strong>.</p>

        <h3>Conclusión ejecutiva</h3>
        <div class="conclusion"><p>${esc(data.conclusion)}</p></div>

        <div class="report-sign">
          <div>Elaborado por: ${esc(audit.auditor_lider)}</div>
          <div>Aprobado por: Dirección de Auditoría</div>
        </div>
      </article>`;
  }

  function renderTechnicalReport(data) {
    const audit = data.auditoria;
    const secciones = data.secciones || [];
    return `
      <article class="report-doc">
        ${reportHeader(audit)}
        <p><strong>Alcance.</strong> ${esc(audit.alcance)}</p>
        ${reportStats(data.resumen || {})}

        <h3>Criterios de evaluación</h3>
        <table>
          <tbody>
            <tr><th>Escala de capacidad</th><td>${esc(data.criterios?.escala)}</td></tr>
            <tr><th>Matriz de riesgo</th><td>${esc(data.criterios?.matriz_riesgo)}</td></tr>
            <tr><th>Regla de brecha</th><td>${esc(data.criterios?.regla_brecha)}</td></tr>
          </tbody>
        </table>

        <h3>Detalle por dominio COBIT</h3>
        ${secciones.map((s) => `
          <div class="objective-block">
            <header>
              <h4>${esc(s.dominio.codigo)} · ${esc(s.dominio.nombre)}</h4>
              <span class="badge ${(s.objetivos || []).length ? 'badge-info' : 'badge'}">${(s.objetivos || []).length} evaluado(s)</span>
            </header>
            <p class="muted">${esc(s.dominio.descripcion)}</p>
            ${(s.objetivos || []).length ? `
              <table>
                <thead><tr><th>Objetivo</th><th class="num">Actual</th><th class="num">Meta</th><th class="num">Brecha</th><th>Hallazgo</th></tr></thead>
                <tbody>
                  ${s.objetivos.map((o) => `<tr>
                    <td><strong>${esc(o.objetivo_codigo)}</strong> · ${esc(o.objetivo_nombre)}</td>
                    <td class="num">${o.nivel_actual}</td>
                    <td class="num">${o.nivel_objetivo}</td>
                    <td class="num">${o.brecha}</td>
                    <td>${o.hallazgo ? `${esc(o.hallazgo.severidad)} · ${esc(o.hallazgo.titulo)}` : '<span class="muted">Sin hallazgo</span>'}</td>
                  </tr>`).join('')}
                </tbody>
              </table>
              ${s.objetivos.map((o) => `
                <div class="finding-detail">
                  <p><strong>Justificación</strong> ${esc(o.justificacion)}</p>
                  <p><strong>Evidencia</strong> ${esc(o.evidencia)}</p>
                  ${o.hallazgo ? `
                    <p><strong>Hallazgo</strong> ${esc(o.hallazgo.codigo)} · ${esc(o.hallazgo.titulo)} (${esc(o.hallazgo.severidad)})</p>
                    <p><strong>Descripción</strong> ${esc(o.hallazgo.descripcion)}</p>
                    <p><strong>Recomendación</strong> ${esc(o.hallazgo.recomendacion?.descripcion || '—')}</p>
                    <p><strong>Plan</strong> ${esc(o.hallazgo.plan?.descripcion || '—')} · Responsable: ${esc(o.hallazgo.plan?.responsable || '—')} · Cierre: ${fmtDate(o.hallazgo.plan?.fecha_cierre)} · Avance: ${o.hallazgo.plan?.avance ?? 0}%</p>
                  ` : ''}
                </div>`).join('')}
            ` : '<p class="muted">No se evaluaron objetivos de este dominio.</p>'}
          </div>`).join('')}

        <h3>Cronograma</h3>
        ${(data.cronograma || []).length ? `
        <table>
          <thead><tr><th class="num">Orden</th><th>Fase</th><th>Actividad</th><th>Responsable</th><th>Inicio</th><th>Fin</th><th>Estado</th><th class="num">Avance</th></tr></thead>
          <tbody>
            ${data.cronograma.map((a) => `<tr>
              <td class="num">${a.orden}</td>
              <td>${esc(a.fase)}</td>
              <td>${esc(a.actividad)}</td>
              <td>${esc(a.responsable)}</td>
              <td>${fmtDate(a.fecha_inicio)}</td>
              <td>${fmtDate(a.fecha_fin)}</td>
              <td>${esc(a.estado)}</td>
              <td class="num">${a.avance}%</td>
            </tr>`).join('')}
          </tbody>
        </table>` : '<p class="muted">El cronograma no tiene actividades registradas.</p>'}

        <h3>Conclusión técnica</h3>
        <div class="conclusion"><p>${esc(data.conclusion)}</p></div>

        <div class="report-sign">
          <div>Elaborado por: ${esc(audit.auditor_lider)}</div>
          <div>Revisado por: Equipo técnico de auditoría</div>
        </div>
      </article>`;
  }

  async function renderReport(tipo, silent = false) {
    if (!state.audit) {
      toast('warning', 'Sin auditoría activa', 'Seleccione una auditoría para generar informes.');
      return;
    }
    const host = $('#report-output');
    const printBtn = $('#btn-print');
    const excelBtn = $('#btn-export-excel');
    if (tipo === 'contrato') {
      const { contrato, codigo, id, auditor_lider, auditor_cedula } = state.audit;
      if (!contrato) return openAuditModal(id);
      state.reportRequest = null;
      state.reportType = tipo;
      state.reportData = null;
      const [titulo, ...clausulas] = contrato.texto.split('\n\n');
      host.innerHTML = `
        <div class="contract-actions">
          <button type="button" id="btn-print-contract" class="btn btn-primary">
            ${icon('print')} Imprimir contrato / PDF
          </button>
        </div>
        <article class="report-doc contract-doc">
          <header>
            <span class="report-kicker">${esc(codigo)}</span>
            <h2>${esc(titulo)}</h2>
          </header>
          <div class="contract-clauses">${clausulas.map(texto => `<p>${esc(texto)}</p>`).join('')}</div>
          <p class="contract-acceptance">Aceptación del tratamiento de datos registrada por
            ${esc(contrato.aceptado_por)} el ${fmtDateTimeFull(contrato.aceptado_en)}</p>
          <section class="contract-signatures" aria-label="Firmas">
            <h3>Firmas de las partes</h3>
            <p class="contract-place">Lugar y fecha de firma <span></span></p>
            <div class="contract-signature-grid">
              <div class="contract-signature">
                <strong>Firma del representante de la empresa</strong>
                <p>Nombre y apellidos <span></span></p>
                <p>Cargo <span></span></p>
                <p>Cédula <span></span></p>
              </div>
              <div class="contract-signature">
                <strong>Firma del auditor líder</strong>
                <p>${esc(auditor_lider)} · C.I. ${esc(auditor_cedula)}</p>
              </div>
            </div>
          </section>
        </article>`;
      printBtn.disabled = false;
      excelBtn.disabled = true;
      host.scrollIntoView({ block: 'nearest' });
      return;
    }
    const request = Symbol();
    state.reportRequest = request;
    printBtn.disabled = true;
    excelBtn.disabled = true;
    const isExec = tipo === 'ejecutivo';
    const button = isExec ? $('#btn-report-exec') : $('#btn-report-tech');
    if (button) button.classList.add('is-loading');
    host.innerHTML = '<div class="empty-inline"><p>Generando informe…</p></div>';

    try {
      const data = await apiFetch(`/auditorias/${state.audit.id}/informe/${tipo}`);
      if (state.reportRequest !== request) return;
      state.reportType = tipo;
      state.reportData = data;
      host.innerHTML = isExec ? renderExecutiveReport(data) : renderTechnicalReport(data);
      if (printBtn) printBtn.disabled = false;
      if (excelBtn) excelBtn.disabled = false;
      if (!silent) toast('success', 'Informe generado', `Informe ${tipo} listo para revisión, impresión o exportación.`);
    } catch (error) {
      if (state.reportRequest !== request) return;
      state.reportType = null;
      state.reportData = null;
      if (printBtn) printBtn.disabled = true;
      if (excelBtn) excelBtn.disabled = true;
      host.innerHTML = `<div class="empty-inline"><p>No fue posible generar el informe: ${esc(error.message)}</p></div>`;
      if (!silent) toast('error', 'Error al generar informe', error.message);
    } finally {
      if (button) button.classList.remove('is-loading');
    }
  }

  function exportReportToExcel() {
    const informe = $('#report-output .report-doc');
    if (!state.reportData || !state.reportType || !state.audit || !informe) {
      toast('warning', 'Sin informe', 'Genere primero un informe para exportarlo.');
      return;
    }
    const { blob, nombre } = window.informesExcel.exportar(informe, state.reportType, state.audit.codigo);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('success', 'Exportación generada', 'El archivo Excel se descargó correctamente.');
  }

  /* ---------------------- Autocompletar registros nuevos -------------------- */
  function prepararAutocompletado(form, editando) {
    const grupo = $('.autofill', form);
    grupo.hidden = Boolean(editando);
    $('[role="status"]', grupo).textContent = '';
    for (const campo of $$('[data-manual]', form)) delete campo.dataset.manual;
  }

  function completarCampo(id, valor) {
    const campo = document.getElementById(id);
    if (campo.value.trim() || valor == null) return;
    campo.value = valor;
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    campo.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function camposIdentidad(prefijo) {
    return [$('#' + prefijo + '-nombres'), $('#' + prefijo + '-apellidos')];
  }

  function iniciarConsultaCedula(prefijo) {
    const cedula = $('#' + prefijo + '-cedula');
    cedula.dataset.consultada = cedula.value.trim();
    for (const campo of camposIdentidad(prefijo)) campo.dataset.valorDeCedula = campo.value;
    $('#' + prefijo + '-cedula-resultado').textContent = '';
  }

  function completarIdentidadPorCedula(prefijo) {
    const entrada = $('#' + prefijo + '-cedula');
    const cedula = entrada.value.trim();
    if (cedula === entrada.dataset.consultada) return;
    entrada.dataset.consultada = cedula;

    // Al cambiar el documento, descarta los valores asociados al anterior.
    // Respeta los nombres que el usuario haya escrito o corregido.
    const campos = camposIdentidad(prefijo);
    for (const campo of campos) {
      if (campo.value === campo.dataset.valorDeCedula) campo.value = '';
      delete campo.dataset.valorDeCedula;
    }

    const resultado = $('#' + prefijo + '-cedula-resultado');
    resultado.textContent = '';
    if (cedula.length < 10) return;
    if (!cedulaValida(cedula)) {
      resultado.textContent = 'Cédula inválida. Revise los 10 dígitos.';
      return;
    }

    const nombresRegistrados = new Map();
    for (const audit of state.auditorias) {
      if (String(audit.auditor_cedula || '').trim() !== cedula) continue;
      const nombres = audit.auditor_nombres?.trim();
      const apellidos = audit.auditor_apellidos?.trim();
      if (!nombres || !apellidos) continue;
      const clave = [nombres, apellidos].map(texto => normalizar(texto.replace(/\s+/g, ' '))).join('|');
      if (!nombresRegistrados.has(clave)) nombresRegistrados.set(clave, [nombres, apellidos]);
    }

    if (nombresRegistrados.size === 0) {
      resultado.textContent = 'Sin registros en el sistema. Ingrese los nombres y apellidos.';
      return;
    }
    if (nombresRegistrados.size > 1) {
      resultado.textContent = 'Hay datos distintos para esta cédula. Revise el documento e ingrese el nombre correcto.';
      return;
    }

    const [identidad] = nombresRegistrados.values();
    const hayDiferencias = campos.some((campo, i) =>
      campo.value.trim() && normalizar(campo.value.trim()) !== normalizar(identidad[i]));
    if (hayDiferencias) {
      resultado.textContent = 'La cédula figura en el sistema. Revise los nombres que ingresó.';
      return;
    }
    campos.forEach((campo, i) => {
      if (campo.value.trim()) return;
      campo.value = identidad[i];
      campo.dataset.valorDeCedula = identidad[i];
    });
    resultado.textContent = 'Datos recuperados de una auditoría guardada. Revise los nombres y apellidos.';
  }

  function completarAuditoria() {
    completarCampo('a-inicio', siguienteDiaHabil(todayISO()));
    completarCampo('a-fin', finMinimo($('#a-inicio').value, tipoSeleccionado()));
    completarCampo('a-empresa', state.empresas.find((e) => e.nombre === 'Banco Pichincha')?.nombre || state.empresas[0]?.nombre);
    if (!$('#a-nombre').value.trim()) {
      completarCampo('a-nombre', `${tipoSeleccionado().nombre} · ${$('#a-inicio').value.slice(0, 4)}`);
      $('#a-nombre').dataset.sugerido = 'true';
    }
    completarCampo('a-area', 'Dirección de Tecnología');
    if (!$('#a-cedula').value.trim() && camposIdentidad('a').every(campo => !campo.value.trim())) {
      completarCampo('a-cedula', '1710034065');
      completarCampo('a-nombres', 'María Fernanda');
      completarCampo('a-apellidos', 'Valdivia Torres');
      iniciarConsultaCedula('a');
    }
    completarCampo('a-alcance', 'Revisar los controles de acceso, la gestión de cambios y la continuidad de los servicios de TI en la sede central durante el periodo de auditoría.');
  }

  function completarActividad() {
    const actividades = {
      'Planificación': 'Definir el alcance y solicitar la documentación de los procesos de TI',
      'Ejecución': 'Revisar los permisos de acceso y las autorizaciones de cambios en producción',
      'Informe': 'Consolidar los hallazgos y presentar las recomendaciones a la dirección',
      'Seguimiento': 'Verificar las evidencias de cierre de los planes de acción',
    };
    completarCampo('c-actividad', actividades[$('#c-fase').value]);
    completarCampo('c-orden', state.cronograma.length + 1);
    if ($('#c-cedula').value.trim() === state.audit.auditor_cedula) {
      completarCampo('c-nombres', state.audit.auditor_nombres);
      completarCampo('c-apellidos', state.audit.auditor_apellidos);
    }
    const inicio = $('#c-inicio');
    const fin = $('#c-fin');
    completarCampo('c-inicio', inicio.min);
    const hasta = siguienteDiaHabil(addDaysISO(inicio.value, 14));
    completarCampo('c-fin', hasta > fin.max ? fin.max : hasta);
  }

  function completarEvaluacion() {
    const dominio = $('#f-dominio').value;
    const codigo = $('#f-objetivo').value;
    const objetivo = state.objetivos.find((o) =>
      (!dominio || o.dominio_codigo === dominio) && (!codigo || o.codigo === codigo)
      && !state.evaluaciones.some((e) => e.objetivo_codigo === o.codigo));
    if (!objetivo) return 'No quedan objetivos pendientes en esta selección.';

    const actual = $('#f-nivel-actual');
    const meta = $('#f-nivel-objetivo');
    const metaElegida = meta.value;
    completarCampo('f-dominio', objetivo.dominio_codigo);
    completarCampo('f-objetivo', objetivo.codigo);
    if (meta.dataset.manual) meta.value = metaElegida;
    const inicio = dateOnly(state.audit.fecha_inicio);
    const hoy = todayISO();
    // Solo se puede registrar un hallazgo a partir del inicio de la auditoría.
    if (!actual.dataset.manual) {
      actual.value = String(inicio > hoy ? Number(meta.value) : Math.max(0, Number(meta.value) - 1));
    }
    updateGapUI();
    const brecha = Number(actual.value) < Number(meta.value);
    if (brecha && inicio > hoy) return 'El hallazgo requiere que la auditoría haya comenzado.';

    const registros = {
      EDM: 'actas del comité de gobierno',
      APO: 'fichas de planificación y asignación de recursos',
      BAI: 'solicitudes de cambio y sus aprobaciones',
      DSS: 'órdenes de servicio y registros de atención',
      MEA: 'informes de seguimiento de controles',
    }[objetivo.dominio_codigo];
    completarCampo('f-justificacion', brecha
      ? 'El procedimiento está documentado, pero tres de los diez casos revisados carecen de constancia de aprobación.'
      : 'Los diez casos revisados cumplen el procedimiento y cuentan con la aprobación del responsable.');
    completarCampo('f-evidencia', `Se contrastaron diez registros de ${registros} con el procedimiento vigente y la matriz de responsables.`);
    if (!brecha) return;

    completarCampo('f-h-titulo', 'Aprobaciones sin respaldo documental');
    completarCampo('f-h-desc', 'Tres registros carecen de firma o constancia digital, lo que impide verificar quién autorizó la decisión.');
    completarCampo('f-h-impacto', 'Alto');
    completarCampo('f-h-probabilidad', 'Medio');
    completarCampo('f-h-fecha', diaHabilAnterior(hoy));
    completarCampo('f-r-desc', 'Exigir que el responsable registre su aprobación y la fecha antes de cerrar cada solicitud.');
    completarCampo('f-r-fecha', siguienteDiaHabil(addDaysISO(hoy, 20)));
    completarCampo('f-p-desc', 'Configurar la validación de firma, capacitar a los responsables y revisar una nueva muestra de diez registros.');
    completarCampo('f-p-cierre', siguienteDiaHabil(addDaysISO($('#f-r-fecha').value, 20)));
  }

  /* ---------------------------- Modal evaluación -------------------------- */
  function fillDomainSelect(select, selected) {
    select.innerHTML = '<option value="">Seleccione un dominio…</option>' + state.dominios.map((d) =>
      `<option value="${esc(d.codigo)}">${esc(d.codigo)} · ${esc(d.nombre)} (${esc(d.tipo)})</option>`
    ).join('');
    select.value = selected || '';
  }

  function fillObjectiveSelect(select, dominio, selected) {
    if (!dominio) {
      select.innerHTML = '<option value="">Seleccione primero un dominio…</option>';
      select.disabled = true;
      return;
    }
    const objetivos = state.objetivos.filter((o) => o.dominio_codigo === dominio);
    const evaluados = new Set(state.evaluaciones.filter((e) => Number(e.id) !== state.editEvalId)
      .map((e) => e.objetivo_codigo));
    select.innerHTML = '<option value="">Seleccione un objetivo…</option>' + objetivos.map((o) =>
      `<option value="${esc(o.codigo)}"${evaluados.has(o.codigo) ? ' disabled' : ''}>${esc(o.codigo)} · ${esc(o.nombre)}${evaluados.has(o.codigo) ? ' (ya evaluado)' : ''}</option>`
    ).join('');
    select.disabled = false;
    select.value = selected || '';
  }

  function fillLevelSelect(select, value) {
    select.innerHTML = [0, 1, 2, 3, 4, 5].map((n) =>
      `<option value="${n}">${n} · ${CAP_LABELS[n]}</option>`
    ).join('');
    select.value = String(value ?? 0);
  }

  function fillPercentSelect(select, value, { disabled = false } = {}) {
    if (!select) return;
    const opciones = [];
    for (let n = 0; n <= 100; n += 5) opciones.push(n);
    if (!opciones.includes(Number(value))) opciones.push(Number(value));
    opciones.sort((a, b) => a - b);
    select.innerHTML = opciones.map((n) => `<option value="${n}">${n} %</option>`).join('');
    select.value = String(value ?? 0);
    select.disabled = disabled;
  }

  function objectiveHint() {
    const select = $('#f-objetivo');
    const hint = $('#hint-objetivo');
    if (!select || !hint) return;
    const objetivo = state.objetivos.find((o) => o.codigo === select.value);
    hint.textContent = objetivo ? objetivo.descripcion || objetivo.nombre : '';
  }

  function updateGapUI() {
    const actual = Number($('#f-nivel-actual')?.value);
    const meta = Number($('#f-nivel-objetivo')?.value);
    const indicator = $('#gap-indicator');
    const section = $('#finding-section');
    if (!indicator || !section) return;
    if (!Number.isInteger(actual) || !Number.isInteger(meta)) {
      indicator.textContent = 'Brecha: —';
      indicator.className = 'gap-indicator';
      section.hidden = true;
      return;
    }
    for (const opcion of $('#f-nivel-actual').options) opcion.disabled = Number(opcion.value) > meta;
    if (actual > meta) {
      indicator.textContent = 'Ajuste el nivel actual o la meta.';
      indicator.className = 'gap-indicator is-gap';
      section.hidden = true;
      setFieldError('nivel_actual', 'El nivel actual no puede superar el nivel objetivo.');
      return;
    }
    limpiarErrorCampo('nivel_actual');
    const brecha = meta - actual;
    indicator.textContent = brecha > 0 ? `Brecha: ${brecha} · se habilita hallazgo` : 'Sin brecha: objetivo cubierto, no se registra hallazgo';
    if (brecha > 0 && dateOnly(state.audit.fecha_inicio) > todayISO()) {
      indicator.textContent = `Podrá registrar el hallazgo a partir del ${fmtDate(state.audit.fecha_inicio)}, cuando comience la auditoría.`;
    }
    indicator.className = `gap-indicator ${brecha > 0 ? 'is-gap' : 'is-ok'}`;
    section.hidden = brecha <= 0;
  }

  function updateSeveritySuggestion() {
    const impacto = $('#f-h-impacto')?.value;
    const probabilidad = $('#f-h-probabilidad')?.value;
    const severidad = $('#f-h-severidad');
    const hint = $('#matrix-hint');
    if (!severidad) return;
    limpiarErrorCampo('hallazgo.severidad');
    const esperada = impacto && probabilidad ? riskExpected(impacto, probabilidad) : null;
    severidad.value = esperada || '';
    if (hint) {
      hint.textContent = esperada
        ? `Matriz de riesgo: ${esperada} (Impacto ${impacto} × Probabilidad ${probabilidad}).`
        : 'Impacto × Probabilidad define la severidad.';
    }
  }

  function actualizarAvance(prefijo) {
    const estado = $(`#${prefijo}-estado`).value;
    const avance = $(`#${prefijo}-avance`);
    if (estado === 'Pendiente') avance.value = '0';
    if (estado === 'Completado' || estado === 'Completada') avance.value = '100';
    avance.disabled = estado !== 'En curso';
  }

  function evidenceFileHint(el, url, nombre) {
    if (!el) return;
    if (!url) {
      el.textContent = 'Sin archivo adjunto.';
      return;
    }
    el.innerHTML = `Archivo actual: <a class="evidence-link" href="${esc(url)}" target="_blank" rel="noopener">${esc(nombre || 'ver archivo')}</a>. Seleccione otro para reemplazarlo.`;
  }

  function openEvalModal(evalId = null, code = null) {
    if (!auditIsEditable()) return;
    if (!evalId && !cronogramaRegistrado()) {
      toast('warning', 'Cronograma pendiente', 'Registre primero el cronograma de la auditoría antes de evaluar objetivos.');
      switchView('cronograma');
      return;
    }
    state.editEvalId = evalId ? Number(evalId) : null;
    const form = $('#eval-form');
    form.reset();
    prepararAutocompletado(form, state.editEvalId);
    clearFieldErrors(form);

    const evaluacion = evalId ? state.evaluaciones.find((e) => Number(e.id) === Number(evalId)) : null;
    $('#eval-modal-title').textContent = evaluacion ? 'Editar evaluación de capacidad' : 'Registrar evaluación de capacidad';

    const objetivo = state.objetivos.find((o) => o.codigo === code);
    const dominio = evaluacion?.dominio_codigo || objetivo?.dominio_codigo || '';
    fillDomainSelect($('#f-dominio'), dominio);
    fillObjectiveSelect($('#f-objetivo'), dominio, evaluacion?.objetivo_codigo || objetivo?.codigo || '');
    fillLevelSelect($('#f-nivel-actual'), evaluacion?.nivel_actual ?? 0);
    fillLevelSelect($('#f-nivel-objetivo'), evaluacion?.nivel_objetivo ?? objetivo?.nivel_objetivo_defecto ?? 3);
    objectiveHint();

    $('#f-justificacion').value = evaluacion?.justificacion || '';
    $('#f-evidencia').value = evaluacion?.evidencia || '';
    $('#f-evidencia-enlace').value = evaluacion?.evidencia_enlace || '';
    $('#f-evidencia-archivo').value = '';
    evidenceFileHint($('#f-evidencia-archivo-actual'), evaluacion?.evidencia_archivo, evaluacion?.evidencia_archivo_nombre);

    const h = evaluacion?.hallazgo || null;
    $('#f-h-titulo').value = h?.titulo || '';
    $('#f-h-desc').value = h?.descripcion || '';
    $('#f-h-impacto').value = h?.impacto || '';
    $('#f-h-probabilidad').value = h?.probabilidad || '';
    $('#f-h-severidad').value = h?.severidad || '';
    $('#f-h-estado').value = h?.estado || 'Abierto';
    $('#f-h-fecha').value = h?.fecha_deteccion
      ? dateOnly(h.fecha_deteccion)
      : maxISO(diaHabilAnterior(todayISO()), dateOnly(state.audit.fecha_inicio));

    const auditor = state.audit.auditor_lider;
    $('#f-r-desc').value = h?.recomendacion?.descripcion || '';
    $('#f-r-resp').value = auditor;
    $('#f-r-fecha').value = h?.recomendacion?.fecha_compromiso
      ? dateOnly(h.recomendacion.fecha_compromiso)
      : siguienteDiaHabil(addDaysISO(maxISO(todayISO(), dateOnly(state.audit.fecha_inicio)), 20));

    $('#f-p-desc').value = h?.plan?.descripcion || '';
    $('#f-p-resp').value = auditor;
    $('#f-p-estado').value = h?.plan?.estado || 'Pendiente';
    $('#f-p-cierre').value = h?.plan?.fecha_cierre
      ? dateOnly(h.plan.fecha_cierre)
      : siguienteDiaHabil(addDaysISO(maxISO(todayISO(), dateOnly(state.audit.fecha_inicio)), 40));
    fillPercentSelect($('#f-p-avance'), h?.plan?.avance ?? 0);
    actualizarAvance('f-p');

    // Fechas mínimas coherentes con el periodo de auditoría.
    const inicioAudit = dateOnly(state.audit.fecha_inicio);
    $('#f-h-fecha').min = inicioAudit;
    $('#f-h-fecha').max = todayISO();
    $('#f-r-fecha').min = maxISO(todayISO(), inicioAudit);
    $('#f-p-cierre').min = maxISO(todayISO(), inicioAudit);

    updateGapUI();
    updateSeveritySuggestion();
    showModal('eval-modal');
  }

  function enlaceValido(enlace) {
    if (!enlace) return true;
    if (enlace.length > 500 || !/^https?:\/\/[^\s/]+/i.test(enlace)) return false;
    try { return Boolean(new URL(enlace).hostname); } catch (_) { return false; }
  }

  function validateEvalForm() {
    const errors = {};
    const audit = state.audit;
    const domain = $('#f-dominio').value;
    const objective = $('#f-objetivo').value;
    const actual = Number($('#f-nivel-actual').value);
    const target = Number($('#f-nivel-objetivo').value);
    const hoy = todayISO();
    const inicioAudit = dateOnly(audit.fecha_inicio);

    if (!domain) errors.dominio_codigo = 'Seleccione un dominio COBIT.';
    if (!objective) {
      errors.objetivo_codigo = 'Seleccione un objetivo COBIT.';
    } else if (domain && objective.slice(0, 3) !== domain) {
      errors.objetivo_codigo = 'El objetivo seleccionado no pertenece al dominio indicado.';
    }
    if (!Number.isInteger(actual) || actual < 0 || actual > 5) errors.nivel_actual = 'Nivel actual entre 0 y 5.';
    if (actual > target) errors.nivel_actual = 'El nivel actual no puede superar el nivel objetivo.';
    if (!Number.isInteger(target) || target < 0 || target > 5) errors.nivel_objetivo = 'Nivel objetivo entre 0 y 5.';

    const just = isMeaningful($('#f-justificacion').value, TEXT_RULES.justificacion);
    if (just) errors.justificacion = just;
    const evid = isMeaningful($('#f-evidencia').value, TEXT_RULES.evidencia);
    if (evid) errors.evidencia = evid;

    const enlace = $('#f-evidencia-enlace').value.trim();
    if (!enlaceValido(enlace)) {
      errors.evidencia_enlace = 'Indique una URL válida con http:// o https:// de hasta 500 caracteres.';
    }

    const brecha = target - actual;
    const input = $('#f-evidencia-archivo');
    const archivo = input.files[0];
    if (archivo) {
      const extension = archivo.name.split('.').pop().toLowerCase();
      if (!archivo.name.includes('.') || !EXTENSIONES_PERMITIDAS.includes(extension)) {
        errors[input.name] = 'Seleccione un archivo de un tipo permitido, como PDF, Word o una imagen.';
      } else if (!archivo.size || archivo.size > MAX_FILE_BYTES) {
        errors[input.name] = 'El archivo debe tener contenido y pesar como máximo 5 MB.';
      }
    }
    if (Number.isInteger(actual) && Number.isInteger(target) && brecha > 0) {
      const titulo = isMeaningful($('#f-h-titulo').value, TEXT_RULES['hallazgo.titulo']);
      if (titulo) errors['hallazgo.titulo'] = titulo;
      const desc = isMeaningful($('#f-h-desc').value, TEXT_RULES['hallazgo.descripcion']);
      if (desc) errors['hallazgo.descripcion'] = desc;

      const impacto = $('#f-h-impacto').value;
      const probabilidad = $('#f-h-probabilidad').value;
      const severidad = $('#f-h-severidad').value;
      if (!impacto) errors['hallazgo.impacto'] = 'Seleccione el impacto.';
      if (!probabilidad) errors['hallazgo.probabilidad'] = 'Seleccione la probabilidad.';
      if (!severidad) errors['hallazgo.severidad'] = 'Impacto y probabilidad definen la severidad.';

      const deteccion = $('#f-h-fecha').value;
      if (!deteccion) errors['hallazgo.fecha_deteccion'] = 'Indique la fecha de detección.';
      else if (deteccion < inicioAudit) errors['hallazgo.fecha_deteccion'] = `No puede ser anterior al inicio de la auditoría (${fmtDate(inicioAudit)}).`;
      else if (deteccion > hoy) errors['hallazgo.fecha_deteccion'] = 'No puede estar en el futuro.';
      else if (errorFecha(deteccion)) errors['hallazgo.fecha_deteccion'] = errorFecha(deteccion);

      const reco = isMeaningful($('#f-r-desc').value, TEXT_RULES['hallazgo.recomendacion.descripcion']);
      if (reco) errors['hallazgo.recomendacion.descripcion'] = reco;
      const compromiso = $('#f-r-fecha').value;
      if (!compromiso) errors['hallazgo.recomendacion.fecha_compromiso'] = 'Indique la fecha de compromiso.';
      else if (compromiso < hoy) errors['hallazgo.recomendacion.fecha_compromiso'] = 'No puede ser anterior a hoy.';
      else if (compromiso < inicioAudit) errors['hallazgo.recomendacion.fecha_compromiso'] = `No puede ser anterior al inicio de la auditoría (${fmtDate(inicioAudit)}).`;
      else if (errorFecha(compromiso)) errors['hallazgo.recomendacion.fecha_compromiso'] = errorFecha(compromiso);

      const planDesc = isMeaningful($('#f-p-desc').value, TEXT_RULES['hallazgo.plan.descripcion']);
      if (planDesc) errors['hallazgo.plan.descripcion'] = planDesc;

      const cierre = $('#f-p-cierre').value;
      if (!cierre) errors['hallazgo.plan.fecha_cierre'] = 'Indique la fecha de cierre del plan.';
      else if (cierre < hoy) errors['hallazgo.plan.fecha_cierre'] = 'No puede ser anterior a la fecha actual.';
      else if (cierre < inicioAudit) errors['hallazgo.plan.fecha_cierre'] = `No puede ser anterior al inicio de la auditoría (${fmtDate(inicioAudit)}).`;
      else if (deteccion && cierre < deteccion) errors['hallazgo.plan.fecha_cierre'] = 'No puede ser anterior a la fecha de detección e inicio del plan.';
      else if (compromiso && cierre < compromiso) errors['hallazgo.plan.fecha_cierre'] = 'Debe ser igual o posterior a la fecha de compromiso.';
      else if (errorFecha(cierre)) errors['hallazgo.plan.fecha_cierre'] = errorFecha(cierre);
    }

    return { errors, brecha, domain, objective, actual, target };
  }

  function fileToAdjunto(input) {
    return new Promise((resolve, reject) => {
      const file = input?.files?.[0];
      if (!file) { resolve(null); return; }
      const reader = new FileReader();
      reader.onload = () => resolve({ nombre: file.name, dataUrl: String(reader.result) });
      reader.onerror = () => reject(new Error('No fue posible leer el archivo seleccionado.'));
      reader.readAsDataURL(file);
    });
  }

  async function buildEvalPayload({ brecha, domain, objective, actual, target }) {
    const evidenciaEnlace = $('#f-evidencia-enlace').value.trim();
    const evidenciaAdjunto = await fileToAdjunto($('#f-evidencia-archivo'));
    const payload = {
      dominio_codigo: domain,
      objetivo_codigo: objective,
      nivel_actual: actual,
      nivel_objetivo: target,
      justificacion: $('#f-justificacion').value.trim(),
      evidencia: $('#f-evidencia').value.trim(),
      evidencia_enlace: evidenciaEnlace || null,
      evidencia_adjunto: evidenciaAdjunto,
    };
    if (brecha > 0) {
      payload.hallazgo = {
        titulo: $('#f-h-titulo').value.trim(),
        descripcion: $('#f-h-desc').value.trim(),
        impacto: $('#f-h-impacto').value,
        probabilidad: $('#f-h-probabilidad').value,
        severidad: $('#f-h-severidad').value,
        estado: $('#f-h-estado').value,
        fecha_deteccion: $('#f-h-fecha').value,
        recomendacion: {
          descripcion: $('#f-r-desc').value.trim(),
          responsable: $('#f-r-resp').value.trim(),
          fecha_compromiso: $('#f-r-fecha').value,
        },
        plan: {
          descripcion: $('#f-p-desc').value.trim(),
          responsable: $('#f-p-resp').value.trim(),
          fecha_inicio: $('#f-h-fecha').value,
          fecha_cierre: $('#f-p-cierre').value,
          estado: $('#f-p-estado').value,
          avance: Number($('#f-p-avance').value),
        },
      };
    }
    return payload;
  }

  async function submitEval(event) {
    event.preventDefault();
    const form = $('#eval-form');
    clearFieldErrors(form);
    const validated = validateEvalForm();
    const { errors } = validated;
    const keys = Object.keys(errors);
    if (keys.length) {
      keys.forEach((key) => setFieldError(key, errors[key]));
      toast('warning', 'Revise la evaluación', 'Hay campos obligatorios o incoherentes.');
      focusFirstError();
      return;
    }

    const button = $('#btn-save-eval');
    setLoading(button, true);
    try {
      const payload = await buildEvalPayload(validated);
      if (state.editEvalId) {
        await apiFetch(`/evaluaciones/${state.editEvalId}`, { method: 'PUT', body: payload });
        toast('success', 'Evaluación actualizada', 'Los indicadores se recalcularon.');
      } else {
        await apiFetch(`/auditorias/${state.audit.id}/evaluaciones`, { method: 'POST', body: payload });
        toast('success', 'Evaluación registrada', 'La matriz COBIT y los indicadores fueron actualizados.');
      }
      if (state.view === 'matriz' || state.view === 'cronograma') {
        resetMatrix();
        state.selectedCode = payload.objetivo_codigo;
      }
      closeModal('eval-modal');
      await refresh({ keepReport: true });
      if (state.view === 'cronograma') switchView('matriz');
    } catch (error) {
      if (error.details && Object.keys(error.details).length) {
        showServerErrors(error);
      } else {
        toast('error', 'No se pudo guardar la evaluación', error.message);
      }
      if (error.code === 'EVAL_CON_HALLAZGO') {
        toast('warning', 'Hallazgo asociado', 'Elimine primero el hallazgo desde la sección Hallazgos para dejar la brecha en cero.');
      }
    } finally {
      setLoading(button, false);
    }
  }

  /* ----------------------------- Modal auditoría --------------------------- */
  function fillEmpresaSelect(selected) {
    const select = $('#a-empresa');
    if (!select) return;
    select.innerHTML = '<option value="">Seleccione una empresa…</option>' + state.empresas.map((e) =>
      `<option value="${esc(e.nombre)}">${esc(e.nombre)}</option>`
    ).join('');
    select.value = selected || '';
  }

  function updateEmpresaInfo() {
    const select = $('#a-empresa');
    const tipo = $('#a-tipo');
    const sector = $('#a-sector');
    if (!select || !tipo || !sector) return;
    const empresa = state.empresas.find(e => e.nombre === select.value);
    $('#a-ruc').value = empresa?.ruc || '';
    tipo.value = empresa ? empresa.tipo : '';
    sector.value = empresa ? (empresa.sector || '') : '';
  }

  function tipoSeleccionado() {
    return TIPOS[$('#a-tipo-auditoria').value];
  }

  function objetivosSeleccionados() {
    return $$('#a-scope-options input:checked').map(input => input.value);
  }

  function mostrarObjetivos(codigos = tipoSeleccionado().sugeridos) {
    const tipo = tipoSeleccionado();
    const fijos = tipo.sugeridos.slice(0, tipo.fijos || 0);
    $('#a-scope-options').innerHTML = state.catalogo.map(o => `
      <label class="scope-option">
        <input type="checkbox" class="form-check-input" value="${o.codigo}" ${codigos.includes(o.codigo) ? 'checked' : ''} ${fijos.includes(o.codigo) ? 'disabled' : ''}>
        <strong>${o.codigo}</strong><span>${esc(o.nombre)}</span>
      </label>`).join('');
    $('#a-enfoque').textContent = tipo.enfoque + (tipo.fijos && tipo.fijos < 40
      ? ` Los ${tipo.fijos} objetivos obligatorios permanecen marcados.` : '');
    $('#a-plazo').innerHTML = `<strong>Mínimo de ${plazo(tipo)}</strong><span>Estimación de ${tipo.referencia}</span>`;
    actualizarSeleccion();
  }

  function actualizarSeleccion() {
    const tipo = tipoSeleccionado();
    const seleccion = objetivosSeleccionados();
    const integral = tipo.max === 40;
    $('#a-scope-summary').textContent = integral ? 'Consultar los 40 objetivos'
      : `Ajustar selección · ${seleccion.length} objetivos (entre ${tipo.min} y ${tipo.max})`;
    $('#a-codigos').innerHTML = (integral
      ? state.todosDominios.map(d => `${d.codigo} · ${d.total_objetivos}`)
      : seleccion).map(c => `<span>${esc(c)}</span>`).join('');
    for (const input of $$('#a-scope-options input:not(:checked)')) input.disabled = seleccion.length >= tipo.max;
    const error = errorObjetivos(tipo, seleccion);
    if (error) setFieldError('objetivos_alcance', error);
    else limpiarErrorCampo('objetivos_alcance');
  }

  function sincronizarContrato() {
    const actual = state.auditorias.find(a => Number(a.id) === state.editAuditId)?.contrato;
    const texto = textoContrato(auditPayloadFromForm());
    const vista = $('#a-contract-text');
    if (vista.textContent !== texto) {
      $('#a-acepta').checked = false;
      vista.textContent = texto;
    }
    const vigente = actual?.texto === texto;
    $('#a-accepted').hidden = !vigente;
    $('#a-consent').hidden = vigente;
    $('#a-acepta').required = !vigente;
    if (vigente) $('#a-accepted').textContent = `Aceptado por ${actual.aceptado_por} el ${fmtDateTime(actual.aceptado_en)}.`;
    if (vigente || $('#a-acepta').checked) limpiarErrorCampo('acepta_datos');
  }

  function contratoActividad() {
    const audit = state.audit;
    const actualizado = { ...audit, auditor_nombres: $('#c-nombres').value.trim(),
      auditor_apellidos: $('#c-apellidos').value.trim(), auditor_cedula: $('#c-cedula').value.trim() };
    const texto = audit.contrato ? textoContrato(actualizado) : '';
    $('#c-consent').hidden = !texto || texto === audit.contrato.texto;
    $('#c-acepta').checked = false;
    $('#c-contract-text').textContent = texto;
  }

  function syncFechaFinMin() {
    const inicio = $('#a-inicio').value;
    const fin = $('#a-fin');
    const minimo = finMinimo(inicio, tipoSeleccionado());
    const sugerida = !fin.value || fin.value === fin.min;
    fin.min = minimo;
    if (minimo && (sugerida || fin.value < minimo)) fin.value = minimo;
    $('#a-fin-hint').textContent = minimo ? `Desde el ${fmtDate(minimo)}. Puede ampliar el plazo.` : 'Indique el inicio.';
    limpiarErrorCampo('fecha_fin');
  }

  function openAuditModal(auditId = null) {
    state.editAuditId = auditId ? Number(auditId) : null;
    const form = $('#audit-form');
    form.reset();
    prepararAutocompletado(form, state.editAuditId);
    clearFieldErrors(form);
    const audit = auditId ? state.auditorias.find((a) => Number(a.id) === Number(auditId)) : null;
    $('#audit-modal-title').textContent = audit ? 'Editar auditoría' : 'Nueva auditoría';

    $('#a-tipo-auditoria').value = audit?.tipo_auditoria || 'integral';
    $('#a-scope').open = false;
    $('#a-contract').open = false;
    mostrarObjetivos(audit?.objetivos_alcance || undefined);
    fillEmpresaSelect(audit?.empresa || '');
    const empresaAnterior = $('#a-empresa-anterior');
    empresaAnterior.hidden = !audit || Boolean($('#a-empresa').value);
    empresaAnterior.textContent = empresaAnterior.hidden ? ''
      : 'Registro anterior: ' + audit.empresa + '. Seleccione la entidad correspondiente en el catálogo.';
    delete $('#a-nombre').dataset.sugerido;
    $('#a-nombre').value = audit?.nombre || '';
    $('#a-area').value = audit?.area_auditada || '';
    $('#a-nombres').value = audit?.auditor_nombres || '';
    $('#a-apellidos').value = audit?.auditor_apellidos || '';
    $('#a-cedula').value = audit?.auditor_cedula || '';
    iniciarConsultaCedula('a');
    const inicioPorDefecto = siguienteDiaHabil(todayISO());
    $('#a-inicio').value = audit ? dateOnly(audit.fecha_inicio) : inicioPorDefecto;
    $('#a-fin').value = audit
      ? dateOnly(audit.fecha_fin)
      : finMinimo(inicioPorDefecto, tipoSeleccionado());
    const cierre = $('#a-estado option[value="Cerrada"]');
    cierre.disabled = !audit || !Number(audit.total_evaluados);
    cierre.textContent = cierre.disabled ? 'Cerrada (requiere una evaluación)' : 'Cerrada';
    $('#a-estado').value = audit?.estado || 'Planificación';
    $('#a-alcance').value = audit?.alcance || '';

    const hoy = todayISO();
    const limiteInicio = addMonthsISO(hoy, 3);
    const inicioInput = $('#a-inicio');
    const finInput = $('#a-fin');
    inicioInput.min = audit && inicioInput.value < hoy ? inicioInput.value : hoy;
    $('#a-inicio-hint').textContent = inicioInput.min < hoy
      ? 'Puede conservar el inicio original. Si lo cambia, elija un día hábil desde hoy hasta dentro de 3 meses.'
      : 'Elija un día hábil desde hoy hasta dentro de 3 meses.';
    inicioInput.max = limiteInicio;
    finInput.min = '';
    syncFechaFinMin();
    finInput.removeAttribute('max');
    updateEmpresaInfo();
    sincronizarContrato();
    showModal('audit-modal');
  }

  function auditPayloadFromForm() {
    return {
      nombre: $('#a-nombre').value.trim(),
      empresa: $('#a-empresa').value,
      empresa_ruc: $('#a-ruc').value.trim(),
      tipo_auditoria: $('#a-tipo-auditoria').value,
      objetivos_alcance: objetivosSeleccionados(),
      acepta_datos: $('#a-acepta').checked,
      area_auditada: $('#a-area').value.trim(),
      auditor_nombres: $('#a-nombres').value.trim(),
      auditor_apellidos: $('#a-apellidos').value.trim(),
      auditor_cedula: $('#a-cedula').value.trim(),
      fecha_inicio: $('#a-inicio').value,
      fecha_fin: $('#a-fin').value,
      estado: $('#a-estado').value,
      alcance: $('#a-alcance').value.trim(),
    };
  }

  function validateAuditForm() {
    const errors = {};
    const payload = auditPayloadFromForm();
    const hoy = todayISO();
    const limite = addMonthsISO(hoy, 3);

    const nombre = isMeaningful(payload.nombre, { minLength: 8, minWords: 2 });
    if (nombre) errors.nombre = nombre;
    if (!payload.empresa) errors.empresa = 'Seleccione la empresa u organización auditada.';
    const ruc = errorRuc(payload.empresa_ruc);
    if (payload.empresa && ruc) errors.empresa_ruc = 'El RUC no está disponible. Reinicie el servidor y recargue la página.';
    const objetivos = errorObjetivos(tipoSeleccionado(), payload.objetivos_alcance);
    if (objetivos) errors.objetivos_alcance = objetivos;
    if (!$('#a-consent').hidden && !payload.acepta_datos) errors.acepta_datos = 'Revise y acepte el tratamiento de datos.';
    const area = isMeaningful(payload.area_auditada, { minLength: 4, minWords: 1, minDistinctLetters: 3 });
    if (area) errors.area_auditada = area;
    const nErr = validarNombrePersona(payload.auditor_nombres, 'los nombres del auditor');
    if (nErr) errors.auditor_nombres = nErr;
    const aErr = validarNombrePersona(payload.auditor_apellidos, 'los apellidos del auditor');
    if (aErr) errors.auditor_apellidos = aErr;
    if (nombreCompleto(payload.auditor_nombres, payload.auditor_apellidos).length > 120) {
      errors.auditor_apellidos = 'El nombre completo del responsable admite hasta 120 caracteres.';
    }
    if (!payload.auditor_cedula) errors.auditor_cedula = 'Indique la cédula del auditor.';
    else if (!cedulaValida(payload.auditor_cedula)) errors.auditor_cedula = 'La cédula no es válida (10 dígitos con verificador correcto).';
    const alcance = isMeaningful(payload.alcance, { minLength: 30, minWords: 5 });
    if (alcance) errors.alcance = alcance;

    const original = state.editAuditId
      ? state.auditorias.find((a) => Number(a.id) === Number(state.editAuditId))
      : null;
    const inicioSinCambios = original ? dateOnly(original.fecha_inicio) === payload.fecha_inicio : false;
    const finSinCambios = original
      ? inicioSinCambios && original.tipo_auditoria === payload.tipo_auditoria && dateOnly(original.fecha_fin) === payload.fecha_fin
      : false;

    if (!payload.fecha_inicio) errors.fecha_inicio = 'Indique la fecha de inicio.';
    else if (!inicioSinCambios && payload.fecha_inicio < hoy) errors.fecha_inicio = 'La fecha de inicio no puede ser anterior a hoy.';
    else if (!inicioSinCambios && payload.fecha_inicio > limite) errors.fecha_inicio = 'La fecha de inicio no puede superar los 3 meses desde hoy.';
    else if (!inicioSinCambios && errorFecha(payload.fecha_inicio)) {
      errors.fecha_inicio = errorFecha(payload.fecha_inicio);
    }
    const minimo = finMinimo(payload.fecha_inicio, tipoSeleccionado());
    if (!payload.fecha_fin) errors.fecha_fin = 'Indique la fecha de fin.';
    else if (payload.fecha_inicio && payload.fecha_fin < payload.fecha_inicio) {
      errors.fecha_fin = 'La fecha de fin no puede ser anterior a la fecha de inicio.';
    } else if (!finSinCambios && errorFecha(payload.fecha_fin)) {
      errors.fecha_fin = errorFecha(payload.fecha_fin);
    } else if (!finSinCambios && minimo && payload.fecha_fin < minimo) {
      errors.fecha_fin = `El mínimo es de ${plazo(tipoSeleccionado())}. Elija el ${fmtDate(minimo)} o una fecha posterior.`;
    }
    return { errors, payload };
  }

  async function submitAudit(event) {
    event.preventDefault();
    const form = $('#audit-form');
    clearFieldErrors(form);
    if (state.versionContrato !== VERSION) {
      toast('error', 'Servidor desactualizado', 'Reinicie el servidor y recargue la página para guardar el contrato.');
      return;
    }
    sincronizarContrato();
    const { errors, payload } = validateAuditForm();
    if (Object.keys(errors).length) {
      Object.entries(errors).forEach(([key, value]) => setFieldError(key, value));
      focusFirstError();
      if (errors.objetivos_alcance) $('#a-scope-summary').focus();
      toast('warning', 'Revise la auditoría', 'Corrija los campos indicados antes de guardar.');
      return;
    }

    const button = $('#btn-save-audit');
    setLoading(button, true);
    try {
      if (state.editAuditId) {
        await apiFetch(`/auditorias/${state.editAuditId}`, { method: 'PUT', body: payload });
        toast('success', 'Auditoría actualizada', 'Los datos de la sesión fueron guardados.');
        closeModal('audit-modal');
        await refresh({ keepReport: true });
      } else {
        const created = await apiFetch('/auditorias', { method: 'POST', body: payload });
        await loadAudit(created.id);
        await Promise.all([loadAudits(), loadHistorial()]);
        closeModal('audit-modal');
        state.reportType = null;
        state.reportData = null;
        renderAll();
        renderReportPlaceholder();
        switchView('cronograma');
        toast('success', 'Auditoría creada', `${created.codigo} quedó activa. El primer paso es registrar su cronograma.`);
      }
    } catch (error) {
      if (error.details && Object.keys(error.details).length) {
        showServerErrors(error);
        if (error.details.objetivos_alcance) $('#a-scope-summary').focus();
      } else toast('error', 'No se pudo guardar la auditoría', error.message);
    } finally {
      setLoading(button, false);
    }
  }

  /* ---------------------------- Modal actividad --------------------------- */
  function updateActivityResponsable() {
    const responsable = $('#c-responsable');
    if (!responsable) return;
    responsable.value = nombreCompleto($('#c-nombres')?.value, $('#c-apellidos')?.value);
  }

  function openActivityModal(activityId = null) {
    if (!auditIsEditable()) return;
    state.editActivityId = activityId ? Number(activityId) : null;
    const form = $('#activity-form');
    form.reset();
    prepararAutocompletado(form, state.editActivityId);
    clearFieldErrors(form);
    const act = activityId ? state.cronograma.find((a) => Number(a.id) === Number(activityId)) : null;
    $('#activity-modal-title').textContent = act ? 'Editar actividad' : 'Nueva actividad';

    const inicioAudit = dateOnly(state.audit.fecha_inicio);
    const finAudit = dateOnly(state.audit.fecha_fin);
    const sugerido = siguienteDiaHabil(maxISO(todayISO(), inicioAudit));
    const inicio = sugerido > finAudit ? diaHabilAnterior(finAudit) : sugerido;
    const fin = siguienteDiaHabil(addDaysISO(inicio, 14));

    $('#c-nombres').value = state.audit.auditor_nombres || '';
    $('#c-apellidos').value = state.audit.auditor_apellidos || '';
    $('#c-cedula').value = state.audit.auditor_cedula || '';
    iniciarConsultaCedula('c');
    updateActivityResponsable();

    $('#c-fase').value = act?.fase || 'Ejecución';
    $('#c-orden').value = act?.orden ?? (state.cronograma.length + 1);
    $('#c-actividad').value = act?.actividad || '';
    $('#c-inicio').value = act ? dateOnly(act.fecha_inicio) : inicio;
    $('#c-fin').value = act ? dateOnly(act.fecha_fin) : (fin > finAudit ? diaHabilAnterior(finAudit) : fin);
    $('#c-estado').value = act?.estado || 'Pendiente';
    fillPercentSelect($('#c-avance'), act?.avance ?? 0);
    actualizarAvance('c');
    $('#c-inicio').min = inicioAudit;
    $('#c-inicio').max = finAudit;
    $('#c-fin').min = inicioAudit;
    $('#c-fin').max = finAudit;
    contratoActividad();
    showModal('activity-modal');
  }

  function validateActivityForm() {
    const errors = {};
    const audit = state.audit;
    const inicioAudit = dateOnly(audit.fecha_inicio);
    const finAudit = dateOnly(audit.fecha_fin);
    const actividad = $('#c-actividad').value.trim();
    const nombres = $('#c-nombres').value.trim();
    const apellidos = $('#c-apellidos').value.trim();
    const cedula = $('#c-cedula').value.trim();
    let ini = $('#c-inicio').value;
    let fin = $('#c-fin').value;
    const estado = $('#c-estado').value;
    const avance = Number($('#c-avance').value);
    const orden = Number($('#c-orden').value);

    const nErr = validarNombrePersona(nombres, 'los nombres del auditor');
    if (nErr) errors.auditor_nombres = nErr;
    const aErr = validarNombrePersona(apellidos, 'los apellidos del auditor');
    if (aErr) errors.auditor_apellidos = aErr;
    if (nombreCompleto(nombres, apellidos).length > 120) {
      errors.auditor_apellidos = 'El nombre completo del responsable admite hasta 120 caracteres.';
    }
    if (!cedula) errors.auditor_cedula = 'Indique la cédula del auditor.';
    else if (!cedulaValida(cedula)) errors.auditor_cedula = 'La cédula no es válida (10 dígitos con verificador correcto).';

    if (!$('#c-consent').hidden && !$('#c-acepta').checked) errors.acepta_datos = 'Confirme el cambio de auditor.';
    const actErr = isMeaningful(actividad, { minLength: 10, minWords: 3 });
    if (actErr) errors.actividad = actErr;
    if (!ini) errors.fecha_inicio = 'Indique la fecha de inicio.';
    else if (feriado(ini)) errors.fecha_inicio = errorFecha(ini);
    else {
      ini = siguienteDiaHabil(ini);
      if (ini < inicioAudit) errors.fecha_inicio = `No puede iniciar antes de la auditoría (${fmtDate(inicioAudit)}).`;
      else if (ini > finAudit) errors.fecha_inicio = `No puede iniciar después de la auditoría (${fmtDate(finAudit)}).`;
    }
    if (!fin) errors.fecha_fin = 'Indique la fecha de fin.';
    else if (feriado(fin)) errors.fecha_fin = errorFecha(fin);
    else {
      fin = siguienteDiaHabil(fin);
      if (ini && fin < ini) errors.fecha_fin = 'No puede ser anterior al inicio.';
      else if (fin > finAudit) errors.fecha_fin = `No puede terminar después de la auditoría (${fmtDate(finAudit)}).`;
    }
    if (!Number.isInteger(avance) || avance < 0 || avance > 100) errors.avance = 'Avance entero entre 0 y 100.';
    if (!Number.isInteger(orden) || orden < 1 || orden > 99) errors.orden = 'Orden entre 1 y 99.';

    return {
      errors,
      payload: {
        fase: $('#c-fase').value,
        actividad,
        fecha_inicio: ini,
        fecha_fin: fin,
        estado,
        avance,
        orden,
        auditor_nombres: nombres,
        auditor_apellidos: apellidos,
        auditor_cedula: cedula,
        acepta_datos: $('#c-acepta').checked,
      },
    };
  }

  async function submitActivity(event) {
    event.preventDefault();
    const form = $('#activity-form');
    clearFieldErrors(form);
    const { errors, payload } = validateActivityForm();
    if (Object.keys(errors).length) {
      Object.entries(errors).forEach(([key, value]) => setFieldError(key, value));
      focusFirstError();
      toast('warning', 'Revise la actividad', 'Verifique los datos del auditor, las fechas y el avance.');
      return;
    }
    const button = $('#btn-save-activity');
    setLoading(button, true);
    try {
      if (state.editActivityId) {
        await apiFetch(`/cronograma/${state.editActivityId}`, { method: 'PUT', body: payload });
        toast('success', 'Actividad actualizada', 'El cronograma fue recalculado.');
      } else {
        await apiFetch(`/auditorias/${state.audit.id}/cronograma`, { method: 'POST', body: payload });
        toast('success', 'Actividad agregada', 'El cronograma quedó registrado en días hábiles.');
      }
      closeModal('activity-modal');
      await refresh({ keepReport: true });
    } catch (error) {
      const flat = flattenErrors(error.details);
      const keys = Object.keys(flat);
      keys.forEach((key) => setFieldError(key, flat[key]));
      focusFirstError();
      toast('error', 'No se pudo guardar la actividad', keys.length ? 'Revise los campos marcados.' : error.message);
    } finally {
      setLoading(button, false);
    }
  }

  /* ------------------------------- Modal plan ----------------------------- */
  function openPlanModal(planId, evalId) {
    if (!auditIsEditable()) return;
    const evaluacion = state.evaluaciones.find((e) => Number(e.id) === Number(evalId));
    const plan = evaluacion?.hallazgo?.plan;
    if (!plan) {
      toast('warning', 'Sin plan de acción', 'Este hallazgo no tiene un plan registrado.');
      return;
    }
    state.planTarget = { planId: Number(planId), evalId: Number(evalId) };
    $('#plan-context').textContent = `${evaluacion.objetivo_codigo} · ${plan.descripcion}`;
    $('#p-estado').value = plan.estado;
    fillPercentSelect($('#p-avance'), plan.avance);
    actualizarAvance('p');
    clearFieldErrors($('#plan-form'));
    showModal('plan-modal');
  }

  async function submitPlan(event) {
    event.preventDefault();
    const estado = $('#p-estado').value;
    let avance = Number($('#p-avance').value);
    clearFieldErrors($('#plan-form'));
    if (estado === 'Completado') avance = 100;
    else if (estado === 'Pendiente') avance = 0;
    else if (!Number.isInteger(avance) || avance < 0 || avance > 100) avance = Number($('#p-avance').value) || 0;
    const button = $('#btn-save-plan');
    setLoading(button, true);
    try {
      await apiFetch(`/planes/${state.planTarget.planId}`, { method: 'PUT', body: { estado, avance } });
      toast('success', 'Plan actualizado', 'El avance y los indicadores fueron recalculados.');
      closeModal('plan-modal');
      await refresh({ keepReport: true });
    } catch (error) {
      const flat = flattenErrors(error.details);
      Object.entries(flat).forEach(([key, message]) => setFieldError(key, message));
      toast('error', 'No se pudo actualizar el plan', Object.keys(flat).length ? 'Revise los campos marcados.' : error.message);
    } finally {
      setLoading(button, false);
    }
  }

  /* ------------------------------- Conclusiones --------------------------- */
  function auditFullPayload(conclusiones = {}) {
    const audit = state.audit;
    return {
      codigo: audit.codigo,
      nombre: audit.nombre,
      empresa: audit.empresa,
      area_auditada: audit.area_auditada,
      auditor_nombres: audit.auditor_nombres,
      auditor_apellidos: audit.auditor_apellidos,
      auditor_cedula: audit.auditor_cedula,
      fecha_inicio: dateOnly(audit.fecha_inicio),
      fecha_fin: dateOnly(audit.fecha_fin),
      estado: audit.estado,
      alcance: audit.alcance,
      conclusion_ejecutiva: conclusiones.ejecutiva,
      conclusion_tecnica: conclusiones.tecnica,
    };
  }

  async function saveConclusions() {
    if (!state.audit) return;
    if (!state.audit.contrato) {
      toast('warning', 'Contrato pendiente', 'Complete el RUC y formalice el contrato antes de guardar las conclusiones.');
      return;
    }
    const btn = $('#btn-save-conclusions');
    setLoading(btn, true);
    try {
      const payload = auditFullPayload({
        ejecutiva: $('#audit-conclusion-ejecutiva').value.trim() || null,
        tecnica: $('#audit-conclusion-tecnica').value.trim() || null,
      });
      await apiFetch(`/auditorias/${state.audit.id}`, { method: 'PUT', body: payload });
      toast('success', 'Conclusiones guardadas', 'Se usarán en los informes ejecutivo y técnico.');
      await refresh({ keepReport: true });
    } catch (error) {
      toast('error', 'No se pudieron guardar las conclusiones', error.message);
    } finally {
      setLoading(btn, false);
    }
  }

  /* --------------------------------- Borrado ------------------------------ */
  async function deleteEntity(path, label) {
    if (!state.audit) return;
    if (state.audit.estado === 'Cerrada') {
      toast('error', 'Auditoría cerrada', 'No se pueden eliminar registros de una auditoría cerrada.');
      return;
    }
    const confirma = await confirmarAccion({
      titulo: 'Confirmar eliminación',
      mensaje: `¿Quieres eliminar ${label}? Podrás recuperar el registro en Eliminados.`,
      accion: 'Eliminar',
      destructiva: true,
    });
    if (!confirma) return;
    try {
      await apiFetch(path, { method: 'DELETE' });
      toast('success', 'Registro eliminado', 'Puede reactivarlo en Administración → Eliminados.');
      await refresh({ keepReport: true });
    } catch (error) {
      toast('error', 'No se pudo eliminar', error.message);
    }
  }

  async function deleteAudit(id) {
    const audit = state.auditorias.find((a) => Number(a.id) === Number(id));
    if (!audit) return;
    const confirma = await confirmarAccion({
      titulo: 'Eliminar auditoría',
      mensaje: `¿Quieres eliminar la auditoría ${audit.codigo}? Podrás reactivarla en Eliminados.`,
      accion: 'Eliminar',
      destructiva: true,
    });
    if (!confirma) return;
    try {
      await apiFetch(`/auditorias/${id}`, { method: 'DELETE' });
      toast('success', 'Auditoría eliminada', `${audit.codigo} se puede reactivar en Administración → Eliminados.`);
      if (state.audit && Number(state.audit.id) === Number(id)) {
        state.audit = null;
        resetMatrix();
        aplicarAlcance(null);
        state.evaluaciones = [];
        state.cronograma = [];
        state.kpis = null;
      }
      await Promise.all([loadAudits(), loadHistorial()]);
      if (!state.audit && state.auditorias.length) await loadAudit(state.auditorias[0].id);
      renderAll();
      renderReportPlaceholder();
    } catch (error) {
      toast('error', 'No se pudo eliminar la auditoría', error.message);
    }
  }

  async function restoreFromHistory(historyId) {
    const registro = state.eliminados?.find((r) => Number(r.id) === historyId);
    const nombre = registro ? `«${registro.nombre}»` : 'este registro';
    const confirma = await confirmarAccion({
      titulo: 'Reactivar registro',
      mensaje: `¿Quieres reactivar ${nombre}?`,
      accion: 'Reactivar',
    });
    if (!confirma) return;
    try {
      await apiFetch(`/historial/${historyId}/restaurar`, { method: 'POST' });
    } catch (error) {
      toast('error', 'No se pudo reactivar', error.message);
      if (state.view === 'eliminados') await cargarEliminados();
      return;
    }
    toast('success', 'Registro reactivado', 'El elemento volvió a estar activo.');
    if (state.view === 'eliminados') await cargarEliminados();
    try {
      await Promise.all([loadAudits(), loadHistorial()]);
      const activa = state.auditorias.find((a) => Number(a.id) === Number(state.audit?.id));
      await loadAudit(activa?.id || state.auditorias[0]?.id);
      renderAll();
      renderReportPlaceholder();
    } catch (error) {
      toast('warning', 'Registro reactivado', 'Recargue la página para actualizar la información.');
    }
  }

  /* -------------------------------- Eventos ------------------------------- */
  function bindEvents() {
    const sidebar = $('#app-sidebar');
    const sidebarBackdrop = $('#sidebar-backdrop');
    const sidebarToggle = $('#btn-sidebar');
    const pantallaEstrecha = window.matchMedia('(max-width: 960px)');
    const setSidebar = (open) => {
      if (!sidebar) return;
      sidebar.classList.toggle('is-open', open);
      sidebar.inert = pantallaEstrecha.matches && !open;
      $('.app-main').inert = open;
      if (open) $('.tab.is-active').focus();
      if (sidebarBackdrop) sidebarBackdrop.hidden = !open;
      if (sidebarToggle) sidebarToggle.setAttribute('aria-expanded', String(open));
    };
    setSidebar(false);
    pantallaEstrecha.addEventListener('change', () => setSidebar(false));
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && sidebar?.classList.contains('is-open')) {
        setSidebar(false);
        sidebarToggle.focus();
      }
    });
    if (sidebarToggle) {
      sidebarToggle.addEventListener('click', () => setSidebar(!sidebar.classList.contains('is-open')));
    }
    if (sidebarBackdrop) {
      sidebarBackdrop.addEventListener('click', () => setSidebar(false));
    }

    const themeBtn = $('#theme-toggle');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        setTheme(document.documentElement.dataset.bsTheme === 'dark' ? 'light' : 'dark');
      });
    }

    const logoutBtn = $('#btn-logout');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        logoutBtn.disabled = true;
        try { await conexion.salir(); } catch (_) { /* el navegador ya descartó la sesión pública */ }
        window.location.replace(conexion.login);
      });
    }

    const auditSelect = $('#audit-select');
    if (auditSelect) {
      auditSelect.addEventListener('change', () => {
        if (auditSelect.value) selectAudit(Number(auditSelect.value));
      });
    }
    $('#btn-topbar-search').addEventListener('click', () => {
      switchView('matriz');
      $('#search-matrix').focus();
    });

    const tabs = $$('.tab');
    $('.tabs').addEventListener('keydown', (event) => {
      const index = tabs.indexOf(event.target);
      if (index === -1) return;
      const next = {
        ArrowDown: (index + 1) % tabs.length,
        ArrowUp: (index + tabs.length - 1) % tabs.length,
        Home: 0, End: tabs.length - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      tabs[next].focus();
    });
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        switchView(tab.dataset.view);
        if (pantallaEstrecha.matches) {
          setSidebar(false);
          sidebarToggle.focus({ preventScroll: true });
        }
      });
    });

    document.addEventListener('click', async (event) => {
      const adjunto = event.target.closest('a[href^="/uploads/"]');
      if (adjunto) {
        event.preventDefault();
        try {
          const respuesta = await conexion.solicitar(adjunto.getAttribute('href'));
          if (respuesta.status === 401 || respuesta.redirected) {
            conexion.cerrarSesion();
            window.location.replace(conexion.login);
            return;
          }
          if (!respuesta.ok) throw new Error('El archivo no está disponible.');
          const url = URL.createObjectURL(await respuesta.blob());
          const descarga = document.createElement('a');
          descarga.href = url;
          descarga.download = adjunto.textContent.trim() || 'evidencia';
          descarga.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (_) {
          toast('error', 'No se pudo descargar la evidencia', 'Verifique la conexión e intente de nuevo.');
        }
        return;
      }
      const target = event.target.closest('button, [data-view-link]');
      if (!target) return;

      if (target.dataset.viewLink) {
        switchView(target.dataset.viewLink);
        if (pantallaEstrecha.matches && sidebar?.contains(target)) {
          setSidebar(false);
          sidebarToggle.focus({ preventScroll: true });
        }
        return;
      }
      if (target.dataset.close) { closeModal(target.dataset.close); return; }

      const action = target.dataset.action;
      if (action === 'new-audit') { openAuditModal(); return; }
      if (action === 'new-eval') { openEvalModal(null, target.dataset.objective); return; }
      if (target.dataset.openDomain || target.dataset.openObjective) {
        resetMatrix(target.dataset.openDomain);
        state.selectedCode = target.dataset.openObjective || null;
        renderMatrix();
        switchView('matriz');
        if (target.dataset.openObjective) focusStackedDetail();
        return;
      }
      if (action === 'new-activity') { openActivityModal(); return; }

      if (target.id === 'btn-new-audit') { openAuditModal(); return; }
      if (target.id === 'btn-report-contract') { renderReport('contrato'); return; }
      if (target.id === 'btn-report-exec') { renderReport('ejecutivo'); switchView('informes'); return; }
      if (target.id === 'btn-report-tech') { renderReport('tecnico'); switchView('informes'); return; }
      if (target.id === 'btn-save-conclusions') { saveConclusions(); return; }
      if (target.id === 'btn-print' || target.id === 'btn-print-contract') { window.print(); return; }
      if (target.id === 'btn-export-excel') { exportReportToExcel(); return; }
      if (target.id === 'btn-refresh-history') { loadHistorial().then(renderHistorial).catch((e) => toast('error', 'No se pudo cargar el historial', e.message)); return; }

      if (target.dataset.toggleFinding !== undefined) {
        const card = target.closest('.finding');
        if (card) {
          const open = card.classList.toggle('is-open');
          target.setAttribute('aria-expanded', String(open));
        }
        return;
      }
      if (target.dataset.editEval) { openEvalModal(Number(target.dataset.editEval)); return; }
      if (target.dataset.delEval) {
        deleteEntity(`/evaluaciones/${target.dataset.delEval}`, 'esta evaluación (y su hallazgo asociado)');
        return;
      }
      if (target.dataset.delFinding) {
        deleteEntity(`/hallazgos/${target.dataset.delFinding}`, 'este hallazgo con su recomendación y plan');
        return;
      }
      if (target.dataset.planId) {
        openPlanModal(Number(target.dataset.planId), Number(target.dataset.planEval));
        return;
      }
      if (target.dataset.editActivity) { openActivityModal(Number(target.dataset.editActivity)); return; }
      if (target.dataset.delActivity) {
        deleteEntity(`/cronograma/${target.dataset.delActivity}`, 'esta actividad del cronograma');
        return;
      }
      if (target.dataset.openAudit) {
        selectAudit(Number(target.dataset.openAudit));
        switchView('panel');
        return;
      }
      if (target.dataset.editAudit) { openAuditModal(Number(target.dataset.editAudit)); return; }
      if (target.dataset.delAudit) { deleteAudit(Number(target.dataset.delAudit)); return; }
      if (target.dataset.restoreHistory) { restoreFromHistory(Number(target.dataset.restoreHistory)); }
    });

    const domainSelect = $('#f-dominio');
    if (domainSelect) {
      domainSelect.addEventListener('change', () => {
        fillObjectiveSelect($('#f-objetivo'), domainSelect.value, '');
        objectiveHint();
      });
    }
    const objectiveSelect = $('#f-objetivo');
    if (objectiveSelect) {
      objectiveSelect.addEventListener('change', () => {
        objectiveHint();
        const o = state.objetivos.find((item) => item.codigo === objectiveSelect.value);
        if (o && !state.editEvalId) {
          $('#f-nivel-objetivo').value = String(o.nivel_objetivo_defecto);
          updateGapUI();
        }
      });
    }
    ['#f-nivel-actual', '#f-nivel-objetivo'].forEach((selector) => {
      const el = $(selector);
      el.addEventListener('change', () => {
        el.dataset.manual = 'true';
        updateGapUI();
      });
    });
    ['#f-h-impacto', '#f-h-probabilidad'].forEach((selector) => {
      const el = $(selector);
      if (el) el.addEventListener('change', updateSeveritySuggestion);
    });
    for (const prefijo of ['f-p', 'c', 'p']) {
      $(`#${prefijo}-estado`).addEventListener('change', () => actualizarAvance(prefijo));
    }
    ['#c-nombres', '#c-apellidos'].forEach((selector) => {
      $(selector)?.addEventListener('input', updateActivityResponsable);
    });

    const autocompletar = { audit: completarAuditoria, activity: completarActividad, eval: completarEvaluacion };
    for (const [tipo, completar] of Object.entries(autocompletar)) {
      const boton = $(`#btn-fill-${tipo}`);
      boton.addEventListener('click', () => {
        const mensaje = completar();
        $('[role="status"]', boton.parentElement).textContent = mensaje || 'Revise el borrador antes de guardar.';
      });
    }

    const evalForm = $('#eval-form');
    if (evalForm) evalForm.addEventListener('submit', submitEval);
    const auditForm = $('#audit-form');
    if (auditForm) auditForm.addEventListener('submit', submitAudit);
    const activityForm = $('#activity-form');
    if (activityForm) activityForm.addEventListener('submit', submitActivity);
    const planForm = $('#plan-form');
    if (planForm) planForm.addEventListener('submit', submitPlan);

    $('#a-tipo-auditoria').innerHTML = Object.entries(TIPOS).map(([id, t]) =>
      `<option value="${id}">${esc(t.nombre)}</option>`).join('');
    $('#a-nombre').addEventListener('input', e => { delete e.target.dataset.sugerido; });
    $('#a-tipo-auditoria').addEventListener('change', () => {
      if ($('#a-nombre').dataset.sugerido) {
        $('#a-nombre').value = `${tipoSeleccionado().nombre} · ${$('#a-inicio').value.slice(0, 4)}`;
      }
      mostrarObjetivos();
      syncFechaFinMin();
    });
    $('#a-scope-options').addEventListener('change', actualizarSeleccion);
    for (const id of ['c-nombres', 'c-apellidos']) {
      document.getElementById(id).addEventListener('input', contratoActividad);
    }
    function actualizarCedulaActividad() {
      completarIdentidadPorCedula('c');
      updateActivityResponsable();
      contratoActividad();
    }
    $('#c-cedula').addEventListener('input', actualizarCedulaActividad);
    $('#c-cedula').addEventListener('change', actualizarCedulaActividad);
    function actualizarFormularioAuditoria(event) {
      if (event.target.id === 'a-cedula') completarIdentidadPorCedula('a');
      if (event.target.id === 'a-empresa') {
        updateEmpresaInfo();
        if (event.target.value) $('#a-empresa-anterior').hidden = true;
        limpiarErrorCampo('empresa');
        limpiarErrorCampo('empresa_ruc');
      }
      sincronizarContrato();
    }

    auditForm.addEventListener('input', actualizarFormularioAuditoria);
    auditForm.addEventListener('change', actualizarFormularioAuditoria);
    $('#a-inicio')?.addEventListener('change', () => {
      if (validarDiaHabil($('#a-inicio'), 'fecha_inicio')) syncFechaFinMin();
    });
    $('#a-fin')?.addEventListener('change', () => validarDiaHabil($('#a-fin'), 'fecha_fin'));
    for (const input of [$('#c-inicio'), $('#c-fin')]) {
      input.addEventListener('change', () => {
        if (!input.value) return;
        if (feriado(input.value)) return setFieldError(input.name, errorFecha(input.value));
        input.value = siguienteDiaHabil(input.value);
        if (input.value > input.max) setFieldError(input.name, `El día hábil debe estar dentro de la auditoría, hasta el ${fmtDate(input.max)}.`);
        else limpiarErrorCampo(input.name);
      });
    }
    $('#f-h-fecha')?.addEventListener('change', () => validarDiaHabil($('#f-h-fecha'), 'hallazgo.fecha_deteccion'));
    $('#f-r-fecha')?.addEventListener('change', () => validarDiaHabil($('#f-r-fecha'), 'hallazgo.recomendacion.fecha_compromiso'));
    $('#f-p-cierre')?.addEventListener('change', () => validarDiaHabil($('#f-p-cierre'), 'hallazgo.plan.fecha_cierre'));

    $('#btn-refresh-deleted').addEventListener('click', cargarEliminados);
    $('#deleted-type').addEventListener('change', renderEliminados);
    $('#deleted-search').addEventListener('input', renderEliminados);
    bindMatrix();
    $('#cal-year').addEventListener('change', e => renderAnuario(Number(e.target.value)));
    $('#cal-nav').addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button || button.disabled) return;
      state.calendarMonth = button.id === 'cal-today' ? null
        : addMonthsISO(state.calendarMonth + '-01', button.id === 'cal-prev' ? -1 : 1).slice(0, 7);
      renderCalendar(state.cronograma, state.audit);
    });
    $('#filter-sev')?.addEventListener('change', (e) => { state.filters.sev = e.target.value; renderFindings(); });
    $('#filter-domain-h')?.addEventListener('change', (e) => { state.filters.domainH = e.target.value; renderFindings(); });
    $('#search-findings')?.addEventListener('input', (e) => { state.filters.qH = e.target.value; renderFindings(); });

    $$('dialog.audit-dialog').forEach((dialog) => {
      dialog.addEventListener('input', ({ target }) => {
        if (target.name && target.classList.contains('is-invalid')) limpiarErrorCampo(target.name);
      });
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
      });
    });
  }

  /* --------------------------------- Arranque ------------------------------ */
  function renderSesion(usuario) {
    const chip = $('#session-user');
    const roleEl = $('#session-role');
    const avatar = $('#session-avatar');
    if (!chip || !usuario) return;
    const cuenta = usuario.email;
    const nombre = usuario.nombre || cuenta || 'Usuario';
    chip.hidden = false;
    chip.textContent = nombre;
    chip.title = `Sesión iniciada como ${cuenta || nombre}`;
    if (roleEl) roleEl.textContent = usuario.rol || 'Auditor';
    if (avatar) {
      const iniciales = nombre.trim().split(/\s+/).slice(0, 2).map((p) => p[0] || '').join('').toUpperCase();
      avatar.textContent = iniciales || 'AU';
    }
  }

  async function cargarInicio(auditId) {
    const opciones = { signal: AbortSignal.timeout(20000) };
    const consulta = auditId ? `?auditoria=${auditId}` : '';
    try {
      return await apiFetch('/inicio' + consulta, opciones);
    } catch (error) {
      // Permite publicar la interfaz mientras se actualiza la función cobit.
      if (error.status !== 404 || error.code) throw error;
    }

    const [sesion, dominios, objetivos, empresas, auditorias] = await Promise.all([
      apiFetch('/auth/sesion', opciones),
      apiFetch('/dominios', opciones),
      apiFetch('/objetivos', opciones),
      apiFetch('/empresas', opciones),
      apiFetch('/auditorias', opciones),
    ]);
    const seleccionada = auditorias.find((a) => Number(a.id) === auditId) || auditorias[0];
    const auditoria = seleccionada ? await apiFetch(`/auditorias/${seleccionada.id}`, opciones) : null;
    return { usuario: sesion.usuario, dominios, objetivos, empresas, auditorias, auditoria };
  }

  async function boot() {
    setTheme(document.documentElement.dataset.bsTheme);
    bindEvents();

    let auditId = null;
    try { auditId = Number(localStorage.getItem('cobit-audit-id')) || null; } catch (_) { /* preferencia visual */ }
    const indicador = $('#panel-loading');
    const panel = $('#view-panel');
    try {
      const inicio = await cargarInicio(auditId);
      renderSesion(inicio.usuario);
      aplicarCatalogos(inicio);
      state.auditorias = inicio.auditorias;
      if (inicio.auditoria) aplicarAuditoria(inicio.auditoria);
      else aplicarAlcance(null);
      setApiStatus(true, 'conectada');
      renderAll();
      renderReportPlaceholder();
      if (state.view === 'panel') switchView('panel');
      indicador.hidden = true;
      $('#btn-new-audit').disabled = false;
    } catch (error) {
      indicador.textContent = 'No se pudieron cargar las auditorías. Recargue la página para intentarlo de nuevo.';
      setApiStatus(false, 'sin conexión');
      if (error.status !== 401) toast('error', 'No se pudo iniciar la aplicación', error.message);
    } finally {
      panel.setAttribute('aria-busy', 'false');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
