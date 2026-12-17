/* ============================================================================
 * API REST — Auditoría de TI basada en COBIT 2019
 * Node.js + Express + PostgreSQL (pg)
 * ========================================================================== */
'use strict';

const ES_EDGE_SUPABASE = process.env.COBIT_SUPABASE_EDGE === 'true';
if (!ES_EDGE_SUPABASE) require('dotenv').config({ quiet: true });

const express = require('express');
const path = require('path');
const os = require('node:os');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { Pool, types } = require('pg');
const { esSupabase } = require('./lib/postgres');
const { feriado, errorFecha, siguienteDiaHabil } = require('./public/calendario');
const { TIPOS, TODOS, VERSION, finMinimo, plazo, errorObjetivos, errorRuc, textoContrato } = require('./public/alcance');
const { EMPRESAS, TIPOS_EMPRESA, buscarEmpresa } = require('./lib/empresas');

// Las columnas DATE viajan como 'AAAA-MM-DD' (sin hora ni zona horaria),
// para que el frontend y las comparaciones de fechas sean deterministas.
types.setTypeParser(1082, (value) => value);

const ORDEN_DOMINIO_SQL = `CASE {col}
  WHEN 'EDM' THEN 1 WHEN 'APO' THEN 2 WHEN 'BAI' THEN 3 WHEN 'DSS' THEN 4 WHEN 'MEA' THEN 5 ELSE 6 END`;

const PORT = Number(process.env.PORT || 3000);
// Escucha en todas las interfaces para que otros equipos de la red (o de la
// VPN de Tailscale) puedan abrir la aplicación, no solo localhost.
const HOST = String(process.env.HOST || '0.0.0.0').trim() || '0.0.0.0';
const DATABASE_URL = ES_EDGE_SUPABASE
  ? process.env.SUPABASE_DB_URL
  : process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/auditoria_cobit';
if (!DATABASE_URL) throw new Error('Falta SUPABASE_DB_URL en la función de Supabase.');

const USA_SUPABASE = ES_EDGE_SUPABASE || esSupabase(DATABASE_URL);
const ALOJAMIENTO_PUBLICO = process.env.COBIT_PUBLICO === 'true';
const EVIDENCIAS_EN_POSTGRES = ES_EDGE_SUPABASE || process.env.EVIDENCIAS_EN_POSTGRES === 'true';

// Carpeta donde se guardan los archivos de evidencia subidos desde la interfaz.
const UPLOADS_DIR = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : path.join(__dirname, 'uploads');
if (!ES_EDGE_SUPABASE) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const MAX_ADJUNTO_BYTES = 5 * 1024 * 1024; // 5 MB por archivo
const EXTENSIONES_PERMITIDAS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'zip', 'rar', '7z',
]);

const pool = new Pool({
  connectionString: DATABASE_URL,
  max: ES_EDGE_SUPABASE ? 2 : 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 8000,
});

/* ----------------------------------------------------------------------------
 * Utilidades generales
 * -------------------------------------------------------------------------- */
class ApiError extends Error {
  constructor(status, message, errors = {}, code = null) {
    super(message);
    this.status = status;
    this.errors = errors;
    this.code = code;
  }
}

const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const asyncHandlerTx = (fn) => ah(async (req, res, next) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client, req, res);
    await client.query('COMMIT');
    if (!res.headersSent) res.json(result);
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { /* conexión caída */ }
    next(err);
  } finally {
    client.release();
  }
});

const VALID_DOMAINS = ['EDM', 'APO', 'BAI', 'DSS', 'MEA'];
const VALID_SEVERITIES = ['Crítico', 'Alto', 'Medio', 'Bajo'];
const VALID_LEVELS = ['Bajo', 'Medio', 'Alto'];
const VALID_FINDING_STATES = ['Abierto', 'En proceso', 'Cerrado'];
const VALID_AUDIT_STATES = ['Planificación', 'En ejecución', 'En revisión', 'Cerrada'];
const VALID_PHASES = ['Planificación', 'Ejecución', 'Informe', 'Seguimiento'];
const VALID_ACTIVITY_STATES = ['Pendiente', 'En curso', 'Completada'];
const VALID_PLAN_STATES = ['Pendiente', 'En curso', 'Completado'];

/* ----------------------------------------------------------------------------
 * Autenticación: usuarios, contraseñas y sesiones con cookie httpOnly
 * -------------------------------------------------------------------------- */
const SESION_COOKIE = 'cobit_sesion';
const SESION_HORAS = 8;
const ADMIN_USUARIO = String(process.env.ADMIN_USER || 'admin').trim().toLowerCase();
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || 'Admin123!');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

function verificarPassword(password, almacenado) {
  const partes = String(almacenado || '').split(':');
  if (partes.length !== 3 || partes[0] !== 'scrypt') return false;
  const [, salt, hex] = partes;
  if (!salt || !/^[0-9a-f]+$/i.test(hex)) return false;
  const esperado = Buffer.from(hex, 'hex');
  const calculado = crypto.scryptSync(String(password), salt, esperado.length);
  return esperado.length === calculado.length && crypto.timingSafeEqual(esperado, calculado);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function leerCookie(req, nombre) {
  const crudo = req.headers.cookie || '';
  for (const parte of crudo.split(';')) {
    const separador = parte.indexOf('=');
    if (separador === -1) continue;
    const clave = parte.slice(0, separador).trim();
    if (clave === nombre) {
      try { return decodeURIComponent(parte.slice(separador + 1).trim()); } catch (_) { return null; }
    }
  }
  return null;
}

function cookieSesion(req, token, maxAgeSegundos = SESION_HORAS * 3600) {
  const seguro = ALOJAMIENTO_PUBLICO || req.secure || req.headers['x-forwarded-proto'] === 'https';
  return [
    `${SESION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSegundos}`,
    ...(seguro ? ['Secure'] : []),
  ].join('; ');
}

function tokenSesion(req) {
  if (!ES_EDGE_SUPABASE) return leerCookie(req, SESION_COOKIE);
  const token = req.get('X-Cobit-Session') || '';
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

// Prepara la autenticación y actualiza el esquema de auditorías una vez al iniciar.
let esquemaListo = null;
function asegurarEsquema() {
  if (!esquemaListo) {
    esquemaListo = (async () => {
      if (USA_SUPABASE) {
        const { rows: [esquema] } = await pool.query(
          "SELECT to_regclass('public.auditoria') AS auditoria, to_regclass('public.evidencia_adjunto') AS adjuntos"
        );
        if (!esquema.auditoria || !esquema.adjuntos) {
          throw new Error('Ejecute supabase.sql en el SQL Editor del proyecto Supabase antes de iniciar.');
        }
      }
      if (ES_EDGE_SUPABASE) {
        const { rows: [esquema] } = await pool.query(
          "SELECT to_regclass('public.intento_login') AS intentos"
        );
        if (!esquema.intentos) throw new Error('Ejecute supabase-acceso.sql en el SQL Editor.');
        return;
      }
      await pool.query(`
        CREATE TABLE IF NOT EXISTS usuario (
          id             BIGSERIAL   PRIMARY KEY,
          usuario        VARCHAR(40) NOT NULL UNIQUE,
          nombre         VARCHAR(120) NOT NULL,
          password_hash  TEXT        NOT NULL,
          rol            VARCHAR(20) NOT NULL DEFAULT 'Auditor',
          activo         BOOLEAN     NOT NULL DEFAULT TRUE,
          creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
          actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS sesion (
          token_hash  CHAR(64)    PRIMARY KEY,
          usuario_id  BIGINT      NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
          creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
          expira_en   TIMESTAMPTZ NOT NULL,
          ultimo_uso  TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS idx_sesion_usuario ON sesion(usuario_id);
        CREATE INDEX IF NOT EXISTS idx_sesion_expira ON sesion(expira_en);
      `);
      await pool.query(fs.readFileSync(path.join(__dirname, 'migrations/001-alcance-contrato.sql'), 'utf8'));
      if (EVIDENCIAS_EN_POSTGRES) {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS evidencia_adjunto (
            archivo TEXT PRIMARY KEY,
            nombre_original VARCHAR(255) NOT NULL,
            contenido BYTEA NOT NULL
          )
        `);
      }
      const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM usuario');
      if (rows[0].n === 0) {
        if (USA_SUPABASE && ADMIN_PASSWORD.trim().length < 16) {
          throw new Error('Configure ADMIN_PASSWORD con al menos 16 caracteres antes de iniciar la base Supabase.');
        }
        await pool.query(`
          INSERT INTO usuario (usuario, nombre, password_hash, rol)
          VALUES ($1, $2, $3, 'Administrador')
        `, [ADMIN_USUARIO, 'Administrador del sistema', hashPassword(ADMIN_PASSWORD)]);
      }
    })().catch((error) => {
      esquemaListo = null;
      throw error;
    });
  }
  return esquemaListo;
}

async function usuarioDeSesion(req) {
  const token = tokenSesion(req);
  if (!token) return null;
  const hash = hashToken(token);
  const { rows } = await pool.query(`
    SELECT u.id, u.usuario, u.nombre, u.rol, s.expira_en
    FROM sesion s JOIN usuario u ON u.id = s.usuario_id
    WHERE s.token_hash = $1 AND s.expira_en > now() AND u.activo = TRUE
  `, [hash]);
  if (!rows.length) return null;
  pool.query('UPDATE sesion SET ultimo_uso = now() WHERE token_hash = $1', [hash]).catch(() => {});
  return rows[0];
}

async function crearSesion(usuarioId) {
  const token = crypto.randomBytes(32).toString('hex');
  await pool.query(
    'INSERT INTO sesion (token_hash, usuario_id, expira_en) VALUES ($1,$2, now() + make_interval(hours => $3))',
    [hashToken(token), usuarioId, SESION_HORAS]
  );
  await pool.query('DELETE FROM sesion WHERE expira_en < now()');
  return token;
}

function usuarioPublico(usuario) {
  return {
    id: Number(usuario.id),
    usuario: usuario.usuario,
    nombre: usuario.nombre,
    rol: usuario.rol,
  };
}

const RISK_POINTS = { Bajo: 1, Medio: 2, Alto: 3 };

function severidadEsperada(impacto, probabilidad) {
  const puntos = (RISK_POINTS[impacto] || 0) * (RISK_POINTS[probabilidad] || 0);
  if (puntos === 1) return 'Bajo';
  if (puntos === 2) return 'Medio';
  if (puntos === 3 || puntos === 4) return 'Alto';
  if (puntos === 6 || puntos === 9) return 'Crítico';
  return null;
}

function todayISO() {
  // FECHA_HOY solo se usa en las pruebas automatizadas para fijar el día.
  const fijada = String(process.env.FECHA_HOY || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(fijada)) return fijada;
  const ahora = new Date();
  const local = new Date(ahora.getTime() - ahora.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDateOnly(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const fecha = new Date(Date.UTC(y, m - 1, d));
  if (fecha.getUTCFullYear() !== y || fecha.getUTCMonth() !== m - 1 || fecha.getUTCDate() !== d) return null;
  return value;
}

function addDaysISO(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const fecha = new Date(Date.UTC(y, m - 1, d + days));
  return fecha.toISOString().slice(0, 10);
}

function addMonthsISO(isoDate, months) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const fecha = new Date(Date.UTC(y, m + months, 0));
  fecha.setUTCDate(Math.min(d, fecha.getUTCDate()));
  return fecha.toISOString().slice(0, 10);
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

function enlaceValido(value) {
  if (value === null || value === undefined || value === '') return true;
  if (typeof value !== 'string' || value.trim().length > 500 || !/^https?:\/\/[^\s/]+/i.test(value.trim())) return false;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch (_) {
    return false;
  }
}

function nombreCompleto(nombres, apellidos) {
  return `${String(nombres || '').trim()} ${String(apellidos || '').trim()}`.replace(/\s+/g, ' ').trim();
}

/* ----------------------------------------------------------------------------
 * Adjuntos de evidencia (archivo o enlace a Drive)
 * -------------------------------------------------------------------------- */
function decodificarDataUrl(dataUrl) {
  const match = /^data:([\w./+-]+);base64,(.+)$/s.exec(String(dataUrl || ''));
  if (!match) return null;
  const contenido = Buffer.from(match[2], 'base64');
  if (!contenido.length || contenido.toString('base64') !== match[2]) return null;
  return { mime: match[1], contenido };
}

function limpiarNombreArchivo(nombre) {
  return String(nombre || 'evidencia')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .slice(-120) || 'evidencia';
}

/**
 * Procesa un adjunto recibido como { nombre, dataUrl }.
 * Devuelve { archivo, archivo_nombre, error }.
 */
async function guardarAdjunto(client, adjunto) {
  if (adjunto == null) {
    return { archivo: null, archivo_nombre: null, error: null };
  }
  const nombreOriginal = String(adjunto.nombre || 'evidencia');
  const extension = nombreOriginal.includes('.')
    ? nombreOriginal.split('.').pop().toLowerCase()
    : '';
  if (!EXTENSIONES_PERMITIDAS.has(extension)) {
    return { archivo: null, archivo_nombre: null, error: `Tipo de archivo no permitido (.${extension || 'sin extensión'}).` };
  }
  const decodificado = decodificarDataUrl(adjunto.dataUrl);
  if (!decodificado) {
    return { archivo: null, archivo_nombre: null, error: 'El archivo adjunto no tiene un formato válido.' };
  }
  if (decodificado.contenido.length > MAX_ADJUNTO_BYTES) {
    return { archivo: null, archivo_nombre: null, error: 'El archivo supera el tamaño máximo de 5 MB.' };
  }
  const seguro = limpiarNombreArchivo(nombreOriginal);
  const nombreFisico = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${seguro}`;
  const nombreGuardado = nombreOriginal.slice(0, 255);
  if (EVIDENCIAS_EN_POSTGRES) {
    await client.query('INSERT INTO evidencia_adjunto (archivo, nombre_original, contenido) VALUES ($1,$2,$3)',
      [nombreFisico, nombreGuardado, decodificado.contenido]);
  } else {
    fs.writeFileSync(path.join(UPLOADS_DIR, nombreFisico), decodificado.contenido);
  }
  return { archivo: '/uploads/' + nombreFisico, archivo_nombre: nombreGuardado, error: null };
}

function normalizarEnlace(value) {
  if (value === null || value === undefined) return null;
  const texto = String(value).trim();
  return texto || null;
}

/* ----------------------------------------------------------------------------
 * Código automático de auditoría y bitácora de cambios
 * -------------------------------------------------------------------------- */
async function siguienteCodigoAuditoria(executor) {
  const year = new Date().getFullYear();
  const prefijo = `AUD-${year}-`;
  const { rows } = await executor.query(
    `SELECT codigo FROM auditoria WHERE codigo LIKE $1 ORDER BY codigo DESC`, [`${prefijo}%`]
  );
  let maximo = 0;
  rows.forEach(({ codigo }) => {
    const parte = codigo.slice(prefijo.length);
    if (/^\d+$/.test(parte)) maximo = Math.max(maximo, Number(parte));
  });
  return `${prefijo}${String(maximo + 1).padStart(3, '0')}`;
}

function actorDesde(audit, req) {
  const headerNombre = req?.get?.('X-Auditor-Nombre');
  const headerCedula = req?.get?.('X-Auditor-Cedula');
  if (audit && audit.auditor_lider) {
    return { nombre: audit.auditor_lider, cedula: audit.auditor_cedula || null };
  }
  if (headerNombre) return { nombre: headerNombre, cedula: headerCedula || null };
  return { nombre: 'Usuario del sistema', cedula: null };
}

async function registrarHistorial(executor, { auditoriaId = null, entidad, entidadId = null, accion, descripcion, actor, detalles = null }) {
  const quien = actor && actor.nombre ? actor : { nombre: 'Usuario del sistema', cedula: null };
  await executor.query(`
    INSERT INTO historial (auditoria_id, entidad, entidad_id, accion, descripcion,
                           actor_nombre, actor_cedula, detalles)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
  `, [auditoriaId, entidad, entidadId, accion, descripcion, quien.nombre,
    quien.cedula || null, detalles ? JSON.stringify(detalles) : null]);
}


function numeroIngresado(value) {
  if (typeof value === 'number') return value;
  return typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
}

function toLevel(value) {
  const n = numeroIngresado(value);
  return Number.isInteger(n) && n >= 0 && n <= 5 ? n : null;
}

/* ----------------------------------------------------------------------------
 * Validación de textos "con sentido".
 * Rechaza vacíos, solo espacios, solo símbolos/dígitos, cadenas repetitivas,
 * secuencias de teclado y textos de relleno.
 * -------------------------------------------------------------------------- */
const PLACEHOLDERS = new Set([
  'prueba', 'test', 'testing', 'texto', 'texto de prueba', 'sin datos', 'sin informacion',
  'ninguno', 'ninguna', 'nada', 'n/a', 'na', 'xxx', 'asd', 'asdf', 'hola', '123',
  'lorem ipsum', 'lorem', 'ejemplo', 'ejemplo de texto', 'descripcion', 'descripción',
]);

const KEYBOARD_SEQUENCES = ['asdf', 'sdfg', 'dfgh', 'fghj', 'qwer', 'wert', 'erty', 'rtyu',
  'zxcv', 'xcvb', 'cvbn', '1234', '2345', '3456', '4567', '5678', '6789'];

function isMeaningfulText(raw, { minLength, minWords = 1, minDistinctLetters = 5 }) {
  if (typeof raw !== 'string') return { ok: false, reason: 'El campo es obligatorio.' };
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length === 0) return { ok: false, reason: 'El campo no puede estar vacío.' };
  if (/^[\s\p{P}\p{S}\d]+$/u.test(text)) {
    return { ok: false, reason: 'Debe contener texto descriptivo, no solo números o símbolos.' };
  }
  if (text.length < minLength) {
    return { ok: false, reason: `Debe tener al menos ${minLength} caracteres (actual: ${text.length}).` };
  }

  const normalized = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (PLACEHOLDERS.has(normalized)) {
    return { ok: false, reason: 'El texto es un relleno; describa la situación real.' };
  }
  if (KEYBOARD_SEQUENCES.some((seq) => normalized.includes(seq))) {
    return { ok: false, reason: 'El texto contiene secuencias sin sentido (por ejemplo "asdf").' };
  }

  const words = text.match(/[\p{L}\p{N}]+/gu) || [];
  if (words.length < minWords) {
    return { ok: false, reason: `Escriba al menos ${minWords} palabra(s) significativa(s).` };
  }
  if (words.length >= 3 && new Set(words.map((w) => w.toLowerCase())).size === 1) {
    return { ok: false, reason: 'El texto repite la misma palabra; aporte información real.' };
  }

  const letters = normalized.replace(/[^a-z]/g, '');
  if (new Set(letters).size < minDistinctLetters) {
    return { ok: false, reason: 'El texto no parece una descripción real (muy poca variedad de letras).' };
  }
  const vowels = (letters.match(/[aeiou]/g) || []).length;
  if (vowels < Math.max(2, Math.floor(letters.length * 0.2))) {
    return { ok: false, reason: 'El texto no parece una descripción legible.' };
  }
  if (/(.)\1{4,}/u.test(normalized)) {
    return { ok: false, reason: 'El texto contiene caracteres repetidos de forma anómala.' };
  }
  return { ok: true, value: text };
}

function checkText(errors, key, value, rule) {
  const result = isMeaningfulText(value, rule);
  if (!result.ok) errors[key] = result.reason;
  else if (result.value.length > rule.maxLength) errors[key] = `Use como máximo ${rule.maxLength} caracteres.`;
  return result.ok ? result.value : (typeof value === 'string' ? value.trim() : '');
}

/* ----------------------------------------------------------------------------
 * Validación de una evaluación + hallazgo + recomendación + plan
 * -------------------------------------------------------------------------- */
function validateEvaluacionPayload(body, audit) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = {};
  const data = {};

  const objetivoCodigo = String(b.objetivo_codigo || '').trim().toUpperCase();
  if (!/^(EDM|APO|BAI|DSS|MEA)\d{2}$/.test(objetivoCodigo)) {
    errors.objetivo_codigo = 'Seleccione un objetivo COBIT 2019 válido.';
  }
  if (!errors.objetivo_codigo && !audit.objetivos_alcance.includes(objetivoCodigo)) {
    errors.objetivo_codigo = 'El objetivo está fuera del alcance contratado para esta auditoría.';
  }
  data.objetivo_codigo = objetivoCodigo;

  const dominioCodigo = String(b.dominio_codigo || objetivoCodigo.slice(0, 3)).trim().toUpperCase();
  if (!VALID_DOMAINS.includes(dominioCodigo)) {
    errors.dominio_codigo = 'Seleccione un dominio COBIT válido.';
  } else if (objetivoCodigo && dominioCodigo !== objetivoCodigo.slice(0, 3)) {
    errors.dominio_codigo = 'El objetivo seleccionado no pertenece a ese dominio.';
  }
  data.dominio_codigo = dominioCodigo;

  const nivelActual = toLevel(b.nivel_actual);
  const nivelObjetivo = toLevel(b.nivel_objetivo);
  if (nivelActual === null) errors.nivel_actual = 'Indique un nivel actual entero entre 0 y 5.';
  if (nivelObjetivo === null) errors.nivel_objetivo = 'Indique un nivel objetivo entero entre 0 y 5.';
  if (nivelActual !== null && nivelObjetivo !== null && nivelActual > nivelObjetivo) {
    errors.nivel_actual = 'El nivel actual no puede superar el nivel objetivo.';
  }
  data.nivel_actual = nivelActual;
  data.nivel_objetivo = nivelObjetivo;

  data.justificacion = checkText(errors, 'justificacion', b.justificacion,
    { minLength: 30, minWords: 5, maxLength: 2000 });
  data.evidencia = checkText(errors, 'evidencia', b.evidencia,
    { minLength: 30, minWords: 5, maxLength: 2000 });

  // Evidencia complementaria: enlace a Drive u otra URL y archivo adjunto.
  if (!enlaceValido(b.evidencia_enlace)) {
    errors.evidencia_enlace = 'Indique una URL válida con http:// o https:// de hasta 500 caracteres.';
  }
  data.evidencia_enlace = normalizarEnlace(b.evidencia_enlace);
  data.evidencia_adjunto = b.evidencia_adjunto ?? null;

  const validGap = nivelActual !== null && nivelObjetivo !== null && !errors.nivel_actual && !errors.nivel_objetivo;
  const brecha = validGap ? nivelObjetivo - nivelActual : null;
  data.brecha = brecha;

  const h = b.hallazgo && typeof b.hallazgo === 'object' ? b.hallazgo : null;
  const hasFindingPayload = h && Object.keys(h).some((k) => {
    const v = h[k];
    return v !== null && v !== undefined && v !== '' && !(typeof v === 'object' && Object.keys(v).length === 0);
  });

  if (validGap && brecha > 0) {
    if (!h) {
      errors.hallazgo = 'La brecha es positiva: registre obligatoriamente un hallazgo, una recomendación y un plan de acción.';
    } else {
      const hErrors = {};
      const hallazgo = {};
      hallazgo.titulo = checkText(hErrors, 'titulo', h.titulo, { minLength: 12, minWords: 3, maxLength: 160 });
      hallazgo.descripcion = checkText(hErrors, 'descripcion', h.descripcion, { minLength: 40, minWords: 6, maxLength: 3000 });
      // Clientes anteriores podían adjuntar evidencia propia al hallazgo.
      if (h.evidencia != null) {
        hallazgo.evidencia = checkText(hErrors, 'evidencia', h.evidencia, { minLength: 30, minWords: 5, maxLength: 2000 });
      }

      if (!enlaceValido(h.evidencia_enlace)) {
        hErrors.evidencia_enlace = 'Indique una URL válida con http:// o https:// de hasta 500 caracteres.';
      }
      if (h.evidencia_enlace !== undefined) hallazgo.evidencia_enlace = normalizarEnlace(h.evidencia_enlace);
      hallazgo.evidencia_adjunto = h.evidencia_adjunto ?? null;

      const impacto = String(h.impacto || '').trim();
      const probabilidad = String(h.probabilidad || '').trim();
      const severidad = String(h.severidad || '').trim();
      if (!VALID_LEVELS.includes(impacto)) hErrors.impacto = 'Seleccione el impacto (Bajo, Medio o Alto).';
      if (!VALID_LEVELS.includes(probabilidad)) hErrors.probabilidad = 'Seleccione la probabilidad (Bajo, Medio o Alto).';
      if (!VALID_SEVERITIES.includes(severidad)) hErrors.severidad = 'Seleccione la severidad del hallazgo.';
      if (VALID_LEVELS.includes(impacto) && VALID_LEVELS.includes(probabilidad) && VALID_SEVERITIES.includes(severidad)) {
        const esperada = severidadEsperada(impacto, probabilidad);
        if (severidad !== esperada) {
          hErrors.severidad = `Severidad incoherente: Impacto ${impacto} × Probabilidad ${probabilidad} corresponde a "${esperada}".`;
        }
      }
      hallazgo.impacto = impacto;
      hallazgo.probabilidad = probabilidad;
      hallazgo.severidad = severidad;

      const estado = String(h.estado || 'Abierto').trim();
      if (!VALID_FINDING_STATES.includes(estado)) hErrors.estado = 'Estado de hallazgo no válido.';
      hallazgo.estado = estado;

      const hoy = todayISO();
      let fechaDeteccion = h.fecha_deteccion ? parseDateOnly(String(h.fecha_deteccion)) : hoy;
      if (!fechaDeteccion) {
        hErrors.fecha_deteccion = 'Fecha de detección no válida (formato AAAA-MM-DD).';
        fechaDeteccion = hoy;
      } else if (fechaDeteccion < audit.fecha_inicio) {
        hErrors.fecha_deteccion = `La detección no puede ser anterior al inicio de la auditoría (${audit.fecha_inicio}).`;
      } else if (fechaDeteccion > hoy) {
        hErrors.fecha_deteccion = 'La fecha de detección no puede estar en el futuro.';
      } else if (errorFecha(fechaDeteccion)) {
        hErrors.fecha_deteccion = errorFecha(fechaDeteccion);
      }
      hallazgo.fecha_deteccion = fechaDeteccion;

      // Recomendación. El responsable es siempre el auditor líder de la sesión.
      const r = h.recomendacion && typeof h.recomendacion === 'object' ? h.recomendacion : null;
      if (!r) {
        hErrors.recomendacion = 'La recomendación es obligatoria cuando existe un hallazgo.';
      } else {
        const rErrors = {};
        const reco = {};
        reco.descripcion = checkText(rErrors, 'descripcion', r.descripcion, { minLength: 40, minWords: 6, maxLength: 2000 });
        reco.responsable = audit.auditor_lider;
        const fechaCompromiso = parseDateOnly(String(r.fecha_compromiso || ''));
        if (!fechaCompromiso) {
          rErrors.fecha_compromiso = 'Indique una fecha de compromiso válida.';
        } else if (fechaCompromiso < hoy) {
          rErrors.fecha_compromiso = 'La fecha de compromiso no puede ser anterior a hoy.';
        } else if (fechaCompromiso < audit.fecha_inicio) {
          rErrors.fecha_compromiso = `La fecha de compromiso no puede ser anterior al inicio de la auditoría (${audit.fecha_inicio}).`;
        } else if (errorFecha(fechaCompromiso)) {
          rErrors.fecha_compromiso = errorFecha(fechaCompromiso);
        }
        reco.fecha_compromiso = fechaCompromiso;
        if (Object.keys(rErrors).length) hErrors.recomendacion = rErrors;
        hallazgo.recomendacion = reco;
      }

      // Plan de acción. La fecha de inicio es la misma fecha de detección.
      const p = h.plan && typeof h.plan === 'object' ? h.plan : null;
      if (!p) {
        hErrors.plan = 'El plan de acción es obligatorio cuando existe un hallazgo.';
      } else {
        const pErrors = {};
        const plan = {};
        plan.descripcion = checkText(pErrors, 'descripcion', p.descripcion, { minLength: 40, minWords: 6, maxLength: 2000 });
        plan.responsable = audit.auditor_lider;

        const fechaInicio = hallazgo.fecha_deteccion;
        const fechaCierre = parseDateOnly(String(p.fecha_cierre || ''));
        const hoy = todayISO();

        if (!fechaInicio) {
          pErrors.fecha_inicio = 'Indique la fecha de detección e inicio del plan.';
        } else if (fechaInicio < audit.fecha_inicio) {
          pErrors.fecha_inicio = `El plan no puede iniciar antes de la auditoría (${audit.fecha_inicio}).`;
        }

        if (!fechaCierre) {
          pErrors.fecha_cierre = 'Indique una fecha de cierre válida.';
        } else if (fechaCierre < hoy) {
          pErrors.fecha_cierre = 'La fecha de cierre no puede ser anterior a la fecha actual.';
        } else if (fechaCierre < audit.fecha_inicio) {
          pErrors.fecha_cierre = `La fecha de cierre no puede ser anterior al inicio de la auditoría (${audit.fecha_inicio}).`;
        } else if (fechaInicio && fechaCierre < fechaInicio) {
          pErrors.fecha_cierre = 'La fecha de cierre no puede ser anterior a la fecha de detección e inicio del plan.';
        } else if (errorFecha(fechaCierre)) {
          pErrors.fecha_cierre = errorFecha(fechaCierre);
        }
        plan.fecha_inicio = fechaInicio;
        plan.fecha_cierre = fechaCierre;

        const estadoPlan = String(p.estado || 'Pendiente').trim();
        if (!VALID_PLAN_STATES.includes(estadoPlan)) pErrors.estado = 'Estado del plan no válido.';
        let avance = p.avance === undefined || p.avance === '' ? 0 : numeroIngresado(p.avance);
        if (!Number.isInteger(avance) || avance < 0 || avance > 100) {
          pErrors.avance = 'El avance debe ser un entero entre 0 y 100.';
          avance = 0;
        }
        // El avance se deriva del estado del plan.
        if (estadoPlan === 'Completado') avance = 100;
        if (estadoPlan === 'Pendiente') avance = 0;
        plan.estado = estadoPlan;
        plan.avance = avance;

        if (fechaCompromisoValida(hallazgo) && fechaCierre) {
          const compromiso = hallazgo.recomendacion.fecha_compromiso;
          if (compromiso > fechaCierre) {
            pErrors.fecha_cierre = 'La fecha de cierre del plan debe ser igual o posterior a la fecha de compromiso de la recomendación.';
          }
        }
        if (Object.keys(pErrors).length) hErrors.plan = pErrors;
        hallazgo.plan = plan;
      }

      if (Object.keys(hErrors).length) errors.hallazgo = hErrors;
      data.hallazgo = hallazgo;
    }
  } else if (validGap && brecha <= 0 && hasFindingPayload) {
    errors.hallazgo = 'El nivel actual cubre o supera el objetivo: no se permite registrar hallazgos de incumplimiento.';
  }

  return { errors, data };
}


function fechaCompromisoValida(hallazgo) {
  return Boolean(hallazgo && hallazgo.recomendacion && hallazgo.recomendacion.fecha_compromiso);
}

/* ----------------------------------------------------------------------------
 * Validación de auditoría y cronograma
 * -------------------------------------------------------------------------- */
function validarNombrePersona(errors, key, value, etiqueta) {
  const texto = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (!texto) {
    errors[key] = `Indique ${etiqueta}.`;
    return '';
  }
  if (!/^[\p{L}][\p{L}\s'.-]{1,79}$/u.test(texto)) {
    errors[key] = `${etiqueta} solo debe contener letras (sin números ni símbolos).`;
    return texto;
  }
  const letras = texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z]/g, '');
  if (letras.length < 2) {
    errors[key] = `${etiqueta} es demasiado corto.`;
  }
  return texto;
}

function contratoAceptado(data, usuario) {
  return {
    version: VERSION, texto: textoContrato(data), acepta_datos: true,
    aceptado_en: new Date().toISOString(), aceptado_por: usuario.usuario, usuario_id: usuario.id,
  };
}

function validateAuditoriaPayload(body, usuario, existing = null) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = {};
  const data = {};
  const hoy = todayISO();
  const limiteFuturo = addMonthsISO(hoy, 3);
  const esEdicion = Boolean(existing);

  const codigo = String(b.codigo || (existing ? existing.codigo : '')).trim().toUpperCase();
  if (codigo && !/^AUD-[0-9]{4}-[A-Z0-9][A-Z0-9-]{1,14}$/.test(codigo)) {
    errors.codigo = 'Use el formato AUD-AAAA-CODIGO (por ejemplo AUD-2026-001).';
  } else if (esEdicion && codigo !== existing.codigo) {
    errors.codigo = 'El código se genera automáticamente y no puede modificarse.';
  }
  data.codigo = codigo;
  data.nombre = checkText(errors, 'nombre', b.nombre, { minLength: 8, minWords: 2, maxLength: 160 });
  data.area_auditada = checkText(errors, 'area_auditada', b.area_auditada, { minLength: 4, minWords: 1, minDistinctLetters: 3, maxLength: 160 });

  // Empresa real del Ecuador: el tipo y el sector se derivan del catálogo.
  const empresaIngresada = String(b.empresa || '').trim();
  const empresaCatalogo = buscarEmpresa(empresaIngresada);
  const mismaEmpresa = existing?.empresa === empresaIngresada;
  if (!empresaIngresada) {
    errors.empresa = 'Seleccione la empresa u organización auditada.';
  } else if (!empresaCatalogo || (!mismaEmpresa && empresaCatalogo.nombre.toLowerCase() !== empresaIngresada.toLowerCase())) {
    errors.empresa = 'Seleccione una empresa del listado.';
  }
  // Conserva la identidad de contratos existentes en actualizaciones ajenas a la empresa.
  data.empresa = mismaEmpresa ? existing.empresa : (empresaCatalogo?.nombre || empresaIngresada);
  data.empresa_tipo = empresaCatalogo ? empresaCatalogo.tipo : '';
  data.empresa_sector = empresaCatalogo ? empresaCatalogo.sector : null;

  data.auditor_nombres = validarNombrePersona(errors, 'auditor_nombres', b.auditor_nombres, 'los nombres del auditor');
  data.auditor_apellidos = validarNombrePersona(errors, 'auditor_apellidos', b.auditor_apellidos, 'los apellidos del auditor');

  const cedula = typeof b.auditor_cedula === 'string' ? b.auditor_cedula.trim() : '';
  if (!cedula) {
    errors.auditor_cedula = 'Indique la cédula del auditor.';
  } else if (!cedulaValida(cedula)) {
    errors.auditor_cedula = 'La cédula no es válida (debe tener 10 dígitos con verificador correcto).';
  }
  data.auditor_cedula = cedula;
  data.auditor_lider = nombreCompleto(data.auditor_nombres, data.auditor_apellidos);
  if (data.auditor_lider.length > 120) errors.auditor_apellidos = 'El nombre completo del responsable admite hasta 120 caracteres.';

  data.alcance = checkText(errors, 'alcance', b.alcance, { minLength: 30, minWords: 5, maxLength: 2000 });

  data.tipo_auditoria = b.tipo_auditoria === undefined ? existing?.tipo_auditoria : b.tipo_auditoria;
  const tipo = typeof data.tipo_auditoria === 'string' && Object.hasOwn(TIPOS, data.tipo_auditoria)
    ? TIPOS[data.tipo_auditoria] : null;
  const mismoTipo = existing && existing.tipo_auditoria === data.tipo_auditoria;
  if (!tipo) {
    errors.tipo_auditoria = 'Seleccione un tipo de auditoría válido.';
  } else {
    const seleccion = b.objetivos_alcance === undefined
      ? (mismoTipo ? existing.objetivos_alcance : tipo.sugeridos) : b.objetivos_alcance;
    const error = errorObjetivos(tipo, seleccion);
    if (error) errors.objetivos_alcance = error;
    else data.objetivos_alcance = TODOS.filter(c => seleccion.includes(c));
  }
  const rucGuardado = mismaEmpresa ? existing.empresa_ruc : null;
  data.empresa_ruc = b.empresa_ruc === undefined
    ? (rucGuardado || empresaCatalogo?.ruc || '')
    : (typeof b.empresa_ruc === 'string' ? b.empresa_ruc.trim() : '');
  const rucInvalido = errorRuc(data.empresa_ruc);
  if (rucInvalido) errors.empresa_ruc = rucInvalido;
  else if (empresaCatalogo?.ruc && data.empresa_ruc !== empresaCatalogo.ruc
      && (b.empresa_ruc !== undefined || !rucGuardado)) {
    errors.empresa_ruc = 'El RUC no corresponde a esta empresa. Actualice el formulario.';
  }

  const fechaInicio = parseDateOnly(String(b.fecha_inicio || ''));
  const minimo = finMinimo(fechaInicio, tipo);
  const fechaFin = b.fecha_fin === undefined && !existing ? minimo : parseDateOnly(String(b.fecha_fin || ''));
  const inicioSinCambios = esEdicion && fechaInicio === existing.fecha_inicio;
  const finSinCambios = esEdicion && fechaFin === existing.fecha_fin;

  if (!fechaInicio) {
    errors.fecha_inicio = 'Indique una fecha de inicio válida (AAAA-MM-DD).';
  } else if (!inicioSinCambios) {
    if (fechaInicio < hoy) {
      errors.fecha_inicio = 'La fecha de inicio no puede ser anterior a la fecha actual.';
    } else if (fechaInicio > limiteFuturo) {
      errors.fecha_inicio = 'La fecha de inicio no puede superar los 3 meses desde hoy.';
    } else if (errorFecha(fechaInicio)) {
      errors.fecha_inicio = errorFecha(fechaInicio);
    }
  }

  if (!fechaFin) {
    errors.fecha_fin = 'Indique una fecha de fin válida (AAAA-MM-DD).';
  } else if (fechaInicio && fechaFin < fechaInicio) {
    errors.fecha_fin = 'La fecha de fin no puede ser anterior a la fecha de inicio.';
  } else if (!(finSinCambios && inicioSinCambios && mismoTipo) && fechaInicio) {
    if (errorFecha(fechaFin)) {
      errors.fecha_fin = errorFecha(fechaFin);
    } else if (minimo && fechaFin < minimo) {
      errors.fecha_fin = `El mínimo es de ${plazo(tipo)}. Elija el ${minimo.split('-').reverse().join('/')} o una fecha posterior.`;
    }
  }
  data.fecha_inicio = fechaInicio;
  data.fecha_fin = fechaFin;
  if (tipo && !errors.objetivos_alcance) {
    const anterior = existing?.contrato;
    if (anterior && anterior.texto === textoContrato(data)) {
      data.contrato = anterior;
    } else if (b.acepta_datos === true) {
      data.contrato = contratoAceptado(data, usuario);
    } else {
      errors.acepta_datos = 'Revise el contrato y acepte el tratamiento de datos para continuar.';
    }
  }

  const estado = String(b.estado || (existing ? existing.estado : 'Planificación')).trim();
  if (!VALID_AUDIT_STATES.includes(estado)) errors.estado = 'Estado de auditoría no válido.';
  if (!esEdicion && estado === 'Cerrada') {
    errors.estado = 'Registre al menos una evaluación antes de cerrar la auditoría.';
  }
  data.estado = estado;

  // El formulario general no envía las conclusiones. Solo un valor explícito las modifica.
  for (const campo of ['conclusion_ejecutiva', 'conclusion_tecnica']) {
    const valor = b[campo] === undefined ? existing?.[campo] : b[campo];
    if (valor != null && typeof valor !== 'string') errors[campo] = 'Ingrese texto para la conclusión.';
    data[campo] = typeof valor === 'string' ? valor.trim() || null : null;
  }

  if (data.conclusion_ejecutiva && data.conclusion_ejecutiva.length > 4000) {
    errors.conclusion_ejecutiva = 'La conclusión ejecutiva no puede superar 4000 caracteres.';
  }
  if (data.conclusion_tecnica && data.conclusion_tecnica.length > 8000) {
    errors.conclusion_tecnica = 'La conclusión técnica no puede superar 8000 caracteres.';
  }

  return { errors, data };
}


function validateActividadPayload(body, audit) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = {};
  const data = {};

  const fase = String(b.fase || '').trim();
  if (!VALID_PHASES.includes(fase)) errors.fase = 'Seleccione una fase válida.';
  data.fase = fase;
  data.actividad = checkText(errors, 'actividad', b.actividad, { minLength: 10, minWords: 3, maxLength: 220 });
  // El responsable es siempre el auditor líder de la auditoría activa.
  data.responsable = audit.auditor_lider;

  const inicioIngresado = parseDateOnly(String(b.fecha_inicio || ''));
  const finIngresado = parseDateOnly(String(b.fecha_fin || ''));
  if (!inicioIngresado) {
    errors.fecha_inicio = 'Indique una fecha de inicio válida.';
  }
  if (!finIngresado) {
    errors.fecha_fin = 'Indique una fecha de fin válida.';
  }

  // Conservar el ajuste de fin de semana, pero no aceptar un feriado explícito.
  const inicio = siguienteDiaHabil(inicioIngresado);
  const fin = siguienteDiaHabil(finIngresado);

  if (inicio) {
    if (inicio < audit.fecha_inicio) {
      errors.fecha_inicio = `La actividad no puede iniciar antes de la auditoría (${audit.fecha_inicio}).`;
    } else if (inicio > audit.fecha_fin) {
      errors.fecha_inicio = `La actividad no puede iniciar después de la auditoría (${audit.fecha_fin}).`;
    }
  }
  if (fin) {
    if (inicio && finIngresado < inicioIngresado) {
      errors.fecha_fin = 'La fecha de fin no puede ser anterior a la fecha de inicio.';
    } else if (fin > audit.fecha_fin) {
      errors.fecha_fin = `La actividad no puede terminar después de la auditoría (${audit.fecha_fin}).`;
    }
  }
  if (feriado(inicioIngresado)) errors.fecha_inicio = errorFecha(inicioIngresado);
  if (feriado(finIngresado)) errors.fecha_fin = errorFecha(finIngresado);
  data.fecha_inicio = inicio;
  data.fecha_fin = fin;

  const estado = String(b.estado || 'Pendiente').trim();
  if (!VALID_ACTIVITY_STATES.includes(estado)) errors.estado = 'Estado de actividad no válido.';
  let avance = b.avance === undefined || b.avance === '' ? 0 : numeroIngresado(b.avance);
  if (!Number.isInteger(avance) || avance < 0 || avance > 100) {
    errors.avance = 'El avance debe ser un entero entre 0 y 100.';
    avance = 0;
  }
  if (estado === 'Completada') avance = 100;
  if (estado === 'Pendiente') avance = 0;
  data.estado = estado;
  data.avance = avance;

  const orden = b.orden === undefined || b.orden === '' ? 1 : numeroIngresado(b.orden);
  if (!Number.isInteger(orden) || orden < 1 || orden > 99) {
    errors.orden = 'El orden debe ser un entero entre 1 y 99.';
    data.orden = 1;
  } else {
    data.orden = orden;
  }

  return { errors, data };
}


/* ----------------------------------------------------------------------------
 * Consultas reutilizables
 * -------------------------------------------------------------------------- */
const SQL_EVALUACIONES = `
  SELECT e.id, e.auditoria_id, e.dominio_codigo, e.objetivo_codigo,
         e.nivel_actual, e.nivel_objetivo, e.brecha, e.justificacion, e.evidencia,
         e.evidencia_enlace, e.evidencia_archivo, e.evidencia_archivo_nombre,
         e.creado_en, e.actualizado_en,
         o.nombre AS objetivo_nombre,
         d.nombre AS dominio_nombre, d.tipo AS dominio_tipo,
         h.id AS h_id, h.codigo AS h_codigo, h.titulo AS h_titulo,
         h.descripcion AS h_descripcion, h.severidad AS h_severidad,
         h.impacto AS h_impacto, h.probabilidad AS h_probabilidad,
         h.evidencia AS h_evidencia,
         h.evidencia_enlace AS h_evidencia_enlace,
         h.evidencia_archivo AS h_evidencia_archivo,
         h.evidencia_archivo_nombre AS h_evidencia_archivo_nombre,
         h.estado AS h_estado,
         h.fecha_deteccion AS h_fecha_deteccion,
         r.id AS r_id, r.descripcion AS r_descripcion,
         r.responsable AS r_responsable, r.fecha_compromiso AS r_fecha_compromiso,
         p.id AS p_id, p.descripcion AS p_descripcion, p.responsable AS p_responsable,
         p.fecha_inicio AS p_fecha_inicio, p.fecha_cierre AS p_fecha_cierre,
         p.estado AS p_estado, p.avance AS p_avance
  FROM evaluacion e
  JOIN objetivo o ON o.codigo = e.objetivo_codigo
  JOIN dominio d ON d.codigo = e.dominio_codigo
  LEFT JOIN hallazgo h ON h.evaluacion_id = e.id AND h.eliminado_en IS NULL
  LEFT JOIN recomendacion r ON r.hallazgo_id = h.id
  LEFT JOIN plan_accion p ON p.hallazgo_id = h.id
  WHERE e.auditoria_id = $1 AND e.eliminado_en IS NULL
`;

function mapEvaluacion(row) {
  const hallazgo = row.h_id ? {
    id: Number(row.h_id),
    codigo: row.h_codigo,
    titulo: row.h_titulo,
    descripcion: row.h_descripcion,
    severidad: row.h_severidad,
    impacto: row.h_impacto,
    probabilidad: row.h_probabilidad,
    evidencia: row.h_evidencia,
    evidencia_enlace: row.h_evidencia_enlace || null,
    evidencia_archivo: row.h_evidencia_archivo || null,
    evidencia_archivo_nombre: row.h_evidencia_archivo_nombre || null,
    estado: row.h_estado,
    fecha_deteccion: row.h_fecha_deteccion,
    recomendacion: row.r_id ? {
      id: Number(row.r_id),
      descripcion: row.r_descripcion,
      responsable: row.r_responsable,
      fecha_compromiso: row.r_fecha_compromiso,
    } : null,
    plan: row.p_id ? {
      id: Number(row.p_id),
      descripcion: row.p_descripcion,
      responsable: row.p_responsable,
      fecha_inicio: row.p_fecha_inicio,
      fecha_cierre: row.p_fecha_cierre,
      estado: row.p_estado,
      avance: Number(row.p_avance),
    } : null,
  } : null;

  return {
    id: Number(row.id),
    auditoria_id: Number(row.auditoria_id),
    dominio_codigo: row.dominio_codigo,
    dominio_nombre: row.dominio_nombre,
    dominio_tipo: row.dominio_tipo,
    objetivo_codigo: row.objetivo_codigo,
    objetivo_nombre: row.objetivo_nombre,
    nivel_actual: Number(row.nivel_actual),
    nivel_objetivo: Number(row.nivel_objetivo),
    brecha: Number(row.brecha),
    justificacion: row.justificacion,
    evidencia: row.evidencia,
    evidencia_enlace: row.evidencia_enlace || null,
    evidencia_archivo: row.evidencia_archivo || null,
    evidencia_archivo_nombre: row.evidencia_archivo_nombre || null,
    hallazgo,
    creado_en: row.creado_en,
    actualizado_en: row.actualizado_en,
  };
}

async function fetchEvaluaciones(executor, auditoriaId) {
  const orden = ORDEN_DOMINIO_SQL.replace('{col}', 'e.dominio_codigo');
  const { rows } = await executor.query(`${SQL_EVALUACIONES} ORDER BY ${orden}, e.objetivo_codigo`, [auditoriaId]);
  return rows.map(mapEvaluacion);
}

async function getAuditoria(executor, id) {
  const { rows } = await executor.query(
    'SELECT * FROM auditoria WHERE id = $1 AND eliminado_en IS NULL' + (executor === pool ? '' : ' FOR UPDATE'), [id]
  );
  if (!rows.length) throw new ApiError(404, 'La auditoría no existe.');
  rows[0].objetivos_alcance ??= TODOS;
  return rows[0];
}

async function getObjetivo(executor, codigo) {
  const { rows } = await executor.query(
    'SELECT codigo, dominio_codigo, nombre FROM objetivo WHERE codigo = $1', [codigo]
  );
  return rows[0] || null;
}

function assertAuditoriaAbierta(audit) {
  if (audit.estado === 'Cerrada') {
    throw new ApiError(409, 'La auditoría está cerrada: no admite modificaciones.',
      { auditoria: 'Reabra la auditoría para editar sus registros.' }, 'AUDITORIA_CERRADA');
  }
}

async function calcularKpis(executor, audit) {
  const auditoriaId = audit.id;
  const alcance = audit.objetivos_alcance;
  const { rows: resumenRows } = await executor.query(`
    SELECT
      COUNT(*)::int AS total_evaluados,
      COALESCE(ROUND(AVG(nivel_actual)::numeric, 2), 0)::float AS promedio_actual,
      COALESCE(ROUND(AVG(nivel_objetivo)::numeric, 2), 0)::float AS promedio_objetivo,
      COUNT(*) FILTER (WHERE nivel_actual = nivel_objetivo)::int AS conformes,
      COUNT(*) FILTER (WHERE nivel_actual < nivel_objetivo)::int AS brechas
    FROM evaluacion WHERE auditoria_id = $1 AND eliminado_en IS NULL
  `, [auditoriaId]);

  const { rows: dominioRows } = await executor.query(`
    SELECT d.codigo, d.nombre, d.tipo,
           COUNT(e.id)::int AS evaluados,
           COALESCE(ROUND(AVG(e.nivel_actual)::numeric, 2), 0)::float AS actual,
           COALESCE(ROUND(AVG(e.nivel_objetivo)::numeric, 2), 0)::float AS objetivo,
           COUNT(e.id) FILTER (WHERE e.nivel_actual = e.nivel_objetivo)::int AS conformes,
           COUNT(e.id) FILTER (WHERE e.nivel_actual < e.nivel_objetivo)::int AS brechas
    FROM dominio d
    LEFT JOIN evaluacion e ON e.dominio_codigo = d.codigo AND e.auditoria_id = $1 AND e.eliminado_en IS NULL
    GROUP BY d.codigo, d.nombre, d.tipo
    ORDER BY ${ORDEN_DOMINIO_SQL.replace('{col}', 'd.codigo')}
  `, [auditoriaId]);

  const { rows: hallazgoRows } = await executor.query(`
    SELECT
      COUNT(h.id)::int AS total,
      COUNT(h.id) FILTER (WHERE h.severidad = 'Crítico')::int AS criticos,
      COUNT(h.id) FILTER (WHERE h.severidad = 'Crítico' AND h.estado <> 'Cerrado')::int AS criticos_abiertos,
      COUNT(h.id) FILTER (WHERE h.severidad = 'Alto')::int AS altos,
      COUNT(h.id) FILTER (WHERE h.severidad = 'Medio')::int AS medios,
      COUNT(h.id) FILTER (WHERE h.severidad = 'Bajo')::int AS bajos,
      COUNT(h.id) FILTER (WHERE h.estado = 'Abierto')::int AS abiertos,
      COUNT(h.id) FILTER (WHERE h.estado = 'En proceso')::int AS en_proceso,
      COUNT(h.id) FILTER (WHERE h.estado = 'Cerrado')::int AS cerrados
    FROM hallazgo h
    JOIN evaluacion e ON e.id = h.evaluacion_id
    WHERE e.auditoria_id = $1 AND e.eliminado_en IS NULL AND h.eliminado_en IS NULL
  `, [auditoriaId]);

  const { rows: planRows } = await executor.query(`
    SELECT
      COUNT(p.id)::int AS total,
      COUNT(p.id) FILTER (WHERE p.estado <> 'Completado' AND p.fecha_cierre < CURRENT_DATE)::int AS vencidos,
      COUNT(p.id) FILTER (WHERE p.estado <> 'Completado' AND p.fecha_cierre BETWEEN CURRENT_DATE AND CURRENT_DATE + 30)::int AS proximos,
      COUNT(p.id) FILTER (WHERE p.estado = 'Completado')::int AS completados,
      COALESCE(ROUND(AVG(p.avance)::numeric, 2), 0)::float AS avance_promedio
    FROM plan_accion p
    JOIN hallazgo h ON h.id = p.hallazgo_id
    JOIN evaluacion e ON e.id = h.evaluacion_id
    WHERE e.auditoria_id = $1 AND e.eliminado_en IS NULL AND h.eliminado_en IS NULL
  `, [auditoriaId]);

  const resumen = resumenRows[0];
  const hallazgos = hallazgoRows[0];
  const planes = planRows[0];
  const cumplimiento = resumen.total_evaluados > 0
    ? Math.round((resumen.conformes * 10000) / resumen.total_evaluados) / 100
    : 0;

  return {
    auditoria_id: Number(auditoriaId),
    resumen: {
      ...resumen,
      total_objetivos: alcance.length,
      cumplimiento_pct: cumplimiento,
      brecha_promedio: Math.round((resumen.promedio_actual - resumen.promedio_objetivo) * 100) / 100,
    },
    dominios: dominioRows.filter(d => alcance.some(c => c.startsWith(d.codigo))).map((d) => ({
      total_objetivos: alcance.filter(c => c.startsWith(d.codigo)).length,
      ...d,
      cumplimiento_pct: d.evaluados > 0 ? Math.round((d.conformes * 10000) / d.evaluados) / 100 : 0,
      brecha: Math.round((d.actual - d.objetivo) * 100) / 100,
    })),
    hallazgos,
    planes,
  };
}

/* ----------------------------------------------------------------------------
 * Aplicación Express
 * -------------------------------------------------------------------------- */
function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Una evaluación puede incluir dos archivos de 5 MB codificados en base64.
  app.use(express.json({ limit: '15mb' }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });

  app.get('/api/health', ah(async (req, res) => {
    if (ALOJAMIENTO_PUBLICO || ES_EDGE_SUPABASE) await asegurarEsquema();
    await pool.query('SELECT 1');
    res.json({ ok: true, servicio: 'auditoria-cobit-2019', fecha: new Date().toISOString() });
  }));

  /* --------------------------- Autenticación ----------------------------- */
  app.post('/api/auth/login', ah(async (req, res) => {
    await asegurarEsquema();
    const usuario = String(req.body?.usuario || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const errors = {};
    if (!usuario) errors.usuario = 'Ingrese su usuario.';
    if (!password) errors.password = 'Ingrese su contraseña.';
    if (Object.keys(errors).length) {
      throw new ApiError(422, 'Complete sus credenciales de acceso.', errors);
    }

    const { rows } = await pool.query(
      'SELECT * FROM usuario WHERE usuario = $1 AND activo = TRUE', [usuario]
    );
    const encontrado = rows[0];
    if (ES_EDGE_SUPABASE && encontrado) {
      const { rowCount } = await pool.query(`
        INSERT INTO intento_login (usuario_id, cantidad, vence_en)
        VALUES ($1, 1, now() + interval '10 minutes')
        ON CONFLICT (usuario_id) DO UPDATE SET
          cantidad = CASE WHEN intento_login.vence_en <= now() THEN 1 ELSE intento_login.cantidad + 1 END,
          vence_en = CASE WHEN intento_login.vence_en <= now() THEN EXCLUDED.vence_en ELSE intento_login.vence_en END
        WHERE intento_login.vence_en <= now() OR intento_login.cantidad < 10
        RETURNING usuario_id
      `, [encontrado.id]);
      if (!rowCount) throw new ApiError(429, 'Demasiados intentos. Vuelva a intentar en unos minutos.');
    }
    if (!encontrado || (ES_EDGE_SUPABASE && password === 'Admin123!')
        || !verificarPassword(password, encontrado.password_hash)) {
      throw new ApiError(401, 'Usuario o contraseña incorrectos.',
        { password: 'Verifique el usuario y la contraseña e intente de nuevo.' }, 'CREDENCIALES_INVALIDAS');
    }

    if (ES_EDGE_SUPABASE) {
      await pool.query('DELETE FROM intento_login WHERE usuario_id = $1', [encontrado.id]);
    }
    const token = await crearSesion(encontrado.id);
    res.set('Cache-Control', 'no-store');
    if (!ES_EDGE_SUPABASE) res.setHeader('Set-Cookie', cookieSesion(req, token));
    res.json({
      ok: true,
      usuario: usuarioPublico(encontrado),
      ...(ES_EDGE_SUPABASE ? { token } : {}),
    });
  }));

  app.post('/api/auth/logout', ah(async (req, res) => {
    const token = tokenSesion(req);
    if (token) {
      await asegurarEsquema();
      await pool.query('DELETE FROM sesion WHERE token_hash = $1', [hashToken(token)]);
    }
    if (!ES_EDGE_SUPABASE) res.setHeader('Set-Cookie', cookieSesion(req, '', 0));
    res.json({ ok: true });
  }));

  app.get('/api/auth/sesion', ah(async (req, res) => {
    await asegurarEsquema();
    const usuario = await usuarioDeSesion(req);
    if (!usuario) {
      throw new ApiError(401, 'No hay una sesión iniciada.', {}, 'NO_AUTENTICADO');
    }
    res.json({ ok: true, usuario: usuarioPublico(usuario) });
  }));

  // A partir de aquí toda la API exige sesión válida.
  app.use('/api', ah(async (req, res, next) => {
    await asegurarEsquema();
    const usuario = await usuarioDeSesion(req);
    if (!usuario) {
      throw new ApiError(401, 'Sesión expirada o no iniciada. Inicie sesión nuevamente.',
        {}, 'NO_AUTENTICADO');
    }
    req.usuario = usuario;
    next();
  }));

  /* ------------------------------ Catálogos ------------------------------ */
  app.get('/api/dominios', ah(async (req, res) => {
    const { rows } = await pool.query(`
      SELECT d.codigo, d.nombre, d.tipo, d.descripcion,
             COUNT(o.codigo)::int AS total_objetivos
      FROM dominio d LEFT JOIN objetivo o ON o.dominio_codigo = d.codigo
      GROUP BY d.codigo, d.nombre, d.tipo, d.descripcion
      ORDER BY ${ORDEN_DOMINIO_SQL.replace('{col}', 'd.codigo')}
    `);
    res.json(rows);
  }));

  app.get('/api/objetivos', ah(async (req, res) => {
    const dominio = String(req.query.dominio || '').toUpperCase();
    if (dominio && !VALID_DOMAINS.includes(dominio)) {
      throw new ApiError(422, 'Dominio no válido.', { dominio: 'Use EDM, APO, BAI, DSS o MEA.' });
    }
    const params = [];
    let where = '';
    if (dominio) {
      params.push(dominio);
      where = 'WHERE dominio_codigo = $1';
    }
    const { rows } = await pool.query(`
      SELECT codigo, dominio_codigo, nombre, descripcion, nivel_objetivo_defecto
      FROM objetivo ${where} ORDER BY codigo
    `, params);
    res.json(rows);
  }));

  /* ------------------------------ Catálogo ------------------------------- */
  app.get('/api/empresas', ah(async (req, res) => {
    res.json({ empresas: EMPRESAS, tipos: TIPOS_EMPRESA, version_contrato: VERSION });
  }));

  /* ----------------------------- Auditorías ------------------------------ */
  app.get('/api/auditorias', ah(async (req, res) => {
    const { rows } = await pool.query(`
      SELECT a.*,
             (SELECT COUNT(*)::int FROM evaluacion e
               WHERE e.auditoria_id = a.id AND e.eliminado_en IS NULL) AS total_evaluados,
             (SELECT COALESCE(ROUND(AVG(e.nivel_actual)::numeric, 2), 0)::float
                FROM evaluacion e WHERE e.auditoria_id = a.id AND e.eliminado_en IS NULL) AS promedio_actual,
             (SELECT COUNT(*)::int FROM hallazgo h
                JOIN evaluacion e ON e.id = h.evaluacion_id
               WHERE e.auditoria_id = a.id AND e.eliminado_en IS NULL AND h.eliminado_en IS NULL
                 AND h.severidad = 'Crítico' AND h.estado <> 'Cerrado') AS criticos_abiertos,
             (SELECT COUNT(*)::int FROM actividad_cronograma c
               WHERE c.auditoria_id = a.id AND c.eliminado_en IS NULL) AS total_actividades
      FROM auditoria a
      WHERE a.eliminado_en IS NULL
      ORDER BY a.fecha_inicio DESC, a.id DESC
    `);
    res.json(rows);
  }));

  app.get('/api/auditorias/:id', ah(async (req, res) => {
    const id = positiveId(req.params.id);
    const audit = await getAuditoria(pool, id);
    const [evaluaciones, kpis, cronograma] = await Promise.all([
      fetchEvaluaciones(pool, id),
      calcularKpis(pool, audit),
      pool.query(`SELECT * FROM actividad_cronograma
                  WHERE auditoria_id = $1 AND eliminado_en IS NULL
                  ORDER BY orden, fecha_inicio`, [id]),
    ]);
    res.json({ ...audit, evaluaciones, kpis, cronograma: cronograma.rows });
  }));

  app.post('/api/auditorias', asyncHandlerTx(async (client, req, res) => {
    const { errors, data } = validateAuditoriaPayload(req.body, req.usuario);
    if (Object.keys(errors).length) throw new ApiError(422, 'Revise los datos de la auditoría.', errors);

    // El código se genera automáticamente; el usuario no lo digita.
    const codigo = await siguienteCodigoAuditoria(client);

    const { rows } = await client.query(`
      INSERT INTO auditoria (codigo, nombre, empresa, empresa_tipo, empresa_sector,
        area_auditada, auditor_nombres, auditor_apellidos, auditor_cedula, auditor_lider,
        fecha_inicio, fecha_fin, estado, alcance, conclusion_ejecutiva, conclusion_tecnica,
        tipo_auditoria, objetivos_alcance, empresa_ruc, contrato)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
      RETURNING *
    `, [codigo, data.nombre, data.empresa, data.empresa_tipo, data.empresa_sector,
      data.area_auditada, data.auditor_nombres, data.auditor_apellidos, data.auditor_cedula,
      data.auditor_lider, data.fecha_inicio, data.fecha_fin, data.estado, data.alcance,
      data.conclusion_ejecutiva, data.conclusion_tecnica,
      data.tipo_auditoria, data.objetivos_alcance, data.empresa_ruc, data.contrato]);

    const creada = rows[0];
    await registrarHistorial(client, {
      auditoriaId: creada.id,
      entidad: 'Auditoría',
      entidadId: creada.id,
      accion: 'Creación',
      descripcion: `Se creó la auditoría ${creada.codigo} para ${creada.empresa}.`,
      actor: { nombre: creada.auditor_lider, cedula: creada.auditor_cedula },
      detalles: { codigo: creada.codigo, empresa: creada.empresa, estado: creada.estado,
        tipo_auditoria: creada.tipo_auditoria, aceptado_por: creada.contrato.aceptado_por, aceptado_en: creada.contrato.aceptado_en },
    });

    res.status(201);
    return creada;
  }));

  app.put('/api/auditorias/:id', asyncHandlerTx(async (client, req) => {
    const id = positiveId(req.params.id);
    const current = await getAuditoria(client, id);
    const { errors, data } = validateAuditoriaPayload(req.body, req.usuario, current);
    if (Object.keys(errors).length) throw new ApiError(422, 'Revise los datos de la auditoría.', errors);

    const { rows: excluidas } = await client.query(`
      SELECT objetivo_codigo FROM evaluacion WHERE auditoria_id=$1 AND eliminado_en IS NULL
        AND NOT (objetivo_codigo = ANY($2::text[]))`, [id, data.objetivos_alcance]);
    if (excluidas.length) {
      const codigos = excluidas.map(e => e.objetivo_codigo).join(', ');
      throw new ApiError(422, 'Hay evaluaciones fuera del nuevo alcance.',
        { objetivos_alcance: `Conserve los objetivos ya evaluados: ${codigos}.` }, 'ALCANCE_CON_EVALUACIONES');
    }

    // Coherencia con cronograma y planes ya registrados.
    const { rows: conflictosAct } = await client.query(`
      SELECT COUNT(*)::int AS n FROM actividad_cronograma
      WHERE auditoria_id = $1 AND eliminado_en IS NULL AND (fecha_inicio < $2 OR fecha_fin > $3)
    `, [id, data.fecha_inicio, data.fecha_fin]);
    if (conflictosAct[0].n > 0) {
      throw new ApiError(422, 'Las nuevas fechas dejan actividades del cronograma fuera del periodo.',
        { fecha_inicio: 'Ajuste el cronograma antes de cambiar el periodo de la auditoría.' }, 'CRONOGRAMA_FUERA_PERIODO');
    }
    const { rows: conflictosPlan } = await client.query(`
      SELECT COUNT(*)::int AS n
      FROM plan_accion p
      JOIN hallazgo h ON h.id = p.hallazgo_id
      JOIN evaluacion e ON e.id = h.evaluacion_id
      WHERE e.auditoria_id = $1 AND e.eliminado_en IS NULL AND h.eliminado_en IS NULL
        AND (p.fecha_inicio < $2 OR p.fecha_cierre < $2)
    `, [id, data.fecha_inicio]);
    if (conflictosPlan[0].n > 0) {
      throw new ApiError(422, 'Las nuevas fechas dejan planes de acción fuera del periodo.',
        { fecha_inicio: 'Ajuste los planes de acción antes de cambiar el periodo de la auditoría.' }, 'PLANES_FUERA_PERIODO');
    }

    if (data.estado === 'Cerrada') {
      const { rows: pendientes } = await client.query(`
        SELECT COUNT(*)::int AS n FROM plan_accion p
        JOIN hallazgo h ON h.id = p.hallazgo_id
        JOIN evaluacion e ON e.id = h.evaluacion_id
        WHERE e.auditoria_id = $1 AND e.eliminado_en IS NULL AND h.eliminado_en IS NULL
          AND p.estado <> 'Completado'
      `, [id]);
      if (pendientes[0].n > 0) {
        throw new ApiError(422, 'No se puede cerrar la auditoría con planes de acción pendientes.',
          { estado: `${pendientes[0].n === 1 ? 'Queda 1 plan' : `Quedan ${pendientes[0].n} planes`} de acción sin completar.` }, 'CIERRE_CON_PLANES');
      }
      const { rows: [revision] } = await client.query(`
        SELECT COUNT(*)::int AS total,
               MIN(e.objetivo_codigo) FILTER (WHERE e.brecha < 0) AS nivel_invalido,
               MIN(e.objetivo_codigo) FILTER (WHERE e.brecha > 0 AND h.id IS NULL) AS sin_hallazgo
        FROM evaluacion e
        LEFT JOIN hallazgo h ON h.evaluacion_id = e.id AND h.eliminado_en IS NULL
        WHERE e.auditoria_id = $1 AND e.eliminado_en IS NULL
      `, [id]);
      if (revision.nivel_invalido) {
        throw new ApiError(422, 'Hay niveles históricos que requieren revisión.',
          { estado: `Corrija el nivel actual de ${revision.nivel_invalido} antes de cerrar.` });
      }
      if (revision.sin_hallazgo) {
        throw new ApiError(422, 'Hay una brecha sin hallazgo asociado.',
          { estado: `Corrija la brecha de ${revision.sin_hallazgo} en la matriz o reactive el hallazgo desde Eliminados.` },
          'CIERRE_SIN_HALLAZGO');
      }
      if (revision.total === 0) {
        throw new ApiError(422, 'No se puede cerrar una auditoría sin objetivos evaluados.',
          { estado: 'Registre al menos una evaluación.' }, 'CIERRE_SIN_EVALUACIONES');
      }
    }

    const { rows } = await client.query(`
      UPDATE auditoria SET codigo=$1, nombre=$2, empresa=$3, empresa_tipo=$4, empresa_sector=$5,
        area_auditada=$6, auditor_nombres=$7, auditor_apellidos=$8, auditor_cedula=$9,
        auditor_lider=$10, fecha_inicio=$11, fecha_fin=$12, estado=$13, alcance=$14,
        conclusion_ejecutiva=$15, conclusion_tecnica=$16,
        tipo_auditoria=$17, objetivos_alcance=$18, empresa_ruc=$19, contrato=$20
      WHERE id=$21 RETURNING *
    `, [data.codigo || current.codigo, data.nombre, data.empresa, data.empresa_tipo, data.empresa_sector,
      data.area_auditada, data.auditor_nombres, data.auditor_apellidos, data.auditor_cedula,
      data.auditor_lider, data.fecha_inicio, data.fecha_fin, data.estado, data.alcance,
      data.conclusion_ejecutiva, data.conclusion_tecnica,
      data.tipo_auditoria, data.objetivos_alcance, data.empresa_ruc, data.contrato, id]);

    const actualizada = rows[0];
    if (actualizada.auditor_lider !== current.auditor_lider) {
      await actualizarResponsables(client, actualizada);
    }
    await registrarHistorial(client, {
      auditoriaId: id,
      entidad: 'Auditoría',
      entidadId: id,
      accion: 'Actualización',
      descripcion: `Se actualizó la auditoría ${actualizada.codigo}.`,
      actor: { nombre: actualizada.auditor_lider, cedula: actualizada.auditor_cedula },
      detalles: { estado: actualizada.estado, empresa: actualizada.empresa, tipo_auditoria: actualizada.tipo_auditoria,
        aceptado_por: actualizada.contrato.aceptado_por, aceptado_en: actualizada.contrato.aceptado_en },
    });
    return actualizada;
  }));

  // Eliminación lógica: la auditoría y sus registros quedan recuperables.
  app.delete('/api/auditorias/:id', asyncHandlerTx(async (client, req) => {
    const id = positiveId(req.params.id);
    const audit = await getAuditoria(client, id);
    await client.query('UPDATE auditoria SET eliminado_en = now() WHERE id = $1', [id]);
    await registrarHistorial(client, {
      auditoriaId: id,
      entidad: 'Auditoría',
      entidadId: id,
      accion: 'Eliminación',
      descripcion: `Se eliminó (lógicamente) la auditoría ${audit.codigo}. Puede reactivarse en Eliminados.`,
      actor: actorDesde(audit, req),
      detalles: { codigo: audit.codigo },
    });
    return { eliminado: true, logico: true, id };
  }));

  app.post('/api/auditorias/:id/restaurar', asyncHandlerTx(async (client, req) => {
    const id = positiveId(req.params.id);
    const { rows } = await client.query('SELECT * FROM auditoria WHERE id = $1', [id]);
    if (!rows.length) throw new ApiError(404, 'La auditoría no existe.');
    if (!rows[0].eliminado_en) throw new ApiError(409, 'La auditoría ya está activa.');
    await client.query('UPDATE auditoria SET eliminado_en = NULL WHERE id = $1', [id]);
    await registrarHistorial(client, {
      auditoriaId: id,
      entidad: 'Auditoría',
      entidadId: id,
      accion: 'Restauración',
      descripcion: `Se restauró la auditoría ${rows[0].codigo}.`,
      actor: actorDesde(rows[0], req),
    });
    return { restaurado: true, id };
  }));

  app.get('/api/auditorias/:id/kpis', ah(async (req, res) => {
    const id = positiveId(req.params.id);
    const audit = await getAuditoria(pool, id);
    res.json(await calcularKpis(pool, audit));
  }));

  /* --------------------------- Evaluaciones ------------------------------ */
  app.get('/api/evaluaciones', ah(async (req, res) => {
    const auditoriaId = positiveId(req.query.auditoria_id, 'auditoria_id');
    const dominio = String(req.query.dominio || '').toUpperCase();
    const severidad = String(req.query.severidad || '');
    const q = String(req.query.q || '').trim().toLowerCase();

    let evaluaciones = await fetchEvaluaciones(pool, auditoriaId);
    if (dominio && VALID_DOMAINS.includes(dominio)) {
      evaluaciones = evaluaciones.filter((e) => e.dominio_codigo === dominio);
    }
    if (severidad && VALID_SEVERITIES.includes(severidad)) {
      evaluaciones = evaluaciones.filter((e) => e.hallazgo && e.hallazgo.severidad === severidad);
    }
    if (q) {
      evaluaciones = evaluaciones.filter((e) => [e.objetivo_codigo, e.objetivo_nombre,
        e.hallazgo?.titulo, e.hallazgo?.descripcion, e.dominio_nombre]
        .filter(Boolean).some((v) => String(v).toLowerCase().includes(q)));
    }
    res.json(evaluaciones);
  }));

  app.post('/api/auditorias/:id/evaluaciones', asyncHandlerTx(async (client, req, res) => {
    const auditId = positiveId(req.params.id);
    const audit = await getAuditoria(client, auditId);
    assertAuditoriaAbierta(audit);

    // El cronograma es el primer entregable: sin actividades no se evalúa.
    const { rows: crono } = await client.query(
      'SELECT COUNT(*)::int AS n FROM actividad_cronograma WHERE auditoria_id = $1 AND eliminado_en IS NULL',
      [auditId]
    );
    if (crono[0].n === 0) {
      throw new ApiError(409, 'Primero debe registrar el cronograma de la auditoría.',
        { cronograma: 'Agregue al menos una actividad en la pestaña Cronograma antes de evaluar objetivos.' },
        'CRONOGRAMA_REQUERIDO');
    }

    const { errors, data } = validateEvaluacionPayload(req.body, audit);
    if (Object.keys(errors).length) throw new ApiError(422, 'Revise los datos de la evaluación.', errors);

    const objetivo = await getObjetivo(client, data.objetivo_codigo);
    if (!objetivo) {
      throw new ApiError(422, 'El objetivo COBIT no existe.', { objetivo_codigo: 'Seleccione un objetivo del catálogo.' });
    }
    if (objetivo.dominio_codigo !== data.dominio_codigo) {
      throw new ApiError(422, 'El objetivo no pertenece al dominio indicado.',
        { objetivo_codigo: `El objetivo ${objetivo.codigo} pertenece a ${objetivo.dominio_codigo}.` });
    }

    const { rows: duplicado } = await client.query(
      'SELECT id FROM evaluacion WHERE auditoria_id=$1 AND objetivo_codigo=$2 AND eliminado_en IS NULL',
      [auditId, data.objetivo_codigo]
    );
    if (duplicado.length) {
      throw new ApiError(409, 'Ese objetivo ya fue evaluado en esta auditoría.',
        { objetivo_codigo: 'Edite la evaluación existente en lugar de crear otra.' }, 'OBJETIVO_DUPLICADO');
    }

    const adjunto = await guardarAdjunto(client, data.evidencia_adjunto);
    if (adjunto.error) {
      throw new ApiError(422, adjunto.error, { evidencia_adjunto: adjunto.error });
    }

    const { rows: evalRows } = await client.query(`
      INSERT INTO evaluacion (auditoria_id, dominio_codigo, objetivo_codigo,
        nivel_actual, nivel_objetivo, justificacion, evidencia,
        evidencia_enlace, evidencia_archivo, evidencia_archivo_nombre)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id
    `, [auditId, data.dominio_codigo, data.objetivo_codigo,
      data.nivel_actual, data.nivel_objetivo, data.justificacion, data.evidencia,
      data.evidencia_enlace, adjunto.archivo, adjunto.archivo_nombre]);
    const evaluacionId = Number(evalRows[0].id);

    if (data.brecha > 0 && data.hallazgo) {
      await insertarHallazgoCompleto(client, evaluacionId, audit.codigo, data.objetivo_codigo,
        await evidenciaHallazgo(client, data, adjunto));
    }

    await registrarHistorial(client, {
      auditoriaId: auditId,
      entidad: 'Evaluación',
      entidadId: evaluacionId,
      accion: 'Creación',
      descripcion: `Se evaluó ${data.objetivo_codigo} con nivel ${data.nivel_actual}→${data.nivel_objetivo}.`,
      actor: actorDesde(audit, req),
      detalles: { objetivo: data.objetivo_codigo, brecha: data.brecha },
    });

    const evaluaciones = await fetchEvaluaciones(client, auditId);
    res.status(201);
    return evaluaciones.find((e) => e.id === evaluacionId);
  }));

  app.put('/api/evaluaciones/:id', asyncHandlerTx(async (client, req) => {
    const id = positiveId(req.params.id);
    const { rows: existentes } = await client.query(
      'SELECT * FROM evaluacion WHERE id = $1 AND eliminado_en IS NULL', [id]
    );
    if (!existentes.length) throw new ApiError(404, 'La evaluación no existe.');
    const actual = existentes[0];
    const audit = await getAuditoria(client, actual.auditoria_id);
    assertAuditoriaAbierta(audit);

    const { errors, data } = validateEvaluacionPayload(req.body, audit);
    if (Object.keys(errors).length) throw new ApiError(422, 'Revise los datos de la evaluación.', errors);

    if (data.brecha <= 0) {
      const { rows: h } = await client.query(
        'SELECT id FROM hallazgo WHERE evaluacion_id=$1 AND eliminado_en IS NULL', [id]
      );
      if (h.length) {
        throw new ApiError(409, 'No puede dejar la brecha en cero mientras exista un hallazgo asociado.',
          { nivel_actual: 'Elimine primero el hallazgo desde la sección Hallazgos.' }, 'EVAL_CON_HALLAZGO');
      }
    }

    const objetivo = await getObjetivo(client, data.objetivo_codigo);
    if (!objetivo) throw new ApiError(422, 'El objetivo COBIT no existe.', { objetivo_codigo: 'Seleccione un objetivo válido.' });
    if (objetivo.dominio_codigo !== data.dominio_codigo) {
      throw new ApiError(422, 'El objetivo no pertenece al dominio indicado.',
        { objetivo_codigo: `El objetivo ${objetivo.codigo} pertenece a ${objetivo.dominio_codigo}.` });
    }

    const { rows: dup } = await client.query(
      'SELECT id FROM evaluacion WHERE auditoria_id=$1 AND objetivo_codigo=$2 AND id<>$3 AND eliminado_en IS NULL',
      [audit.id, data.objetivo_codigo, id]
    );
    if (dup.length) {
      throw new ApiError(409, 'Ya existe otra evaluación de ese objetivo en la auditoría.',
        { objetivo_codigo: 'Objetivo duplicado.' }, 'OBJETIVO_DUPLICADO');
    }

    const adjunto = await guardarAdjunto(client, data.evidencia_adjunto);
    if (adjunto.error) throw new ApiError(422, adjunto.error, { evidencia_adjunto: adjunto.error });
    const archivo = adjunto.archivo || actual.evidencia_archivo;
    const archivoNombre = adjunto.archivo ? adjunto.archivo_nombre : actual.evidencia_archivo_nombre;

    await client.query(`
      UPDATE evaluacion SET dominio_codigo=$1, objetivo_codigo=$2, nivel_actual=$3,
        nivel_objetivo=$4, justificacion=$5, evidencia=$6,
        evidencia_enlace=$7, evidencia_archivo=$8, evidencia_archivo_nombre=$9
      WHERE id=$10
    `, [data.dominio_codigo, data.objetivo_codigo, data.nivel_actual, data.nivel_objetivo,
      data.justificacion, data.evidencia, data.evidencia_enlace, archivo, archivoNombre, id]);

    if (data.brecha > 0 && data.hallazgo) {
      await upsertHallazgoCompleto(client, actual, audit.codigo, data, { archivo, archivo_nombre: archivoNombre });
    }

    await registrarHistorial(client, {
      auditoriaId: audit.id,
      entidad: 'Evaluación',
      entidadId: Number(id),
      accion: 'Actualización',
      descripcion: `Se actualizó la evaluación de ${data.objetivo_codigo}.`,
      actor: actorDesde(audit, req),
      detalles: { objetivo: data.objetivo_codigo, brecha: data.brecha },
    });

    const evaluaciones = await fetchEvaluaciones(client, audit.id);
    return evaluaciones.find((e) => e.id === Number(id));
  }));

  app.delete('/api/evaluaciones/:id', asyncHandlerTx(async (client, req) => {
    const id = positiveId(req.params.id);
    const { rows } = await client.query(
      'SELECT * FROM evaluacion WHERE id = $1 AND eliminado_en IS NULL', [id]
    );
    if (!rows.length) throw new ApiError(404, 'La evaluación no existe.');
    const audit = await getAuditoria(client, rows[0].auditoria_id);
    assertAuditoriaAbierta(audit);

    const { rows: hallazgos } = await client.query(
      'SELECT id FROM hallazgo WHERE evaluacion_id = $1 AND eliminado_en IS NULL', [id]
    );
    await client.query('UPDATE evaluacion SET eliminado_en = now() WHERE id = $1', [id]);
    await client.query('UPDATE hallazgo SET eliminado_en = now() WHERE evaluacion_id = $1 AND eliminado_en IS NULL', [id]);
    await registrarHistorial(client, {
      auditoriaId: audit.id,
      entidad: 'Evaluación',
      entidadId: id,
      accion: 'Eliminación',
      descripcion: `Se eliminó (lógicamente) la evaluación de ${rows[0].objetivo_codigo}.`,
      actor: actorDesde(audit, req),
      detalles: { objetivo: rows[0].objetivo_codigo, hallazgos: hallazgos.map((h) => h.id) },
    });
    return { eliminado: true, logico: true, id };
  }));

  /* ------------------------- Hallazgos y planes -------------------------- */
  app.get('/api/auditorias/:id/hallazgos', ah(async (req, res) => {
    const id = positiveId(req.params.id);
    await getAuditoria(pool, id);
    const evaluaciones = await fetchEvaluaciones(pool, id);
    let hallazgos = evaluaciones.filter((e) => e.hallazgo).map((e) => ({
      evaluacion_id: e.id,
      dominio_codigo: e.dominio_codigo,
      dominio_nombre: e.dominio_nombre,
      objetivo_codigo: e.objetivo_codigo,
      objetivo_nombre: e.objetivo_nombre,
      nivel_actual: e.nivel_actual,
      nivel_objetivo: e.nivel_objetivo,
      brecha: e.brecha,
      ...e.hallazgo,
    }));
    const dominio = String(req.query.dominio || '').toUpperCase();
    const severidad = String(req.query.severidad || '');
    const q = String(req.query.q || '').trim().toLowerCase();
    if (dominio && VALID_DOMAINS.includes(dominio)) hallazgos = hallazgos.filter((h) => h.dominio_codigo === dominio);
    if (severidad && VALID_SEVERITIES.includes(severidad)) hallazgos = hallazgos.filter((h) => h.severidad === severidad);
    if (q) {
      hallazgos = hallazgos.filter((h) => [h.codigo, h.titulo, h.descripcion, h.objetivo_codigo]
        .some((v) => String(v).toLowerCase().includes(q)));
    }
    res.json(hallazgos);
  }));

  app.delete('/api/hallazgos/:id', asyncHandlerTx(async (client, req) => {
    const id = positiveId(req.params.id);
    const { rows } = await client.query(`
      SELECT h.id, h.codigo, h.titulo, e.auditoria_id, a.estado,
             a.auditor_lider, a.auditor_cedula
      FROM hallazgo h
      JOIN evaluacion e ON e.id = h.evaluacion_id
      JOIN auditoria a ON a.id = e.auditoria_id
      WHERE h.id = $1 AND h.eliminado_en IS NULL AND e.eliminado_en IS NULL AND a.eliminado_en IS NULL
    `, [id]);
    if (!rows.length) throw new ApiError(404, 'El hallazgo no existe.');
    assertAuditoriaAbierta({ estado: rows[0].estado });
    await client.query('UPDATE hallazgo SET eliminado_en = now() WHERE id = $1', [id]);
    await registrarHistorial(client, {
      auditoriaId: rows[0].auditoria_id,
      entidad: 'Hallazgo',
      entidadId: id,
      accion: 'Eliminación',
      descripcion: `Se eliminó (lógicamente) el hallazgo ${rows[0].codigo}.`,
      actor: actorDesde(rows[0], req),
      detalles: { codigo: rows[0].codigo, titulo: rows[0].titulo },
    });
    return { eliminado: true, logico: true, id };
  }));

  async function validarRestauracionHallazgo(client, id) {
    const { rows } = await client.query(`
      SELECT h.codigo, h.eliminado_en, e.auditoria_id, e.brecha, e.eliminado_en AS evaluacion_eliminada
      FROM hallazgo h JOIN evaluacion e ON e.id = h.evaluacion_id WHERE h.id = $1
    `, [id]);
    const hallazgo = rows[0];
    if (!hallazgo) throw new ApiError(404, 'El hallazgo no existe.');
    if (!hallazgo.eliminado_en) throw new ApiError(409, 'El hallazgo ya está activo.');
    if (hallazgo.evaluacion_eliminada) throw new ApiError(409, 'Restaure primero la evaluación.');
    if (hallazgo.brecha <= 0) throw new ApiError(409, 'La evaluación ya no tiene una brecha pendiente.');
    return hallazgo;
  }

  app.post('/api/hallazgos/:id/restaurar', asyncHandlerTx(async (client, req) => {
    const id = positiveId(req.params.id);
    const hallazgo = await validarRestauracionHallazgo(client, id);
    const audit = await getAuditoria(client, hallazgo.auditoria_id);
    assertAuditoriaAbierta(audit);
    try {
      await client.query('UPDATE hallazgo SET eliminado_en = NULL WHERE id = $1', [id]);
    } catch (error) {
      if (error && error.code === '23505') {
        throw new ApiError(409,
          'No se puede restaurar: la evaluación ya tiene otro hallazgo activo.',
          { hallazgo: 'Elimine el hallazgo vigente antes de restaurar este.' },
          'HALLAZGO_DUPLICADO');
      }
      throw error;
    }
    await actualizarResponsables(client, audit);
    await registrarHistorial(client, {
      auditoriaId: audit.id,
      entidad: 'Hallazgo',
      entidadId: id,
      accion: 'Restauración',
      descripcion: `Se restauró el hallazgo ${hallazgo.codigo}.`,
      actor: actorDesde(audit, req),
    });
    return { restaurado: true, id };
  }));

  app.put('/api/planes/:id', asyncHandlerTx(async (client, req) => {
    const id = positiveId(req.params.id);
    const { rows } = await client.query(`
      SELECT p.*, e.auditoria_id, a.estado AS auditoria_estado, a.auditor_lider, a.auditor_cedula
      FROM plan_accion p
      JOIN hallazgo h ON h.id=p.hallazgo_id
      JOIN evaluacion e ON e.id=h.evaluacion_id
      JOIN auditoria a ON a.id=e.auditoria_id WHERE p.id=$1
        AND h.eliminado_en IS NULL AND e.eliminado_en IS NULL AND a.eliminado_en IS NULL
    `, [id]);
    if (!rows.length) throw new ApiError(404, 'El plan de acción no existe.');
    const plan = rows[0];
    assertAuditoriaAbierta({ estado: plan.auditoria_estado });

    const b = req.body || {};
    const errors = {};
    const estado = String(b.estado ?? plan.estado).trim();
    if (!VALID_PLAN_STATES.includes(estado)) errors.estado = 'Estado del plan no válido.';
    // El avance se deriva del estado; solo "En curso" admite un valor parcial.
    let avance;
    if (estado === 'Completado') avance = 100;
    else if (estado === 'Pendiente') avance = 0;
    else {
      avance = b.avance === undefined || b.avance === '' ? Number(plan.avance) : numeroIngresado(b.avance);
      if (!Number.isInteger(avance) || avance < 0 || avance > 100) {
        errors.avance = 'Avance entre 0 y 100.';
        avance = 0;
      }
    }
    if (Object.keys(errors).length) throw new ApiError(422, 'Revise el plan de acción.', errors);

    const { rows: updated } = await client.query(`
      UPDATE plan_accion SET estado=$1, avance=$2 WHERE id=$3 RETURNING *
    `, [estado, avance, id]);

    await registrarHistorial(client, {
      auditoriaId: plan.auditoria_id,
      entidad: 'Plan de acción',
      entidadId: id,
      accion: 'Actualización',
      descripcion: `Plan de acción actualizado a "${estado}" (${avance}%).`,
      actor: actorDesde(plan, req),
      detalles: { estado, avance },
    });
    return updated[0];
  }));

  /* ------------------------------ Cronograma ----------------------------- */
  app.get('/api/auditorias/:id/cronograma', ah(async (req, res) => {
    const id = positiveId(req.params.id);
    await getAuditoria(pool, id);
    const { rows } = await pool.query(
      `SELECT * FROM actividad_cronograma
       WHERE auditoria_id=$1 AND eliminado_en IS NULL ORDER BY orden, fecha_inicio`, [id]
    );
    res.json(rows);
  }));

  /**
   * Actualiza la identidad del auditor desde el modal de cronograma y la
   * propaga a todos los responsables ya registrados (recomendaciones, planes
   * y actividades) para que el resto de procesos use la misma persona.
   */
  async function aplicarIdentidadAuditor(client, audit, body, usuario) {
    const nombres = body.auditor_nombres;
    const apellidos = body.auditor_apellidos;
    const cedulaRaw = body.auditor_cedula;
    if (nombres === undefined && apellidos === undefined && cedulaRaw === undefined) {
      return { nombre: audit.auditor_lider, cedula: audit.auditor_cedula };
    }
    const errors = {};
    const nombresLimpios = validarNombrePersona(errors, 'auditor_nombres', nombres, 'los nombres del auditor');
    const apellidosLimpios = validarNombrePersona(errors, 'auditor_apellidos', apellidos, 'los apellidos del auditor');
    const cedula = typeof cedulaRaw === 'string' ? cedulaRaw.trim() : '';
    if (!cedulaValida(cedula)) {
      errors.auditor_cedula = 'La cédula no es válida (10 dígitos con verificador correcto).';
    }
    if (Object.keys(errors).length) {
      throw new ApiError(422, 'Revise los datos del auditor.', errors);
    }
    const nombre = nombreCompleto(nombresLimpios, apellidosLimpios);
    if (nombre.length > 120) {
      throw new ApiError(422, 'Revise los datos del auditor.', {
        auditor_apellidos: 'El nombre completo del responsable admite hasta 120 caracteres.',
      });
    }
    if (nombre === audit.auditor_lider && cedula === audit.auditor_cedula
        && nombresLimpios === audit.auditor_nombres && apellidosLimpios === audit.auditor_apellidos) {
      return { nombre, cedula };
    }
    if (audit.contrato && body.acepta_datos !== true) {
      throw new ApiError(422, 'Se requiere actualizar el contrato.',
        { acepta_datos: 'Confirme el cambio de auditor y el tratamiento de datos.' });
    }
    const contrato = audit.contrato ? contratoAceptado({ ...audit, auditor_nombres: nombresLimpios,
      auditor_apellidos: apellidosLimpios, auditor_cedula: cedula }, usuario) : null;
    await client.query(`
      UPDATE auditoria SET auditor_nombres=$1, auditor_apellidos=$2, auditor_cedula=$3, auditor_lider=$4, contrato=$6
      WHERE id=$5
    `, [nombresLimpios, apellidosLimpios, cedula, nombre, audit.id, contrato]);
    audit.auditor_lider = nombre;
    audit.auditor_cedula = cedula;
    await actualizarResponsables(client, audit);
    return { nombre, cedula };
  }

  async function actualizarResponsables(client, audit) {
    await client.query(`
      UPDATE recomendacion r SET responsable=$1
      FROM hallazgo h JOIN evaluacion e ON e.id = h.evaluacion_id
      WHERE r.hallazgo_id = h.id AND e.auditoria_id = $2 AND e.eliminado_en IS NULL AND h.eliminado_en IS NULL
        AND r.responsable <> $1
    `, [audit.auditor_lider, audit.id]);
    await client.query(`
      UPDATE plan_accion p SET responsable=$1
      FROM hallazgo h JOIN evaluacion e ON e.id = h.evaluacion_id
      WHERE p.hallazgo_id = h.id AND e.auditoria_id = $2 AND e.eliminado_en IS NULL AND h.eliminado_en IS NULL
        AND p.responsable <> $1
    `, [audit.auditor_lider, audit.id]);
    await client.query(
      'UPDATE actividad_cronograma SET responsable=$1 WHERE auditoria_id=$2 AND eliminado_en IS NULL AND responsable <> $1', [audit.auditor_lider, audit.id]
    );
  }

  app.post('/api/auditorias/:id/cronograma', asyncHandlerTx(async (client, req, res) => {
    const id = positiveId(req.params.id);
    const audit = await getAuditoria(client, id);
    assertAuditoriaAbierta(audit);
    const actor = await aplicarIdentidadAuditor(client, audit, req.body || {}, req.usuario);

    const { errors, data } = validateActividadPayload(req.body, audit);
    if (Object.keys(errors).length) throw new ApiError(422, 'Revise la actividad del cronograma.', errors);
    data.responsable = actor.nombre;

    const { rows } = await client.query(`
      INSERT INTO actividad_cronograma (auditoria_id, fase, actividad, responsable,
        fecha_inicio, fecha_fin, estado, avance, orden)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *
    `, [id, data.fase, data.actividad, data.responsable, data.fecha_inicio, data.fecha_fin,
      data.estado, data.avance, data.orden]);

    await registrarHistorial(client, {
      auditoriaId: id,
      entidad: 'Cronograma',
      entidadId: rows[0].id,
      accion: 'Creación',
      descripcion: `Se agregó la actividad "${data.actividad}" (${data.fase}).`,
      actor,
      detalles: { fase: data.fase, fecha_inicio: data.fecha_inicio, fecha_fin: data.fecha_fin },
    });
    res.status(201);
    return rows[0];
  }));

  app.put('/api/cronograma/:id', asyncHandlerTx(async (client, req) => {
    const id = positiveId(req.params.id);
    const { rows } = await client.query(
      'SELECT * FROM actividad_cronograma WHERE id=$1 AND eliminado_en IS NULL', [id]
    );
    if (!rows.length) throw new ApiError(404, 'La actividad no existe.');
    const audit = await getAuditoria(client, rows[0].auditoria_id);
    assertAuditoriaAbierta(audit);
    const actor = await aplicarIdentidadAuditor(client, audit, req.body || {}, req.usuario);

    const { errors, data } = validateActividadPayload(req.body, audit);
    if (Object.keys(errors).length) throw new ApiError(422, 'Revise la actividad del cronograma.', errors);
    data.responsable = actor.nombre;

    const { rows: updated } = await client.query(`
      UPDATE actividad_cronograma SET fase=$1, actividad=$2, responsable=$3,
        fecha_inicio=$4, fecha_fin=$5, estado=$6, avance=$7, orden=$8
      WHERE id=$9 RETURNING *
    `, [data.fase, data.actividad, data.responsable, data.fecha_inicio, data.fecha_fin,
      data.estado, data.avance, data.orden, id]);

    await registrarHistorial(client, {
      auditoriaId: audit.id,
      entidad: 'Cronograma',
      entidadId: id,
      accion: 'Actualización',
      descripcion: `Se actualizó la actividad "${data.actividad}".`,
      actor,
      detalles: { fase: data.fase, estado: data.estado, avance: data.avance },
    });
    return updated[0];
  }));

  app.delete('/api/cronograma/:id', asyncHandlerTx(async (client, req) => {
    const id = positiveId(req.params.id);
    const { rows } = await client.query(
      'SELECT * FROM actividad_cronograma WHERE id=$1 AND eliminado_en IS NULL', [id]
    );
    if (!rows.length) throw new ApiError(404, 'La actividad no existe.');
    const audit = await getAuditoria(client, rows[0].auditoria_id);
    assertAuditoriaAbierta(audit);
    await client.query('UPDATE actividad_cronograma SET eliminado_en = now() WHERE id=$1', [id]);
    await registrarHistorial(client, {
      auditoriaId: audit.id,
      entidad: 'Cronograma',
      entidadId: id,
      accion: 'Eliminación',
      descripcion: `Se eliminó (lógicamente) la actividad "${rows[0].actividad}".`,
      actor: actorDesde(audit, req),
      detalles: { actividad: rows[0].actividad },
    });
    return { eliminado: true, logico: true, id };
  }));

  /* ------------------------------- Historial ----------------------------- */
  app.get('/api/auditorias/:id/historial', ah(async (req, res) => {
    const id = positiveId(req.params.id);
    await getAuditoria(pool, id);
    const { rows } = await pool.query(`
      SELECT * FROM historial WHERE auditoria_id = $1 ORDER BY fecha_hora DESC, id DESC LIMIT 500
    `, [id]);
    res.json(rows);
  }));

  app.get('/api/historial', ah(async (req, res) => {
    const params = [];
    let where = '';
    if (req.query.auditoria_id) {
      params.push(positiveId(req.query.auditoria_id, 'auditoria_id'));
      where = 'WHERE h.auditoria_id = $1';
    }
    const { rows } = await pool.query(`
      SELECT h.*, a.codigo AS auditoria_codigo, a.nombre AS auditoria_nombre
      FROM historial h LEFT JOIN auditoria a ON a.id = h.auditoria_id
      ${where}
      ORDER BY h.fecha_hora DESC, h.id DESC LIMIT 500
    `, params);
    res.json(rows);
  }));

  // El historial está limitado a 500 movimientos. La papelera consulta todas las
  // bajas vigentes y agrupa los hallazgos eliminados junto con su evaluación.
  app.get('/api/eliminados', ah(async (req, res) => {
    const { rows } = await pool.query(`
      WITH ultimos AS (
        SELECT DISTINCT ON (entidad, entidad_id)
               id, auditoria_id, entidad, entidad_id, accion, fecha_hora, actor_nombre, detalles
        FROM historial
        WHERE accion IN ('Eliminación', 'Restauración')
        ORDER BY entidad, entidad_id, id DESC
      )
      SELECT u.id, u.entidad, u.entidad_id, u.fecha_hora, u.actor_nombre,
             a.codigo AS auditoria_codigo, a.nombre AS auditoria_nombre,
             CASE u.entidad
               WHEN 'Auditoría' THEN a.nombre
               WHEN 'Cronograma' THEN c.actividad
               WHEN 'Evaluación' THEN e.objetivo_codigo || ' · ' || o.nombre
               WHEN 'Hallazgo' THEN h.codigo || ' · ' || h.titulo
             END AS nombre,
             u.entidad = 'Evaluación' AND coalesce(jsonb_array_length(u.detalles->'hallazgos'), 0) > 0 AS con_hallazgo,
             CASE
               WHEN u.entidad = 'Auditoría' THEN NULL
               WHEN a.eliminado_en IS NOT NULL THEN 'Reactive primero la auditoría.'
               WHEN a.estado = 'Cerrada' THEN 'Reabra primero la auditoría.'
               WHEN padre.eliminado_en IS NOT NULL THEN 'Reactive primero la evaluación.'
               WHEN padre.brecha <= 0 THEN 'La evaluación ya no tiene brecha.'
               WHEN h.id IS NOT NULL AND EXISTS (
                 SELECT 1 FROM hallazgo otro WHERE otro.evaluacion_id = h.evaluacion_id AND otro.eliminado_en IS NULL
               ) THEN 'Ya existe otro hallazgo activo.'
               WHEN e.nivel_actual > e.nivel_objetivo THEN 'El nivel actual supera la meta.'
               WHEN e.id IS NOT NULL AND NOT (e.objetivo_codigo = ANY(a.objetivos_alcance))
                 THEN 'El objetivo está fuera del alcance de la auditoría.'
               WHEN e.id IS NOT NULL AND EXISTS (
                 SELECT 1 FROM evaluacion otra WHERE otra.auditoria_id = a.id
                   AND otra.objetivo_codigo = e.objetivo_codigo AND otra.eliminado_en IS NULL
               ) THEN 'El objetivo ya tiene una evaluación activa.'
               WHEN c.fecha_inicio < a.fecha_inicio OR c.fecha_fin > a.fecha_fin
                 THEN 'La actividad queda fuera del periodo de la auditoría.'
             END AS bloqueo
      FROM ultimos u
      JOIN auditoria a ON a.id = u.auditoria_id
      LEFT JOIN actividad_cronograma c ON u.entidad = 'Cronograma' AND c.id = u.entidad_id
      LEFT JOIN evaluacion e ON u.entidad = 'Evaluación' AND e.id = u.entidad_id
      LEFT JOIN objetivo o ON o.codigo = e.objetivo_codigo
      LEFT JOIN hallazgo h ON u.entidad = 'Hallazgo' AND h.id = u.entidad_id
      LEFT JOIN evaluacion padre ON padre.id = h.evaluacion_id
      WHERE u.accion = 'Eliminación' AND (
        (u.entidad = 'Auditoría' AND a.eliminado_en IS NOT NULL) OR
        c.eliminado_en IS NOT NULL OR e.eliminado_en IS NOT NULL OR h.eliminado_en IS NOT NULL
      )
      ORDER BY u.fecha_hora DESC, u.id DESC
    `);
    res.json(rows);
  }));

  const ENTIDADES_RESTAURABLES = {
    'Auditoría': 'auditoria',
    'Evaluación': 'evaluacion',
    'Hallazgo': 'hallazgo',
    'Cronograma': 'actividad_cronograma',
  };

  app.post('/api/historial/:id/restaurar', asyncHandlerTx(async (client, req) => {
    const id = positiveId(req.params.id);
    const { rows } = await client.query('SELECT * FROM historial WHERE id = $1', [id]);
    if (!rows.length) throw new ApiError(404, 'El registro del historial no existe.');
    const evento = rows[0];
    const tabla = ENTIDADES_RESTAURABLES[evento.entidad];
    if (evento.accion !== 'Eliminación' || !tabla || !evento.entidad_id) {
      throw new ApiError(422, 'Este registro no corresponde a un elemento restaurable.',
        { entidad: evento.entidad }, 'NO_RESTAURABLE');
    }
    const { rows: objetivo } = await client.query(
      `SELECT id, eliminado_en FROM ${tabla} WHERE id = $1 FOR UPDATE`, [evento.entidad_id]
    );
    if (!objetivo.length) throw new ApiError(404, 'El elemento ya no existe en la base de datos.');
    if (!objetivo[0].eliminado_en) throw new ApiError(409, 'Este registro ya está activo.');
    const { rows: posteriores } = await client.query(`
      SELECT id FROM historial WHERE entidad=$1 AND entidad_id=$2 AND id>$3 AND accion='Eliminación'
      LIMIT 1
    `, [evento.entidad, evento.entidad_id, id]);
    if (posteriores.length) throw new ApiError(409, 'Use la eliminación más reciente para restaurar el registro.');
    if (evento.entidad === 'Hallazgo') await validarRestauracionHallazgo(client, evento.entidad_id);
    let audit = null;
    if (evento.auditoria_id) {
      if (evento.entidad === 'Auditoría') {
        const { rows: arows } = await client.query(
          'SELECT * FROM auditoria WHERE id = $1', [evento.auditoria_id]
        );
        if (!arows.length) throw new ApiError(404, 'La auditoría ya no existe en la base de datos.');
        audit = arows[0];
      } else {
        audit = await getAuditoria(client, evento.auditoria_id);
        assertAuditoriaAbierta(audit);
      }
    }
    if (evento.entidad === 'Evaluación') {
      const { rows: [evaluacion] } = await client.query(
        'SELECT objetivo_codigo, nivel_actual, nivel_objetivo FROM evaluacion WHERE id=$1', [evento.entidad_id]);
      if (!audit.objetivos_alcance.includes(evaluacion.objetivo_codigo)) {
        throw new ApiError(409, 'El objetivo está fuera del alcance de la auditoría.');
      }
      if (evaluacion.nivel_actual > evaluacion.nivel_objetivo) {
        throw new ApiError(409, 'El nivel actual de la evaluación supera su objetivo.');
      }
    }
    try {
      await client.query(`UPDATE ${tabla} SET eliminado_en = NULL WHERE id = $1`, [evento.entidad_id]);
    } catch (error) {
      if (error && error.code === '23505') {
        throw new ApiError(409,
          'No se puede restaurar porque ya existe un registro activo equivalente.',
          { entidad: evento.entidad }, 'RESTAURACION_EN_CONFLICTO');
      }
      throw error;
    }
    if (evento.entidad === 'Evaluación') {
      const ids = Array.isArray(evento.detalles?.hallazgos) ? evento.detalles.hallazgos : [];
      if (ids.length) {
        await client.query(
          'UPDATE hallazgo SET eliminado_en = NULL WHERE id = ANY($1::bigint[]) AND evaluacion_id = $2', [ids, evento.entidad_id]
        );
      }
    }
    if (audit && evento.entidad !== 'Auditoría') await actualizarResponsables(client, audit);
    await registrarHistorial(client, {
      auditoriaId: evento.auditoria_id,
      entidad: evento.entidad,
      entidadId: evento.entidad_id,
      accion: 'Restauración',
      descripcion: `Se restauró un registro de tipo ${evento.entidad} desde el historial.`,
      actor: actorDesde(audit, req),
    });
    return { restaurado: true, entidad: evento.entidad, id: evento.entidad_id };
  }));

  /* ------------------------------- Informes ------------------------------ */
  app.get('/api/auditorias/:id/informe/ejecutivo', ah(async (req, res) => {
    const id = positiveId(req.params.id);
    const audit = await getAuditoria(pool, id);
    const [evaluaciones, kpis, cronograma] = await Promise.all([
      fetchEvaluaciones(pool, id),
      calcularKpis(pool, audit),
      pool.query(`SELECT * FROM actividad_cronograma WHERE auditoria_id=$1 AND eliminado_en IS NULL ORDER BY orden, fecha_inicio`, [id]),
    ]);
    const actividades = cronograma.rows;
    const conHallazgo = evaluaciones.filter((e) => e.hallazgo);
    const peso = { 'Crítico': 4, Alto: 3, Medio: 2, Bajo: 1 };
    const brechas = conHallazgo
      .sort((a, b) => (b.brecha - a.brecha) || (peso[b.hallazgo.severidad] - peso[a.hallazgo.severidad]))
      .slice(0, 5)
      .map((e) => ({
        objetivo_codigo: e.objetivo_codigo,
        objetivo_nombre: e.objetivo_nombre,
        dominio_codigo: e.dominio_codigo,
        nivel_actual: e.nivel_actual,
        nivel_objetivo: e.nivel_objetivo,
        brecha: e.brecha,
        severidad: e.hallazgo.severidad,
        hallazgo: e.hallazgo.titulo,
        plan_cierre: e.hallazgo.plan?.fecha_cierre || null,
      }));

    res.json({
      tipo: 'ejecutivo',
      generado_en: new Date().toISOString(),
      auditoria: {
        id: Number(audit.id),
        codigo: audit.codigo,
        tipo_auditoria: audit.tipo_auditoria,
        empresa_ruc: audit.empresa_ruc,
        objetivos_alcance: audit.objetivos_alcance,
        nombre: audit.nombre,
        empresa: audit.empresa,
        empresa_tipo: audit.empresa_tipo,
        empresa_sector: audit.empresa_sector,
        area_auditada: audit.area_auditada,
        auditor_lider: audit.auditor_lider,
        auditor_nombres: audit.auditor_nombres,
        auditor_apellidos: audit.auditor_apellidos,
        auditor_cedula: audit.auditor_cedula,
        fecha_inicio: audit.fecha_inicio,
        fecha_fin: audit.fecha_fin,
        estado: audit.estado,
        alcance: audit.alcance,
      },
      resumen: kpis.resumen,
      cumplimiento_por_dominio: kpis.dominios,
      hallazgos: kpis.hallazgos,
      planes: kpis.planes,
      brechas_prioritarias: brechas,
      metas: { nivel_objetivo_global: kpis.resumen.promedio_objetivo },
      cronograma: {
        total: actividades.length,
        completadas: actividades.filter((a) => a.estado === 'Completada').length,
        avance_promedio: actividades.length
          ? Math.round(actividades.reduce((s, a) => s + Number(a.avance), 0) / actividades.length)
          : 0,
        actividades,
      },
      conclusion: audit.conclusion_ejecutiva || conclusionEjecutiva(audit, kpis, brechas),
    });
  }));

  app.get('/api/auditorias/:id/informe/tecnico', ah(async (req, res) => {
    const id = positiveId(req.params.id);
    const audit = await getAuditoria(pool, id);
    const [evaluaciones, kpis, cronograma, dominios] = await Promise.all([
      fetchEvaluaciones(pool, id),
      calcularKpis(pool, audit),
      pool.query(`SELECT * FROM actividad_cronograma WHERE auditoria_id=$1 AND eliminado_en IS NULL ORDER BY orden, fecha_inicio`, [id]),
      pool.query(`SELECT codigo, nombre, tipo, descripcion FROM dominio
                  ORDER BY ${ORDEN_DOMINIO_SQL.replace('{col}', 'dominio.codigo')}`),
    ]);

    const secciones = dominios.rows.filter(d => kpis.dominios.some(k => k.codigo === d.codigo)).map((d) => {
      const objetivos = evaluaciones.filter((e) => e.dominio_codigo === d.codigo);
      const kpiDominio = kpis.dominios.find((x) => x.codigo === d.codigo) || null;
      return {
        dominio: d,
        resumen: kpiDominio,
        objetivos: objetivos.map((e) => ({
          evaluacion_id: e.id,
          objetivo_codigo: e.objetivo_codigo,
          objetivo_nombre: e.objetivo_nombre,
          nivel_actual: e.nivel_actual,
          nivel_objetivo: e.nivel_objetivo,
          brecha: e.brecha,
          justificacion: e.justificacion,
          evidencia: e.evidencia,
          hallazgo: e.hallazgo,
          actualizado_en: e.actualizado_en,
        })),
      };
    });

    res.json({
      tipo: 'tecnico',
      generado_en: new Date().toISOString(),
      auditoria: {
        id: Number(audit.id),
        codigo: audit.codigo,
        tipo_auditoria: audit.tipo_auditoria,
        empresa_ruc: audit.empresa_ruc,
        objetivos_alcance: audit.objetivos_alcance,
        nombre: audit.nombre,
        empresa: audit.empresa,
        empresa_tipo: audit.empresa_tipo,
        empresa_sector: audit.empresa_sector,
        area_auditada: audit.area_auditada,
        auditor_lider: audit.auditor_lider,
        auditor_nombres: audit.auditor_nombres,
        auditor_apellidos: audit.auditor_apellidos,
        auditor_cedula: audit.auditor_cedula,
        fecha_inicio: audit.fecha_inicio,
        fecha_fin: audit.fecha_fin,
        estado: audit.estado,
        alcance: audit.alcance,
      },
      resumen: kpis.resumen,
      hallazgos: kpis.hallazgos,
      planes: kpis.planes,
      secciones,
      cronograma: cronograma.rows,
      criterios: {
        escala: 'COBIT 2019 — capacidad de proceso de 0 (incompleto) a 5 (optimizado).',
        matriz_riesgo: 'Severidad = Impacto × Probabilidad (Bajo=1, Medio=2, Alto=3): 1 Bajo; 2 Medio; 3-4 Alto; 6-9 Crítico.',
        regla_brecha: 'Toda brecha positiva exige hallazgo, recomendación y plan de acción con fecha futura.',
      },
      conclusion: audit.conclusion_tecnica || conclusionTecnica(audit, kpis, secciones),
    });
  }));

  /* ------------------------------ Estáticos ------------------------------ */
  const RECURSOS_PUBLICOS = new Set([
    '/login', '/login.html', '/conexion.js', '/login.js', '/styles.css', '/logo.jpeg', '/favicon.ico',
  ]);

  // Distingue la primera solicitud remota de las pruebas del propio servidor.
  const accesosRemotos = new Set();
  app.get(['/login', '/login.html'], (req, res, next) => {
    const { localAddress, remoteAddress } = req.socket;
    if (req.method === 'GET' && localAddress && remoteAddress && remoteAddress !== localAddress
        && !remoteAddress.startsWith('127.') && remoteAddress !== '::1' && !accesosRemotos.has(localAddress)) {
      res.once('finish', () => {
        if (![200, 304].includes(res.statusCode) || accesosRemotos.has(localAddress)) return;
        accesosRemotos.add(localAddress);
        console.log(`Acceso remoto por ${localAddress} · Se atendió una solicitud de la página de inicio de sesión.`);
      });
    }
    next();
  });

  // Las páginas y las evidencias requieren sesión; el login y sus recursos no.
  app.use(ah(async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api')) return next();
    if (RECURSOS_PUBLICOS.has(req.path)) return next();
    await asegurarEsquema();
    const usuario = await usuarioDeSesion(req);
    if (!usuario) {
      if (ES_EDGE_SUPABASE) throw new ApiError(401, 'Sesión expirada o no iniciada.', {}, 'NO_AUTENTICADO');
      return res.redirect('/login.html');
    }
    next();
  }));

  if (EVIDENCIAS_EN_POSTGRES) {
    app.get('/uploads/:archivo', ah(async (req, res, next) => {
      const { rows } = await pool.query(
        'SELECT nombre_original, contenido FROM evidencia_adjunto WHERE archivo = $1', [req.params.archivo]
      );
      if (!rows.length) {
        if (ES_EDGE_SUPABASE) throw new ApiError(404, 'La evidencia no está disponible.');
        return next();
      }
      res.set('Cache-Control', 'private, no-store');
      res.attachment(rows[0].nombre_original);
      res.type('application/octet-stream').send(rows[0].contenido);
    }));
  }

  app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '1d' }));
  app.use(express.static(path.join(__dirname, 'public'), { index: false, extensions: ['html'] }));

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Ruta de API no encontrada.' });
  });

  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });

  /* --------------------------- Manejo de errores -------------------------- */
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);

    if (err instanceof ApiError) {
      return res.status(err.status).json({
        error: err.message,
        code: err.code,
        detalles: err.errors,
      });
    }

    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'La solicitud es demasiado grande. Cada archivo admite hasta 5 MB.' });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'El cuerpo de la petición no es JSON válido.' });
    }

    if (err.code === '23505') {
      return res.status(409).json({
        error: 'Registro duplicado: ya existe un elemento con esos datos.',
        code: 'DUPLICADO',
      });
    }
    if (err.code === '23514') {
      const mensajes = {
        PLAN_INICIO_ANTES_AUDITORIA: 'El plan no puede iniciar antes de la auditoría.',
        PLAN_CIERRE_ANTES_AUDITORIA: 'El plan no puede cerrar antes de que inicie la auditoría.',
        PLAN_CIERRE_EN_PASADO: 'El plan no puede cerrar en una fecha pasada.',
        ACT_FUERA_PERIODO_AUDITORIA: 'La actividad debe estar dentro del periodo de la auditoría.',
      };
      return res.status(422).json({
        error: mensajes[err.message] || 'Una restricción de integridad impidió guardar el registro.',
        code: err.message,
      });
    }
    if (err.code === '23503') {
      return res.status(409).json({ error: 'El registro hace referencia a un elemento inexistente.' });
    }
    if (err.code === '22P02') {
      return res.status(400).json({ error: 'Formato de dato inválido.' });
    }

    console.error('[ERROR]', err);
    return res.status(500).json({ error: 'Error interno del servidor.' });
  });

  return app;
}

function positiveId(value, field = 'id') {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new ApiError(400, 'Identificador inválido.', { [field]: 'Debe ser un entero positivo.' });
  }
  return n;
}

/* ----------------------------------------------------------------------------
 * Persistencia del hallazgo + recomendación + plan
 * -------------------------------------------------------------------------- */
// Se comparte la ruta del archivo, sin escribir una segunda copia. En ediciones
// se mantienen los respaldos históricos que eran distintos a los de la evaluación.
async function evidenciaHallazgo(client, data, adjunto, anterior, previo) {
  const h = data.hallazgo;
  const independiente = (campo) => previo?.[campo] && previo[campo] !== anterior[campo];
  let archivo = adjunto;
  if (h.evidencia_adjunto) {
    archivo = await guardarAdjunto(client, h.evidencia_adjunto);
    if (archivo.error) throw new ApiError(422, archivo.error, { 'hallazgo.evidencia_adjunto': archivo.error });
  } else if (independiente('evidencia_archivo')) {
    archivo = { archivo: previo.evidencia_archivo, archivo_nombre: previo.evidencia_archivo_nombre };
  }
  return {
    ...h,
    evidencia: h.evidencia ?? (independiente('evidencia') ? previo.evidencia : data.evidencia),
    evidencia_enlace: h.evidencia_enlace !== undefined ? h.evidencia_enlace
      : independiente('evidencia_enlace') ? previo.evidencia_enlace : data.evidencia_enlace,
    evidencia_archivo: archivo.archivo,
    evidencia_archivo_nombre: archivo.archivo_nombre,
  };
}

async function insertarHallazgoCompleto(client, evaluacionId, auditCodigo, objetivoCodigo, h) {
  const { rows } = await client.query(`
    INSERT INTO hallazgo (evaluacion_id, codigo, titulo, descripcion, severidad,
      impacto, probabilidad, evidencia, evidencia_enlace, evidencia_archivo,
      evidencia_archivo_nombre, estado, fecha_deteccion)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id
  `, [evaluacionId, codigoHallazgo(auditCodigo, objetivoCodigo), h.titulo, h.descripcion,
    h.severidad, h.impacto, h.probabilidad, h.evidencia, h.evidencia_enlace,
    h.evidencia_archivo, h.evidencia_archivo_nombre, h.estado, h.fecha_deteccion]);
  const hallazgoId = Number(rows[0].id);

  await client.query(`
    INSERT INTO recomendacion (hallazgo_id, descripcion, responsable, fecha_compromiso)
    VALUES ($1,$2,$3,$4)
  `, [hallazgoId, h.recomendacion.descripcion, h.recomendacion.responsable,
    h.recomendacion.fecha_compromiso]);

  await insertarPlan(client, hallazgoId, h.plan);
  return hallazgoId;
}

async function upsertHallazgoCompleto(client, anterior, auditCodigo, data, adjunto) {
  const { rows } = await client.query(`
    SELECT id, evidencia, evidencia_enlace, evidencia_archivo, evidencia_archivo_nombre
    FROM hallazgo WHERE evaluacion_id=$1 AND eliminado_en IS NULL
  `, [anterior.id]);
  const h = await evidenciaHallazgo(client, data, adjunto, anterior, rows[0]);
  if (!rows.length) {
    return insertarHallazgoCompleto(client, anterior.id, auditCodigo, data.objetivo_codigo, h);
  }
  const hallazgoId = Number(rows[0].id);
  await client.query(`
    UPDATE hallazgo SET titulo=$1, descripcion=$2, severidad=$3, impacto=$4,
      probabilidad=$5, evidencia=$6, evidencia_enlace=$7, evidencia_archivo=$8,
      evidencia_archivo_nombre=$9, estado=$10, fecha_deteccion=$11
    WHERE id=$12
  `, [h.titulo, h.descripcion, h.severidad, h.impacto, h.probabilidad,
    h.evidencia, h.evidencia_enlace, h.evidencia_archivo, h.evidencia_archivo_nombre, h.estado, h.fecha_deteccion, hallazgoId]);

  const { rows: reco } = await client.query(
    'SELECT id FROM recomendacion WHERE hallazgo_id=$1', [hallazgoId]
  );
  if (reco.length) {
    await client.query(`
      UPDATE recomendacion SET descripcion=$1, responsable=$2, fecha_compromiso=$3
      WHERE hallazgo_id=$4
    `, [h.recomendacion.descripcion, h.recomendacion.responsable,
      h.recomendacion.fecha_compromiso, hallazgoId]);
  } else {
    await client.query(`
      INSERT INTO recomendacion (hallazgo_id, descripcion, responsable, fecha_compromiso)
      VALUES ($1,$2,$3,$4)
    `, [hallazgoId, h.recomendacion.descripcion, h.recomendacion.responsable,
      h.recomendacion.fecha_compromiso]);
  }

  const { rows: plan } = await client.query(
    'SELECT id FROM plan_accion WHERE hallazgo_id=$1', [hallazgoId]
  );
  if (plan.length) {
    await client.query(`
      UPDATE plan_accion SET descripcion=$1, responsable=$2, fecha_inicio=$3,
        fecha_cierre=$4, estado=$5, avance=$6
      WHERE hallazgo_id=$7
    `, [h.plan.descripcion, h.plan.responsable, h.plan.fecha_inicio, h.plan.fecha_cierre,
      h.plan.estado, h.plan.avance, hallazgoId]);
  } else {
    await insertarPlan(client, hallazgoId, h.plan);
  }
  return hallazgoId;
}

function codigoHallazgo(auditCodigo, objetivoCodigo) {
  return `HAL-${auditCodigo.replace(/^AUD-/, '')}-${objetivoCodigo}`.slice(0, 40);
}

async function insertarPlan(client, hallazgoId, plan) {
  await client.query(`
    INSERT INTO plan_accion (hallazgo_id, descripcion, responsable,
      fecha_inicio, fecha_cierre, estado, avance)
    VALUES ($1,$2,$3,$4,$5,$6,$7)
  `, [hallazgoId, plan.descripcion, plan.responsable, plan.fecha_inicio,
    plan.fecha_cierre, plan.estado, plan.avance]);
}

function conclusionEjecutiva(audit, kpis, brechas) {
  const r = kpis.resumen;
  if (!r.total_evaluados) {
    return `La auditoría ${audit.codigo} — ${audit.nombre} se encuentra en estado "${audit.estado}" y aún no registra objetivos evaluados. No es posible emitir una conclusión de madurez hasta completar la evaluación de capacidad.`;
  }
  const nivel = r.promedio_actual.toFixed(1);
  const meta = r.promedio_objetivo.toFixed(1);
  const sentido = r.promedio_actual >= r.promedio_objetivo ? 'alcanza' : 'no alcanza';
  const critico = kpis.hallazgos.criticos_abiertos;
  const top = brechas.length
    ? ` Las brechas prioritarias se concentran en ${brechas.slice(0, 3).map((b) => b.objetivo_codigo).join(', ')}.`
    : '';
  return `La auditoría ${audit.codigo} evaluó ${r.total_evaluados} objetivo(s) de COBIT 2019 en ${audit.area_auditada}. El nivel de capacidad promedio observado es ${nivel}/5 frente a una meta promedio de ${meta}/5, por lo que el desempeño ${sentido} la expectativa global. El cumplimiento de objetivos es del ${r.cumplimiento_pct}% y se identificaron ${r.brechas} brecha(s). Existen ${critico} hallazgo(s) de severidad crítica sin cerrar.${top} Se recomienda priorizar los planes de acción con mayor severidad y verificar su cierre antes de declarar la auditoría como cerrada.`;
}

function conclusionTecnica(audit, kpis, secciones) {
  const r = kpis.resumen;
  const conDatos = secciones.filter((s) => s.objetivos.length > 0);
  if (!conDatos.length) {
    return `No existen evaluaciones registradas para la auditoría ${audit.codigo}. El informe técnico se limita a dejar constancia del alcance definido y del periodo de ejecución (${audit.fecha_inicio} a ${audit.fecha_fin}).`;
  }
  const detalle = conDatos.map((s) => {
    const o = s.resumen;
    return `${s.dominio.codigo}: ${o.evaluados} objetivo(s), capacidad promedio ${o.actual}/5 frente a meta ${o.objetivo}/5 y ${o.brechas} brecha(s)`;
  }).join('; ');
  return `Se evaluaron ${r.total_evaluados} objetivos COBIT 2019 con un nivel actual promedio de ${r.promedio_actual}/5 y un nivel objetivo promedio de ${r.promedio_objetivo}/5. Detalle por dominio: ${detalle}. Se registraron ${kpis.hallazgos.total} hallazgo(s) — ${kpis.hallazgos.criticos} crítico(s), ${kpis.hallazgos.altos} alto(s), ${kpis.hallazgos.medios} medio(s) y ${kpis.hallazgos.bajos} bajo(s) — y ${kpis.planes.total} plan(es) de acción, de los cuales ${kpis.planes.vencidos} se encuentran vencidos. La evidencia y los criterios aplicados se detallan por objetivo en las secciones siguientes.`;
}

module.exports = { createApp, pool, ApiError, severidadEsperada, isMeaningfulText };

/* ----------------------------------------------------------------------------
 * Arranque
 * -------------------------------------------------------------------------- */
function mostrarAccesos({ address, port }) {
  const todas = address === '0.0.0.0';
  const local = todas || address === '127.0.0.1' ? 'localhost' : address;
  const host = local.includes(':') ? `[${local}]` : local;
  console.log(`Auditoría COBIT 2019 en http://${host}:${port}`);
  if (!todas) return;

  let interfaces;
  try {
    interfaces = os.networkInterfaces();
  } catch (error) {
    console.warn('No se pudieron consultar las direcciones de red.', error.message);
    return;
  }

  for (const [nombre, direcciones] of Object.entries(interfaces)) {
    const tailscale = /^tailscale/i.test(nombre);
    if (/^(docker\d+|br-[0-9a-f]+|veth[0-9a-f]+)$/i.test(nombre)) continue;
    for (const red of direcciones || []) {
      if (red.internal || (red.family !== 'IPv4' && red.family !== 4)) continue;
      const url = `http://${red.address}:${port}`;
      console.log(tailscale ? `  Tailscale → ${url}` : `  Red local (${nombre}) → ${url}`);
      comprobarAcceso(url);
    }
  }
}

async function comprobarAcceso(url) {
  // Prueba el servidor en la IP del propio equipo. Los permisos de otros dispositivos pueden variar.
  try {
    const respuesta = await fetch(`${url}/login.html`, {
      signal: AbortSignal.timeout(4000), redirect: 'error',
    });
    if (!respuesta.ok || !(await respuesta.text()).includes('id="login-form"')) {
      throw new Error('No se recibió el formulario de inicio de sesión.');
    }
    console.log(`Inicio de sesión verificado en ${url} desde esta computadora.`);
  } catch (error) {
    console.warn(`No se pudo verificar ${url} desde esta computadora.`, error.message);
  }
}

if (require.main === module) {
  if (ALOJAMIENTO_PUBLICO && (!process.env.DATABASE_URL || ADMIN_PASSWORD.trim().length < 16)) {
    console.error('Configure DATABASE_URL y una ADMIN_PASSWORD privada de al menos 16 caracteres.');
    process.exit(1);
  }

  const app = createApp();
  asegurarEsquema()
    .then(() => console.log('Tablas de autenticación y auditoría verificadas.'))
    .catch((error) => {
      console.error('No se pudo preparar el esquema:', error.message);
      if (ALOJAMIENTO_PUBLICO) process.exit(1);
    });
  const server = app.listen(PORT, HOST, () => mostrarAccesos(server.address()));
  const shutdown = () => {
    server.close(() => pool.end().then(() => process.exit(0)));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

