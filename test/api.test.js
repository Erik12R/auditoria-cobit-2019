'use strict';

/**
 * Pruebas de integración de la API contra PostgreSQL real (embedded-postgres).
 * Ejecutar con: npm test
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Client, Pool } = require('pg');
const express = require('express');

const PG_PORT = Number(process.env.PG_TEST_PORT || (55500 + Math.floor(Math.random() * 400)));
let pgServer;
let httpServer;
let baseUrl;
let pool;
let poolExterno;
let appPool;
const cuenta = { id: '383c9798-ce0d-42b2-b28d-334529502510', email: 'auditor@example.com', nombre: 'Auditor', rol: 'Auditor' };
const tokenSupabase = 'Bearer sesion-supabase-simulada';
let autorizacion;

// Fijar el calendario para poder probar Navidad, Año Nuevo y Carnaval sin depender del reloj.
const { siguienteDiaHabil: habil, feriado } = require('../public/calendario');
const HOY_PRUEBA = '2026-12-15';
process.env.FECHA_HOY = HOY_PRUEBA;

function iso(offsetDias = 0) {
  const [y, m, d] = HOY_PRUEBA.split('-').map(Number);
  const fecha = new Date(Date.UTC(y, m - 1, d + offsetDias));
  return fecha.toISOString().slice(0, 10);
}

async function api(method, ruta, body, headers = {}) {
  const opts = { method, headers: { ...headers } };
  if (autorizacion && !opts.headers.Authorization) opts.headers.Authorization = autorizacion;
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${ruta}`, opts);
  let data = null;
  try { data = await res.json(); } catch (_) { data = null; }
  return { status: res.status, data };
}

function auditPayload(over = {}) {
  return {
    nombre: 'Auditoría de gobierno y gestión de TI',
    empresa: 'Banco Pichincha',
    empresa_ruc: '1790010937001', tipo_auditoria: 'integral', acepta_datos: true,
    area_auditada: 'Dirección de Tecnología',
    auditor_nombres: 'María Fernanda',
    auditor_apellidos: 'Valdivia Torres',
    auditor_cedula: '1710034065',
    fecha_inicio: iso(0),
    fecha_fin: habil(iso(93)),
    estado: 'En ejecución',
    alcance: 'Evaluación de los procesos de gobierno y gestión de TI, incluyendo seguridad, cambios y continuidad.',
    ...over,
  };
}

function activityPayload(over = {}) {
  return {
    fase: 'Ejecución',
    actividad: 'Revisión de controles de acceso privilegiado',
    fecha_inicio: iso(1),
    fecha_fin: habil(iso(10)),
    estado: 'Pendiente',
    orden: 1,
    ...over,
  };
}

function findingPayload(over = {}) {
  return {
    titulo: 'Cuentas privilegiadas sin doble factor',
    descripcion: 'Se identificaron cuentas privilegiadas activas sin autenticación multifactor ni rotación de credenciales.',
    impacto: 'Alto',
    probabilidad: 'Medio',
    severidad: 'Crítico',
    evidencia: 'Capturas del directorio activo y registros de inicio de sesión de los últimos noventa días.',
    estado: 'Abierto',
    fecha_deteccion: iso(0),
    recomendacion: {
      descripcion: 'Implementar autenticación multifactor y rotación automática de credenciales para cuentas privilegiadas.',
      fecha_compromiso: habil(iso(20)),
    },
    plan: {
      descripcion: 'Desplegar MFA, definir rotación automática y verificar el cumplimiento con una revisión trimestral.',
      fecha_cierre: habil(iso(30)),
      estado: 'Pendiente',
      avance: 0,
    },
    ...over,
  };
}

function evalPayload(over = {}) {
  return {
    dominio_codigo: 'DSS',
    objetivo_codigo: 'DSS05',
    nivel_actual: 2,
    nivel_objetivo: 4,
    justificacion: 'El proceso presenta controles parciales y no cuenta con evidencia de revisión periódica por la dirección.',
    evidencia: 'Se revisaron registros de acceso, actas del comité y configuraciones de los servidores productivos.',
    hallazgo: findingPayload(),
    ...over,
  };
}

before(async () => {
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const databaseDir = path.join(os.tmpdir(), `cobit-pg-${Date.now()}`);
  pgServer = new EmbeddedPostgres({
    databaseDir,
    user: 'postgres',
    password: 'postgres',
    port: PG_PORT,
    persistent: false,
    autoRehydrateSymlinks: true,
  });
  await pgServer.initialise();
  await pgServer.start();
  await pgServer.createDatabase('auditoria_test');

  const connectionString = `postgres://postgres:postgres@127.0.0.1:${PG_PORT}/auditoria_test`;
  const client = new Client({ connectionString });
  await client.connect();
  await client.query('CREATE ROLE anon; CREATE ROLE authenticated;');
  await client.query(fs.readFileSync(path.join(__dirname, '..', 'supabase.sql'), 'utf8'));
  await client.end();

  process.env.SUPABASE_DB_URL = connectionString;
  const { createApp, pool: poolInterno } = require('../server');
  appPool = poolInterno;
  appPool.on('error', () => {});

  const { crearAplicacionWeb } = require('../scripts/servir');
  const app = express();
  app.use('/functions/v1/cobit', (req, _res, next) => {
    if (req.get('Authorization') === tokenSupabase) req.usuarioSupabase = cuenta;
    next();
  }, createApp());
  app.use(crearAplicacionWeb({
    url: 'https://prueba.supabase.co', clave: 'sb_publishable_prueba',
  }, (destino, opciones) => {
    assert.equal(destino.origin, 'https://prueba.supabase.co');
    assert.equal(opciones.headers.get('apikey'), 'sb_publishable_prueba');
    return fetch(baseUrl + destino.pathname + destino.search, opciones);
  }));
  await new Promise((resolve) => {
    httpServer = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${httpServer.address().port}`;

  // Pool independiente solo para inspeccionar la base de datos.
  poolExterno = new Pool({ connectionString });
  pool = poolExterno;
});

after(async () => {
  if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
  if (appPool) await appPool.end().catch(() => {});
  if (poolExterno) await poolExterno.end().catch(() => {});
  if (pgServer) await pgServer.stop().catch(() => {});
});

let auditId;
let evalId;
let findingId;
let actividadId;

test('protege la aplicación con inicio de sesión', async () => {
  // El login es público: página y script disponibles sin sesión.
  const login = await fetch(`${baseUrl}/login.html`);
  assert.equal(login.status, 200);
  const loginHtml = await login.text();
  assert.ok(loginHtml.includes('login-form'));
  assert.ok(loginHtml.includes('login.js'));

  const loginJs = await fetch(`${baseUrl}/login.js`);
  assert.equal(loginJs.status, 200);

  // Sin sesión, la aplicación redirige al login.
  const portada = await fetch(`${baseUrl}/`, { redirect: 'manual' });
  assert.equal(portada.status, 302);
  assert.equal(portada.headers.get('location'), '/login.html');

  // Sin sesión, la API responde 401.
  const sinSesion = await api('GET', '/api/dominios');
  assert.equal(sinSesion.status, 401);
  assert.equal(sinSesion.data.code, 'NO_AUTENTICADO');
  assert.equal((await api('GET', '/api/inicio')).status, 401);

  const sesionVacia = await api('GET', '/api/auth/sesion');
  assert.equal(sesionVacia.status, 401);

  assert.equal((await api('GET', '/api/dominios', undefined, {
    Authorization: 'Bearer token-invalido',
  })).status, 401);

  autorizacion = tokenSupabase;
  const sesion = await api('GET', '/api/auth/sesion');
  assert.equal(sesion.status, 200);
  assert.deepEqual(sesion.data.usuario, cuenta);

  const conSesion = await api('GET', '/api/dominios');
  assert.equal(conSesion.status, 200);
  assert.equal(conSesion.data.length, 5);
});

test('la carga inicial agrupa la sesión, catálogos y auditorías sin requerir una auditoría creada', async () => {
  const inicio = await api('GET', '/api/inicio?auditoria=99999');
  assert.equal(inicio.status, 200);
  assert.deepEqual(inicio.data.usuario, cuenta);
  assert.equal(inicio.data.dominios.length, 5);
  assert.equal(inicio.data.objetivos.length, 40);
  assert.ok(inicio.data.empresas.empresas.length > 0);
  assert.deepEqual(inicio.data.auditorias, []);
  assert.equal(inicio.data.auditoria, null);
});

test('health y catálogos COBIT', async () => {
  const health = await api('GET', '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);

  const dominios = await api('GET', '/api/dominios');
  assert.equal(dominios.status, 200);
  assert.equal(dominios.data.length, 5);
  assert.deepEqual(dominios.data.map((d) => d.codigo), ['EDM', 'APO', 'BAI', 'DSS', 'MEA']);
  assert.equal(dominios.data.find((d) => d.codigo === 'EDM').tipo, 'Gobierno');
  assert.equal(dominios.data.filter((d) => d.tipo === 'Gestión').length, 4);

  const objetivos = await api('GET', '/api/objetivos');
  assert.equal(objetivos.data.length, 40);
  assert.equal(objetivos.data.filter((o) => o.dominio_codigo === 'EDM').length, 5);
  assert.equal(objetivos.data.filter((o) => o.dominio_codigo === 'APO').length, 14);
  assert.equal(objetivos.data.filter((o) => o.dominio_codigo === 'BAI').length, 11);
  assert.equal(objetivos.data.filter((o) => o.dominio_codigo === 'DSS').length, 6);
  assert.equal(objetivos.data.filter((o) => o.dominio_codigo === 'MEA').length, 4);

  const dss = await api('GET', '/api/objetivos?dominio=DSS');
  assert.deepEqual(dss.data.map((o) => o.codigo), ['DSS01', 'DSS02', 'DSS03', 'DSS04', 'DSS05', 'DSS06']);
  assert.ok(!dss.data.some((o) => o.codigo.startsWith('APO')));

  const invalido = await api('GET', '/api/objetivos?dominio=XYZ');
  assert.equal(invalido.status, 422);

  const empresas = await api('GET', '/api/empresas');
  assert.equal(empresas.status, 200);
  assert.ok(Array.isArray(empresas.data.empresas));
  assert.ok(empresas.data.empresas.length >= 40);
  assert.ok(empresas.data.tipos.includes('Pública'));
  assert.ok(empresas.data.tipos.includes('Privada'));
  const pichincha = empresas.data.empresas.find((e) => e.nombre === 'Banco Pichincha');
  assert.equal(pichincha.tipo, 'Privada');
  assert.ok(pichincha.sector.length > 2);
});

test('sirve la interfaz y responde 404 en rutas de API inexistentes', async () => {
  const auth = { Authorization: autorizacion };
  const home = await fetch(`${baseUrl}/index.html`);
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type') || '', /text\/html/);
  const html = await home.text();
  assert.ok(html.includes('<main id="main"'));
  assert.ok(html.includes('app.js'));
  assert.ok(html.includes('logo.jpeg'));

  const css = await fetch(`${baseUrl}/styles.css`, { headers: auth });
  assert.equal(css.status, 200);

  const logo = await fetch(`${baseUrl}/logo.jpeg`, { headers: auth });
  assert.equal(logo.status, 200);
  assert.match(logo.headers.get('content-type') || '', /image\/jpeg/);

  const desconocida = await fetch(`${baseUrl}/api/no-existe`, { headers: auth });
  assert.equal(desconocida.status, 404);
  const cuerpo = await desconocida.json();
  assert.ok(cuerpo.error);
});

test('rechaza auditorías con datos incoherentes', async () => {
  const fechas = await api('POST', '/api/auditorias', auditPayload({ fecha_inicio: iso(10), fecha_fin: iso(5) }));
  assert.equal(fechas.status, 422);
  assert.ok(fechas.data.detalles.fecha_fin);

  const basura = await api('POST', '/api/auditorias', auditPayload({ nombre: 'asdf asdf', alcance: '   ' }));
  assert.equal(basura.status, 422);
  assert.ok(basura.data.detalles.nombre);
  assert.ok(basura.data.detalles.alcance);

  const pasada = await api('POST', '/api/auditorias', auditPayload({ fecha_inicio: iso(-1) }));
  assert.equal(pasada.status, 422);
  assert.ok(pasada.data.detalles.fecha_inicio);

  const limite = await api('POST', '/api/auditorias', auditPayload({ fecha_fin: iso(60) }));
  assert.equal(limite.status, 422);
  assert.ok(limite.data.detalles.fecha_fin);

  const empresa = await api('POST', '/api/auditorias', auditPayload({ empresa: 'Empresa Inventada S.A.' }));
  assert.equal(empresa.status, 422);
  assert.ok(empresa.data.detalles.empresa);

  const cedula = await api('POST', '/api/auditorias', auditPayload({ auditor_cedula: '0102030405' }));
  assert.equal(cedula.status, 422);
  assert.ok(cedula.data.detalles.auditor_cedula);

  const persona = await api('POST', '/api/auditorias', auditPayload({ auditor_nombres: 'M4ría' }));
  assert.equal(persona.status, 422);
  assert.ok(persona.data.detalles.auditor_nombres);

  const codigo = await api('POST', '/api/auditorias', auditPayload({ codigo: 'MAL-CODIGO' }));
  assert.equal(codigo.status, 422);
  assert.ok(codigo.data.detalles.codigo);
});

test('crea auditoría con código automático y empresa del catálogo', async () => {
  const ok = await api('POST', '/api/auditorias', auditPayload());
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  auditId = ok.data.id;
  assert.ok(auditId > 0);
  assert.match(ok.data.codigo, /^AUD-\d{4}-\d{3}$/);
  assert.equal(ok.data.empresa, 'Banco Pichincha');
  assert.equal(ok.data.empresa_tipo, 'Privada');
  assert.equal(ok.data.empresa_sector, 'Banca');
  assert.equal(ok.data.auditor_lider, 'María Fernanda Valdivia Torres');
  assert.equal(ok.data.auditor_cedula, '1710034065');

  const listado = await api('GET', '/api/auditorias');
  assert.equal(listado.status, 200);
  assert.ok(listado.data.some((a) => a.id === auditId));

  // El código es inmutable una vez creada la auditoría.
  const cambioCodigo = await api('PUT', `/api/auditorias/${auditId}`, auditPayload({ codigo: 'AUD-2026-999' }));
  assert.equal(cambioCodigo.status, 422);
  assert.ok(cambioCodigo.data.detalles.codigo);
});

test('exige registrar el cronograma antes de evaluar objetivos', async () => {
  const r = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload());
  assert.equal(r.status, 409);
  assert.equal(r.data.code, 'CRONOGRAMA_REQUERIDO');
});

test('registra cronograma con responsable automático y días hábiles', async () => {
  const fuera = await api('POST', `/api/auditorias/${auditId}/cronograma`,
    activityPayload({ fecha_fin: iso(200) }));
  assert.equal(fuera.status, 422);
  assert.ok(fuera.data.detalles.fecha_fin);

  // El sábado/domingo se corre al lunes; el responsable es el auditor líder.
  const sabado = iso(4);
  const ok = await api('POST', `/api/auditorias/${auditId}/cronograma`,
    activityPayload({ fecha_inicio: sabado, fecha_fin: sabado }));
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  assert.equal(ok.data.fecha_inicio, habil(sabado));
  assert.equal(ok.data.fecha_fin, habil(sabado));
  assert.equal(ok.data.responsable, 'María Fernanda Valdivia Torres');
  assert.equal(ok.data.avance, 0);
  actividadId = ok.data.id;
});

test('rechaza evaluaciones con brecha sin hallazgo', async () => {
  const r = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({ hallazgo: undefined }));
  assert.equal(r.status, 422);
  assert.ok(r.data.detalles.hallazgo);
});

test('rechaza severidad crítica con impacto y probabilidad bajos', async () => {
  const r = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
    hallazgo: findingPayload({ impacto: 'Bajo', probabilidad: 'Bajo', severidad: 'Crítico' }),
  }));
  assert.equal(r.status, 422);
  assert.ok(r.data.detalles.hallazgo.severidad);
});

test('rechaza combinaciones de matriz de riesgo incoherentes', async () => {
  const casos = [
    { impacto: 'Alto', probabilidad: 'Alto', severidad: 'Medio' },
    { impacto: 'Medio', probabilidad: 'Medio', severidad: 'Crítico' },
    { impacto: 'Bajo', probabilidad: 'Medio', severidad: 'Alto' },
  ];
  for (const c of casos) {
    const r = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
      hallazgo: findingPayload(c),
    }));
    assert.equal(r.status, 422, JSON.stringify(c));
    assert.ok(r.data.detalles.hallazgo.severidad, JSON.stringify(c));
  }
});

test('rechaza plan con fecha de cierre pasada', async () => {
  const pasado = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
    hallazgo: findingPayload({
      plan: { ...findingPayload().plan, fecha_cierre: iso(-1) },
    }),
  }));
  assert.equal(pasado.status, 422);
  assert.ok(pasado.data.detalles.hallazgo.plan.fecha_cierre);
});

test('rechaza textos de relleno y fechas incoherentes', async () => {
  const relleno = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
    justificacion: 'asdf asdf asdf asdf asdf asdf',
  }));
  assert.equal(relleno.status, 422);
  assert.ok(relleno.data.detalles.justificacion);

  const evidenciaCorta = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
    evidencia: 'poco texto',
  }));
  assert.equal(evidenciaCorta.status, 422);
  assert.ok(evidenciaCorta.data.detalles.evidencia);

  const recoPasada = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
    hallazgo: findingPayload({
      recomendacion: { ...findingPayload().recomendacion, fecha_compromiso: iso(-5) },
      plan: { ...findingPayload().plan, fecha_cierre: iso(40) },
    }),
  }));
  assert.equal(recoPasada.status, 422);
  assert.ok(recoPasada.data.detalles.hallazgo.recomendacion.fecha_compromiso);

  const deteccionFutura = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
    hallazgo: findingPayload({ fecha_deteccion: iso(5) }),
  }));
  assert.equal(deteccionFutura.status, 422);
  assert.ok(deteccionFutura.data.detalles.hallazgo.fecha_deteccion);

  const enlaceInvalido = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
    evidencia_enlace: 'drive.google.com/sin-protocolo',
  }));
  assert.equal(enlaceInvalido.status, 422);
  assert.ok(enlaceInvalido.data.detalles.evidencia_enlace);
});

test('rechaza objetivo que no pertenece al dominio indicado', async () => {
  const r = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
    dominio_codigo: 'APO', objetivo_codigo: 'DSS01',
  }));
  assert.equal(r.status, 422);
  assert.ok(r.data.detalles.dominio_codigo);
});

test('crea evaluación con brecha, evidencia adjunta, hallazgo y plan automático', async () => {
  const adjunto = {
    nombre: 'acta-comite.txt',
    dataUrl: `data:text/plain;base64,${Buffer.from('Acta del comité de seguridad con hallazgos.').toString('base64')}`,
  };
  const r = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
    evidencia_enlace: 'https://drive.google.com/file/d/evidencia-dss05/view',
    evidencia_adjunto: adjunto,
    hallazgo: findingPayload({ evidencia_adjunto: adjunto }),
  }));
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.objetivo_codigo, 'DSS05');
  assert.equal(r.data.brecha, 2);
  assert.equal(r.data.evidencia_enlace, 'https://drive.google.com/file/d/evidencia-dss05/view');
  assert.ok(r.data.evidencia_archivo.startsWith('/uploads/'));
  assert.equal(r.data.hallazgo.severidad, 'Crítico');
  assert.ok(r.data.hallazgo.codigo.startsWith('HAL-'));
  // El responsable siempre es el auditor líder de la sesión.
  assert.equal(r.data.hallazgo.recomendacion.responsable, 'María Fernanda Valdivia Torres');
  assert.equal(r.data.hallazgo.plan.responsable, 'María Fernanda Valdivia Torres');
  assert.equal(r.data.hallazgo.plan.fecha_inicio, r.data.hallazgo.fecha_deteccion);
  assert.equal(r.data.hallazgo.plan.avance, 0);
  assert.ok(r.data.hallazgo.evidencia_archivo.startsWith('/uploads/'));
  evalId = r.data.id;
  findingId = r.data.hallazgo.id;
});

test('impide duplicar el mismo objetivo en la misma auditoría', async () => {
  const r = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
    objetivo_codigo: 'DSS05', dominio_codigo: 'DSS',
  }));
  assert.equal(r.status, 409);
  assert.equal(r.data.code, 'OBJETIVO_DUPLICADO');
});

test('bloquea hallazgos cuando el nivel actual cubre el objetivo', async () => {
  const conHallazgo = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
    objetivo_codigo: 'MEA01', dominio_codigo: 'MEA', nivel_actual: 4, nivel_objetivo: 4,
  }));
  assert.equal(conHallazgo.status, 422);
  assert.ok(conHallazgo.data.detalles.hallazgo);

  const sinHallazgo = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
    objetivo_codigo: 'MEA01', dominio_codigo: 'MEA', nivel_actual: 4, nivel_objetivo: 4,
    hallazgo: undefined,
  }));
  assert.equal(sinHallazgo.status, 201);
  assert.equal(sinHallazgo.data.brecha, 0);
  assert.equal(sinHallazgo.data.hallazgo, null);
});

test('no permite dejar en cero la brecha si existe un hallazgo', async () => {
  const r = await api('PUT', `/api/evaluaciones/${evalId}`, evalPayload({
    nivel_actual: 4, nivel_objetivo: 4, hallazgo: undefined,
  }));
  assert.equal(r.status, 409);
  assert.equal(r.data.code, 'EVAL_CON_HALLAZGO');
});

test('elimina el hallazgo de forma lógica y permite corregir la brecha', async () => {
  const del = await api('DELETE', `/api/hallazgos/${findingId}`);
  assert.equal(del.status, 200);
  assert.equal(del.data.logico, true);

  // Ya no aparece en la matriz de hallazgos.
  const hallazgos = await api('GET', `/api/auditorias/${auditId}/hallazgos`);
  assert.equal(hallazgos.status, 200);
  assert.ok(!hallazgos.data.some((h) => h.id === findingId));

  const r = await api('PUT', `/api/evaluaciones/${evalId}`, evalPayload({
    nivel_actual: 4, nivel_objetivo: 4, hallazgo: undefined,
  }));
  assert.equal(r.status, 200);
  assert.equal(r.data.brecha, 0);
  assert.equal(r.data.hallazgo, null);

  // El registro sigue existiendo físicamente: la eliminación fue lógica.
  const { rows } = await pool.query('SELECT eliminado_en FROM hallazgo WHERE id = $1', [findingId]);
  assert.ok(rows[0].eliminado_en);
});

test('elimina y restaura una evaluación junto con su hallazgo', async () => {
  const creada = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
    dominio_codigo: 'APO', objetivo_codigo: 'APO13', nivel_actual: 1, nivel_objetivo: 4,
  }));
  assert.equal(creada.status, 201, JSON.stringify(creada.data));
  const idEval = creada.data.id;
  const idHall = creada.data.hallazgo.id;

  const del = await api('DELETE', `/api/evaluaciones/${idEval}`);
  assert.equal(del.status, 200);
  assert.equal(del.data.logico, true);

  let detalle = await api('GET', `/api/auditorias/${auditId}`);
  assert.ok(!detalle.data.evaluaciones.some((e) => e.id === idEval));

  const hist = await api('GET', `/api/auditorias/${auditId}/historial`);
  const evento = hist.data.find((h) => h.entidad === 'Evaluación'
    && h.accion === 'Eliminación' && Number(h.entidad_id) === Number(idEval));
  assert.ok(evento);
  assert.ok(Array.isArray(evento.detalles.hallazgos));
  assert.ok(evento.detalles.hallazgos.map(String).includes(String(idHall)));

  const rest = await api('POST', `/api/historial/${evento.id}/restaurar`);
  assert.equal(rest.status, 200, JSON.stringify(rest.data));

  detalle = await api('GET', `/api/auditorias/${auditId}`);
  const vuelta = detalle.data.evaluaciones.find((e) => e.id === idEval);
  assert.ok(vuelta);
  assert.ok(vuelta.hallazgo);
  assert.equal(vuelta.hallazgo.id, idHall);
});

test('valida y deriva el avance de los planes de acción', async () => {
  const r = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
    objetivo_codigo: 'BAI06', dominio_codigo: 'BAI', nivel_actual: 2, nivel_objetivo: 4,
  }));
  assert.equal(r.status, 201);
  const planId = r.data.hallazgo.plan.id;

  const rango = await api('PUT', `/api/planes/${planId}`, { estado: 'En curso', avance: 150 });
  assert.equal(rango.status, 422);
  assert.ok(rango.data.detalles.avance);

  const pendiente = await api('PUT', `/api/planes/${planId}`, { estado: 'Pendiente', avance: 55 });
  assert.equal(pendiente.status, 200);
  assert.equal(pendiente.data.avance, 0);

  const completado = await api('PUT', `/api/planes/${planId}`, { estado: 'Completado', avance: 40 });
  assert.equal(completado.status, 200);
  assert.equal(completado.data.estado, 'Completado');
  assert.equal(completado.data.avance, 100);
});

test('actualiza actividades del cronograma y deriva su avance', async () => {
  const update = await api('PUT', `/api/cronograma/${actividadId}`, activityPayload({
    fecha_inicio: habil(iso(7)), fecha_fin: habil(iso(10)), estado: 'Completada', avance: 40,
  }));
  assert.equal(update.status, 200);
  assert.equal(update.data.avance, 100);
  assert.equal(update.data.responsable, 'María Fernanda Valdivia Torres');

  const pendiente = await api('PUT', `/api/cronograma/${actividadId}`, activityPayload({
    fecha_inicio: habil(iso(7)), fecha_fin: habil(iso(10)), estado: 'Pendiente', avance: 70,
  }));
  assert.equal(pendiente.status, 200);
  assert.equal(pendiente.data.avance, 0);
});

test('calcula KPIs y rechaza auditorías inexistentes', async () => {
  const r = await api('GET', `/api/auditorias/${auditId}/kpis`);
  assert.equal(r.status, 200);
  assert.ok(r.data.resumen.total_evaluados >= 2);
  assert.ok(r.data.dominios.length === 5);
  assert.ok(r.data.hallazgos.criticos >= 1);
  assert.equal(typeof r.data.resumen.cumplimiento_pct, 'number');

  const noExiste = await api('GET', '/api/auditorias/999999');
  assert.equal(noExiste.status, 404);
});

test('la carga inicial recupera la auditoría activa con los mismos datos e indicadores del detalle', async () => {
  const inicio = await api('GET', `/api/inicio?auditoria=${auditId}`);
  assert.equal(inicio.status, 200);
  assert.equal(inicio.data.auditoria.id, auditId);
  const detalle = await api('GET', `/api/auditorias/${auditId}`);
  assert.deepEqual(inicio.data.auditoria.evaluaciones, detalle.data.evaluaciones);
  assert.deepEqual(inicio.data.auditoria.cronograma, detalle.data.cronograma);
  assert.deepEqual(inicio.data.auditoria.kpis, detalle.data.kpis);
  assert.equal(Object.hasOwn(inicio.data, 'historial'), false);

  const sinCoincidencia = await api('GET', '/api/inicio?auditoria=999999');
  assert.equal(sinCoincidencia.status, 200);
  assert.equal(sinCoincidencia.data.auditoria.id, sinCoincidencia.data.auditorias[0].id);
});

test('genera informes ejecutivo y técnico con empresa y auditor', async () => {
  const ejecutivo = await api('GET', `/api/auditorias/${auditId}/informe/ejecutivo`);
  assert.equal(ejecutivo.status, 200);
  assert.equal(ejecutivo.data.tipo, 'ejecutivo');
  assert.equal(ejecutivo.data.auditoria.empresa, 'Banco Pichincha');
  assert.equal(ejecutivo.data.auditoria.empresa_tipo, 'Privada');
  assert.equal(ejecutivo.data.auditoria.auditor_cedula, '1710034065');
  assert.ok(ejecutivo.data.conclusion.length > 50);
  assert.ok(Array.isArray(ejecutivo.data.brechas_prioritarias));
  assert.equal(ejecutivo.data.cumplimiento_por_dominio.length, 5);

  const tecnico = await api('GET', `/api/auditorias/${auditId}/informe/tecnico`);
  assert.equal(tecnico.status, 200);
  assert.equal(tecnico.data.tipo, 'tecnico');
  assert.equal(tecnico.data.secciones.length, 5);
  assert.ok(tecnico.data.conclusion.length > 50);
  assert.ok(tecnico.data.secciones.some((s) => s.objetivos.some((o) => o.objetivo_codigo === 'BAI06')));
  assert.ok(Array.isArray(tecnico.data.cronograma));
});

test('no permite cerrar auditoría con planes pendientes y bloquea cambios al cerrar', async () => {
  const auditoriaCierre = await api('POST', '/api/auditorias', auditPayload({
    nombre: 'Auditoría de cierre controlado',
    auditor_nombres: 'Carlos Andrés',
    auditor_apellidos: 'Mendoza Ruiz',
    auditor_cedula: '0523456788',
  }));
  assert.equal(auditoriaCierre.status, 201);
  const id = auditoriaCierre.data.id;
  assert.match(auditoriaCierre.data.codigo, /^AUD-\d{4}-\d{3}$/);

  // Sin cronograma no se puede evaluar.
  const sinCrono = await api('POST', `/api/auditorias/${id}/evaluaciones`, evalPayload({
    objetivo_codigo: 'EDM01', dominio_codigo: 'EDM', nivel_actual: 1, nivel_objetivo: 4,
  }));
  assert.equal(sinCrono.status, 409);
  assert.equal(sinCrono.data.code, 'CRONOGRAMA_REQUERIDO');

  const crono = await api('POST', `/api/auditorias/${id}/cronograma`, activityPayload({
    fecha_inicio: iso(1), fecha_fin: iso(5),
  }));
  assert.equal(crono.status, 201);
  assert.equal(crono.data.responsable, 'Carlos Andrés Mendoza Ruiz');

  const evaluacion = await api('POST', `/api/auditorias/${id}/evaluaciones`, evalPayload({
    objetivo_codigo: 'EDM01', dominio_codigo: 'EDM', nivel_actual: 1, nivel_objetivo: 4,
  }));
  assert.equal(evaluacion.status, 201);
  assert.equal(evaluacion.data.hallazgo.plan.responsable, 'Carlos Andrés Mendoza Ruiz');

  const cierreBloqueado = await api('PUT', `/api/auditorias/${id}`, auditPayload({
    nombre: 'Auditoría de cierre controlado',
    auditor_nombres: 'Carlos Andrés',
    auditor_apellidos: 'Mendoza Ruiz',
    auditor_cedula: '0523456788',
    estado: 'Cerrada',
  }));
  assert.equal(cierreBloqueado.status, 422);
  assert.equal(cierreBloqueado.data.code, 'CIERRE_CON_PLANES');

  const planId = evaluacion.data.hallazgo.plan.id;
  const completar = await api('PUT', `/api/planes/${planId}`, { estado: 'Completado' });
  assert.equal(completar.status, 200);
  assert.equal(completar.data.avance, 100);

  const cierreOk = await api('PUT', `/api/auditorias/${id}`, auditPayload({
    nombre: 'Auditoría de cierre controlado',
    auditor_nombres: 'Carlos Andrés',
    auditor_apellidos: 'Mendoza Ruiz',
    auditor_cedula: '0523456788',
    estado: 'Cerrada',
  }));
  assert.equal(cierreOk.status, 200);
  assert.equal(cierreOk.data.estado, 'Cerrada');

  const nuevaEval = await api('POST', `/api/auditorias/${id}/evaluaciones`, evalPayload({
    objetivo_codigo: 'EDM02', dominio_codigo: 'EDM', nivel_actual: 1, nivel_objetivo: 4,
  }));
  assert.equal(nuevaEval.status, 409);
  assert.equal(nuevaEval.data.code, 'AUDITORIA_CERRADA');

  const borrar = await api('DELETE', `/api/evaluaciones/${evaluacion.data.id}`);
  assert.equal(borrar.status, 409);

  // La eliminación de la auditoría es lógica y reversible.
  const borrarAuditoria = await api('DELETE', `/api/auditorias/${id}`);
  assert.equal(borrarAuditoria.status, 200);
  assert.equal(borrarAuditoria.data.logico, true);
  const listado = await api('GET', '/api/auditorias');
  assert.ok(!listado.data.some((a) => a.id === id));

  const historial = await api('GET', '/api/historial');
  const evento = historial.data.find((h) => String(h.entidad) === 'Auditoría'
    && h.accion === 'Eliminación' && Number(h.entidad_id) === Number(id));
  assert.ok(evento);
  const restaurar = await api('POST', `/api/historial/${evento.id}/restaurar`);
  assert.equal(restaurar.status, 200);
  const despues = await api('GET', '/api/auditorias');
  assert.ok(despues.data.some((a) => a.id === id));
});

test('registra el historial con autor y fecha', async () => {
  const r = await api('GET', `/api/historial?auditoria_id=${auditId}`);
  assert.equal(r.status, 200);
  assert.ok(r.data.length >= 3);
  const creacion = r.data.find((h) => h.accion === 'Creación' && h.entidad === 'Auditoría');
  assert.ok(creacion);
  assert.equal(creacion.actor_nombre, 'María Fernanda Valdivia Torres');
  assert.equal(creacion.actor_cedula, '1710034065');
  assert.ok(creacion.fecha_hora);
  assert.ok(r.data.some((h) => h.entidad === 'Evaluación' && h.accion === 'Creación'));
  assert.ok(r.data.some((h) => h.entidad === 'Cronograma' && h.accion === 'Creación'));
  assert.ok(r.data.some((h) => h.entidad === 'Hallazgo' && h.accion === 'Eliminación'));
});

test('valida estructura de error JSON para cuerpos inválidos', async () => {
  const res = await fetch(`${baseUrl}/api/auditorias`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: autorizacion },
    body: '{ esto no es json',
  });
  assert.equal(res.status, 400);
  const data = await res.json();
  assert.ok(data.error);

  const idInvalido = await api('GET', '/api/auditorias/abc');
  assert.equal(idInvalido.status, 400);
});

test('rechaza crear una auditoría cerrada sin evaluaciones', async () => {
  const r = await api('POST', '/api/auditorias', auditPayload({ estado: 'Cerrada' }));
  assert.equal(r.status, 422);
  assert.ok(r.data.detalles.estado);
});

test('exige la cédula completa sin truncar ni retirar caracteres', async () => {
  for (const auditor_cedula of ['17100340650', '1710034065x', '17-10034065']) {
    const r = await api('POST', '/api/auditorias', auditPayload({ auditor_cedula }));
    assert.equal(r.status, 422);
    assert.ok(r.data.detalles.auditor_cedula);
  }
});

test('valida longitudes antes de insertar los datos de auditoría', async () => {
  const r = await api('POST', '/api/auditorias', auditPayload({
    nombre: 'Revisión de sistemas '.repeat(10),
    area_auditada: 'Departamento de tecnología '.repeat(10),
  }));
  assert.equal(r.status, 422);
  assert.ok(r.data.detalles.nombre);
  assert.ok(r.data.detalles.area_auditada);
});

test('editar una auditoría iniciada conserva sus conclusiones hasta borrarlas expresamente', async () => {
  const conclusiones = { conclusion_ejecutiva: 'Resultado para dirección', conclusion_tecnica: 'Resultado detallado' };
  const r = await api('POST', '/api/auditorias', auditPayload(conclusiones));
  assert.equal(r.status, 201);
  const ruta = `/api/auditorias/${r.data.id}`;
  const editada = auditPayload({ area_auditada: 'Dirección de sistemas' });
  process.env.FECHA_HOY = habil(iso(1));
  try {
    const cambio = await api('PUT', ruta, editada);
    assert.equal(cambio.status, 200);
    assert.equal(cambio.data.conclusion_ejecutiva, conclusiones.conclusion_ejecutiva);
    assert.equal(cambio.data.conclusion_tecnica, conclusiones.conclusion_tecnica);
    const borrar = await api('PUT', ruta, { ...editada, conclusion_ejecutiva: null });
    assert.equal(borrar.status, 200);
    assert.equal(borrar.data.conclusion_ejecutiva, null);
    assert.equal(borrar.data.conclusion_tecnica, conclusiones.conclusion_tecnica);
  } finally {
    process.env.FECHA_HOY = HOY_PRUEBA;
  }
});

test('rechaza fechas invertidas, cédulas alteradas y valores no numéricos del cronograma', async () => {
  for (const [campo, datos] of [
    ['fecha_fin', { fecha_inicio: habil(iso(12)), fecha_fin: habil(iso(1)) }],
    ['auditor_cedula', { auditor_nombres: 'Elena', auditor_apellidos: 'Torres', auditor_cedula: '17100340650' }],
    ['orden', { orden: true }],
    ['avance', { estado: 'En curso', avance: [25] }],
  ]) {
    const r = await api('POST', `/api/auditorias/${auditId}/cronograma`, activityPayload(datos));
    assert.equal(r.status, 422, campo);
    assert.ok(r.data.detalles[campo]);
  }
});

test('rechaza niveles no numéricos, enlaces incompletos y adjuntos vacíos', async () => {
  for (const [campo, valor] of [
    ['nivel_actual', false], ['nivel_objetivo', ' '], ['nivel_actual', [3]],
    ['evidencia_enlace', 'https:sin-barras'], ['evidencia_enlace', 'https://example.org/' + 'a'.repeat(500)],
    ['evidencia_adjunto', { nombre: 'acta.txt', dataUrl: 'data:text/plain;base64,???' }],
    ['evidencia_adjunto', { nombre: 'acta.txt' }],
  ]) {
    const r = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
      dominio_codigo: 'MEA', objetivo_codigo: 'MEA02', nivel_actual: 4, nivel_objetivo: 4,
      hallazgo: undefined, [campo]: valor,
    }));
    assert.equal(r.status, 422, campo);
    assert.ok(r.data.detalles[campo]);
  }
});

test('admite dos evidencias de 5 MB y rechaza el exceso por archivo', async () => {
  const adjunto = { nombre: 'informe.txt', dataUrl: 'data:text/plain;base64,' + Buffer.alloc(5 * 1024 * 1024, 65).toString('base64') };
  const ruta = `/api/auditorias/${auditId}/evaluaciones`;
  const payload = evalPayload({ dominio_codigo: 'EDM', objetivo_codigo: 'EDM04',
    evidencia_adjunto: adjunto, hallazgo: findingPayload({ evidencia_adjunto: adjunto }) });
  const r = await api('POST', ruta, payload);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.ok(r.data.evidencia_archivo);
  assert.ok(r.data.hallazgo.evidencia_archivo);
  const exceso = await api('POST', ruta, { ...payload, objetivo_codigo: 'EDM05',
    evidencia_adjunto: { ...adjunto, dataUrl: adjunto.dataUrl.replace(/=$/, 'A') } });
  assert.equal(exceso.status, 422);
  assert.ok(exceso.data.detalles.evidencia_adjunto);
});

test('no permite restaurar un hallazgo cuando la brecha ya se corrigió', async () => {
  const historial = await api('GET', `/api/auditorias/${auditId}/historial`);
  const evento = historial.data.find((h) => h.entidad === 'Hallazgo'
    && h.accion === 'Eliminación' && Number(h.entidad_id) === findingId);
  assert.ok(evento);
  for (const ruta of [`/api/hallazgos/${findingId}/restaurar`, `/api/historial/${evento.id}/restaurar`]) {
    const r = await api('POST', ruta);
    assert.equal(r.status, 409);
  }
});

test('el historial solo restaura eliminaciones vigentes y los planes archivados no se editan', async () => {
  const creada = await api('POST', `/api/auditorias/${auditId}/evaluaciones`, evalPayload({
    dominio_codigo: 'MEA', objetivo_codigo: 'MEA04',
  }));
  assert.equal(creada.status, 201);
  const id = creada.data.id;
  const ruta = `/api/planes/${creada.data.hallazgo.plan.id}`;
  const del = await api('DELETE', `/api/evaluaciones/${id}`);
  assert.equal(del.status, 200);
  const eventos = await api('GET', `/api/auditorias/${auditId}/historial`);
  const evento = (accion) => eventos.data.find((e) => e.entidad === 'Evaluación'
    && e.accion === accion && Number(e.entidad_id) === id);
  const restaurar = (accion) => api('POST', `/api/historial/${evento(accion).id}/restaurar`);
  assert.equal((await api('PUT', ruta, { estado: 'Completado' })).status, 404);
  assert.equal((await restaurar('Creación')).status, 422);
  assert.equal((await restaurar('Eliminación')).status, 200);
  assert.equal((await restaurar('Eliminación')).status, 409);
});

test('cambiar el auditor líder actualiza las actividades, recomendaciones y planes', async () => {
  const ruta = `/api/auditorias/${auditId}`;
  const cambio = await api('PUT', ruta, auditPayload({
    auditor_nombres: 'Carlos Andrés', auditor_apellidos: 'Mendoza Ruiz', auditor_cedula: '0523456788',
  }));
  assert.equal(cambio.status, 200);
  const { data } = await api('GET', ruta);
  const h = data.evaluaciones.find((e) => e.hallazgo).hallazgo;
  assert.equal(data.cronograma[0].responsable, 'Carlos Andrés Mendoza Ruiz');
  assert.equal(h.recomendacion.responsable, data.auditor_lider);
  assert.equal(h.plan.responsable, data.auditor_lider);
});

test('cuenta tres meses de calendario al iniciar el último día de un mes largo', async () => {
  process.env.FECHA_HOY = '2026-11-30';
  try {
    const fechas = { fecha_inicio: '2026-11-30', fecha_fin: '2027-03-01' };
    const r = await api('POST', '/api/auditorias', auditPayload(fechas));
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const fuera = await api('POST', '/api/auditorias', auditPayload({
      fecha_inicio: '2027-03-01', fecha_fin: '2027-06-10',
    }));
    assert.equal(fuera.status, 422);
    assert.ok(fuera.data.detalles.fecha_inicio);
  } finally {
    process.env.FECHA_HOY = HOY_PRUEBA;
  }
});

test('eliminar el hallazgo sin corregir la brecha impide cerrar la auditoría', async () => {
  const creada = await api('POST', '/api/auditorias', auditPayload());
  assert.equal(creada.status, 201);
  const ruta = `/api/auditorias/${creada.data.id}`;
  assert.equal((await api('POST', `${ruta}/cronograma`, activityPayload())).status, 201);
  const evaluacion = await api('POST', `${ruta}/evaluaciones`, evalPayload());
  assert.equal(evaluacion.status, 201);
  const hallazgo = evaluacion.data.hallazgo.id;
  assert.equal((await api('DELETE', `/api/hallazgos/${hallazgo}`)).status, 200);
  const cierre = await api('PUT', ruta, auditPayload({ estado: 'Cerrada' }));
  assert.equal(cierre.status, 422);
  assert.equal(cierre.data.code, 'CIERRE_SIN_HALLAZGO');
  assert.match(cierre.data.detalles.estado, /DSS05/);
  assert.equal((await api('POST', `/api/hallazgos/${hallazgo}/restaurar`)).status, 200);
  const pendientes = await api('PUT', ruta, auditPayload({ estado: 'Cerrada' }));
  assert.equal(pendientes.data.code, 'CIERRE_CON_PLANES');
});

test('calendario ecuatoriano con descansos trasladados, Carnaval y Viernes Santo', () => {
  assert.equal(feriado('2026-05-25'), 'Batalla de Pichincha');
  assert.equal(habil('2026-04-30'), '2026-05-04');
  assert.equal(habil('2026-12-25'), '2026-12-28');
  assert.equal(habil('2027-02-06'), '2027-02-10');
  assert.equal(habil('2027-03-26'), '2027-03-29');
  assert.equal(habil('2027-04-30'), '2027-05-03');
  assert.equal(habil('2027-08-09'), '2027-08-10');
  assert.equal(habil('2027-11-01'), '2027-11-03');
  assert.equal(habil('2028-02-28'), '2028-03-01');
  assert.equal(habil('2030-11-01'), '2030-11-05');
});

test('rechaza feriados en auditorías, actividades y planes, permite periodos que los atraviesan', async () => {
  for (const [campo, fecha] of [['fecha_inicio', '2026-12-25'], ['fecha_fin', '2027-03-26']]) {
    const r = await api('POST', '/api/auditorias', auditPayload({ [campo]: fecha }));
    assert.equal(r.status, 422);
    assert.match(r.data.detalles[campo], /feriado/i);
  }
  const a = await api('POST', '/api/auditorias', auditPayload());
  const ruta = `/api/auditorias/${a.data.id}`;
  const c = await api('POST', ruta + '/cronograma', activityPayload({
    fecha_inicio: '2026-12-24', fecha_fin: '2026-12-28',
  }));
  assert.equal(c.status, 201);
  const nochevieja = await api('POST', ruta + '/cronograma', activityPayload({
    fecha_inicio: '2026-12-31', fecha_fin: '2027-01-04', orden: 2,
  }));
  assert.equal(nochevieja.status, 201);
  assert.equal(nochevieja.data.fecha_inicio, '2026-12-31');
  assert.equal(nochevieja.data.fecha_fin, '2027-01-04');
  for (const [method, url] of [['POST', ruta + '/cronograma'], ['PUT', '/api/cronograma/' + c.data.id]]) {
    const r = await api(method, url, activityPayload({ fecha_inicio: '2026-12-25', fecha_fin: '2027-02-08' }));
    assert.equal(r.status, 422);
    assert.match(r.data.detalles.fecha_inicio, /Navidad/);
    assert.match(r.data.detalles.fecha_fin, /Carnaval/);
  }
  const h = findingPayload();
  h.recomendacion.fecha_compromiso = '2027-01-01';
  h.plan.fecha_cierre = '2027-02-09';
  const r = await api('POST', ruta + '/evaluaciones', evalPayload({ hallazgo: h }));
  assert.equal(r.status, 422);
  assert.match(r.data.detalles.hallazgo.recomendacion.fecha_compromiso, /Año Nuevo/);
  assert.match(r.data.detalles.hallazgo.plan.fecha_cierre, /Carnaval/);
});

test('la brecha reutiliza el texto, enlace y archivo de la evaluación al crear y editar', async () => {
  const a = await api('POST', '/api/auditorias', auditPayload());
  const ruta = `/api/auditorias/${a.data.id}`;
  await api('POST', ruta + '/cronograma', activityPayload());
  const payload = evalPayload({
    evidencia_enlace: 'https://example.org/acta',
    evidencia_adjunto: { nombre: 'acta.txt', dataUrl: 'data:text/plain;base64,YWN0YQ==' },
  });
  delete payload.hallazgo.evidencia;
  const archivos = async () => (await pool.query('SELECT COUNT(*)::int AS total FROM evidencia_adjunto')).rows[0].total;
  const antes = await archivos();
  const r = await api('POST', ruta + '/evaluaciones', payload);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(await archivos(), antes + 1);
  assert.ok(r.data.evidencia_archivo);
  const adjunto = await fetch(baseUrl + r.data.evidencia_archivo, { headers: { Authorization: autorizacion } });
  assert.equal(adjunto.status, 200);
  assert.match(adjunto.headers.get('content-disposition'), /acta\.txt/);
  assert.equal(await adjunto.text(), 'acta');
  assert.equal((await fetch(baseUrl + r.data.evidencia_archivo)).status, 401);
  delete payload.evidencia_adjunto;
  payload.evidencia = 'El equipo verificó los informes de seguimiento y las firmas de aprobación.';
  payload.evidencia_enlace = 'https://example.org/seguimiento';
  const ed = await api('PUT', '/api/evaluaciones/' + r.data.id, payload);
  assert.equal(ed.status, 200);
  assert.equal(await archivos(), antes + 1);
  assert.equal(ed.data.evidencia, payload.evidencia);
  for (const res of [r, ed]) {
    for (const key of ['evidencia', 'evidencia_enlace', 'evidencia_archivo', 'evidencia_archivo_nombre']) {
      assert.equal(res.data.hallazgo[key], res.data[key]);
    }
  }
  const antiguo = evalPayload({ hallazgo: findingPayload({
    evidencia_adjunto: { nombre: 'anexo.txt', dataUrl: 'data:text/plain;base64,YW5leG8=' },
  }) });
  const separado = await api('PUT', '/api/evaluaciones/' + r.data.id, antiguo);
  assert.equal(separado.status, 200);
  const nuevo = await api('PUT', '/api/evaluaciones/' + r.data.id, payload);
  assert.equal(nuevo.data.hallazgo.evidencia, antiguo.hallazgo.evidencia);
  assert.equal(nuevo.data.hallazgo.evidencia_archivo, separado.data.hallazgo.evidencia_archivo);
  assert.notEqual(nuevo.data.hallazgo.evidencia_archivo, nuevo.data.evidencia_archivo);
});

test('Eliminados muestra bajas vigentes aunque salgan del historial reciente y permite reactivarlas', async () => {
  const a = await api('POST', '/api/auditorias', auditPayload());
  const ruta = `/api/auditorias/${a.data.id}`;
  const c = await api('POST', ruta + '/cronograma', activityPayload());
  const e = await api('POST', ruta + '/evaluaciones', evalPayload());
  const listar = async () => {
    const r = await api('GET', '/api/eliminados');
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data.filter((item) => item.auditoria_codigo === a.data.codigo);
  };
  const restaurar = (registro) => api('POST', `/api/historial/${registro.id}/restaurar`);
  const actividad = '/api/cronograma/' + c.data.id;
  await api('DELETE', actividad);
  const [primera] = await listar();
  assert.equal((await restaurar(primera)).status, 200);
  await api('DELETE', actividad);
  await api('DELETE', '/api/evaluaciones/' + e.data.id);
  await api('DELETE', ruta);
  await pool.query(`INSERT INTO historial (auditoria_id, entidad, accion, descripcion, actor_nombre)
    SELECT $1, 'Auditoría', 'Actualización', 'Revisión de la bitácora', 'Auditor' FROM generate_series(1, 501)`, [a.data.id]);
  const bajas = await listar();
  assert.deepEqual(bajas.map((item) => item.entidad), ['Auditoría', 'Evaluación', 'Cronograma']);
  assert.equal(bajas[1].con_hallazgo, true);
  assert.match(bajas[1].bloqueo, /auditoría/);
  assert.notEqual(bajas[2].id, primera.id);
  assert.equal((await restaurar(bajas[0])).status, 200);
  assert.equal((await restaurar(primera)).status, 409);
  for (const registro of await listar()) {
    assert.equal(registro.bloqueo, null);
    assert.equal((await restaurar(registro)).status, 200);
  }
  assert.equal((await listar()).length, 0);
  const hallazgo = e.data.hallazgo.id;
  assert.equal((await api('DELETE', '/api/hallazgos/' + hallazgo)).status, 200);
  const [baja] = await listar();
  assert.equal(baja.entidad, 'Hallazgo');
  assert.equal((await restaurar(baja)).status, 200);
  assert.equal((await listar()).length, 0);
  const activa = await api('GET', ruta);
  assert.equal(activa.data.evaluaciones[0].hallazgo.id, hallazgo);
  assert.equal(activa.data.cronograma.length, 1);
});

test('los seis tipos proponen el alcance y el primer fin hábil permitido', async () => {
  for (const [tipo_auditoria, fecha_fin, objetivos] of [
    ['diagnostico', '2026-12-24', 'EDM01 APO01 APO12 APO13 BAI06 DSS01 DSS05 MEA01'],
    ['itgc', '2026-12-29', 'BAI06 BAI07 BAI10 DSS01 DSS02 DSS05'],
    ['seguridad', '2027-01-13', 'EDM03 APO12 APO13 APO14 DSS04 DSS05 MEA02 MEA03'],
    ['cumplimiento', '2027-01-27', 'APO01 MEA01 MEA02 MEA03 MEA04'],
    ['gobierno', '2026-12-29', 'EDM01 EDM02 EDM03 EDM04 EDM05 APO02 APO05'],
    ['integral', '2027-03-15', null],
  ]) {
    const r = await api('POST', '/api/auditorias', auditPayload({ tipo_auditoria, fecha_fin: undefined }));
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.equal(r.data.fecha_fin, fecha_fin);
    if (objetivos) assert.equal(r.data.objetivos_alcance.join(' '), objetivos);
    else assert.equal(new Set(r.data.objetivos_alcance).size, 40);
    const corto = await api('PUT', '/api/auditorias/' + r.data.id, auditPayload({ tipo_auditoria, fecha_fin: iso(7) }));
    assert.equal(corto.status, 422);
    assert.match(corto.data.detalles.fecha_fin, /mínimo/);
    const largo = await api('PUT', '/api/auditorias/' + r.data.id, auditPayload({ tipo_auditoria }));
    assert.equal(largo.status, 200);
    assert.equal(largo.data.fecha_fin, habil(iso(93)));
  }
});

test('exige tipo, RUC, aceptación explícita y una selección válida', async () => {
  for (const [campo, valor] of [
    ['tipo_auditoria', 'desconocido'], ['tipo_auditoria', undefined],
    ['empresa_ruc', ''], ['empresa_ruc', '179001093700X'], ['empresa_ruc', '0000000000001'],
    ['acepta_datos', 'true'], ['acepta_datos', false], ['acepta_datos', undefined],
    ['objetivos_alcance', ['APO01']], ['objetivos_alcance', ['EDM01', 'EDM01', 'EDM02', 'APO01', 'MEA04']],
    ['objetivos_alcance', ['EDM01', 'EDM02', 'EDM03', 'EDM04', 'EDM99']],
  ]) {
    const r = await api('POST', '/api/auditorias', auditPayload({ tipo_auditoria: 'diagnostico', [campo]: valor }));
    assert.equal(r.status, 422);
    assert.ok(r.data.detalles[campo], campo);
  }
});

test('el catálogo público completa el RUC cuando el servidor conserva el listado anterior', () => {
  const { empresasConRuc } = require('../public/empresas');
  const nombre = 'Universidad Técnica de Cotopaxi (UTC)';
  const empresa = { nombre, tipo: 'Pública', sector: 'Educación superior' };
  const anterior = { nombre: 'Automotores y Anexos (Aymesa)', tipo: 'Privada' };

  assert.deepEqual(empresasConRuc([empresa, anterior]), [{ ...empresa, ruc: '0560001270001' }]);
  assert.equal(empresasConRuc([{ ...empresa, ruc: '0560001270001' }]).length, 1);
});

test('el catálogo informa el RUC y la API impide asignar el de otra empresa al contrato', async () => {
  const catalogo = await api('GET', '/api/empresas');
  assert.equal(catalogo.status, 200);
  const empresas = catalogo.data.empresas;
  assert.ok(empresas.length > 40);
  assert.equal(new Set(empresas.map(e => e.ruc)).size, empresas.length);
  for (const empresa of empresas) assert.match(empresa.ruc, /^[0-9]{10}001$/);
  const anterior = auditPayload();
  const empresa = 'Universidad Técnica de Cotopaxi (UTC)';
  const alta = await api('POST', '/api/auditorias', { ...anterior, empresa, empresa_ruc: undefined });
  assert.equal(alta.status, 201);
  assert.equal(alta.data.empresa_ruc, '0560001270001');
  assert.match(alta.data.contrato.texto, /0560001270001/);

  const url = '/api/auditorias/' + alta.data.id;
  const otraEmpresa = 'Banco de la Producción (Produbanco)';
  const equivocada = await api('PUT', url, { ...anterior, empresa: otraEmpresa, empresa_ruc: '0560001270001' });
  assert.equal(equivocada.status, 422);
  assert.ok(equivocada.data.detalles.empresa_ruc);
  const editada = await api('PUT', url, { ...anterior, empresa: otraEmpresa, empresa_ruc: undefined });
  assert.equal(editada.status, 200);
  assert.equal(editada.data.empresa_ruc, '1790368718001');
  assert.match(editada.data.contrato.texto, /1790368718001/);
});

test('el contrato conserva la aceptación original y solicita una nueva si cambia el contenido', async () => {
  const body = auditPayload({ tipo_auditoria: 'diagnostico',
    objetivos_alcance: ['EDM02', 'EDM03', 'APO01', 'DSS05', 'MEA04'] });
  const r = await api('POST', '/api/auditorias', body);
  assert.equal(r.status, 201);
  const ruta = '/api/auditorias/' + r.data.id;
  const contrato = r.data.contrato;
  assert.equal(contrato.aceptado_por, cuenta.email);
  assert.equal(contrato.usuario_id, cuenta.id);
  assert.equal(contrato.acepta_datos, true);
  assert.ok(Date.parse(contrato.aceptado_en));
  assert.match(contrato.texto, /1790010937001/);
  assert.match(contrato.texto, /EDM02, EDM03, APO01, DSS05, MEA04/);
  const sinCambios = await api('PUT', ruta, { ...body, acepta_datos: undefined, estado: 'En revisión' });
  assert.equal(sinCambios.status, 200);
  assert.deepEqual(sinCambios.data.contrato, contrato);
  const editada = { ...body, area_auditada: 'Gestión financiera' };
  const fallo = await api('PUT', ruta, { ...editada, acepta_datos: false });
  assert.equal(fallo.status, 422);
  assert.ok(fallo.data.detalles.acepta_datos);
  assert.deepEqual((await api('GET', ruta)).data.contrato, contrato);
  const cambio = await api('PUT', ruta, editada);
  assert.match(cambio.data.contrato.texto, /Gestión financiera/);
  const identidad = activityPayload({ auditor_nombres: 'Carlos Andrés', auditor_apellidos: 'Mendoza Ruiz', auditor_cedula: '0523456788' });
  assert.equal((await api('POST', ruta + '/cronograma', identidad)).status, 422);
  assert.equal((await api('POST', ruta + '/cronograma', { ...identidad, acepta_datos: true })).status, 201);
  assert.match((await api('GET', ruta)).data.contrato.texto, /Carlos Andrés/);
});

test('el alcance rige las evaluaciones, informes, cambios de tipo y reactivaciones', async () => {
  const a = await api('POST', '/api/auditorias', auditPayload({ tipo_auditoria: 'itgc' }));
  const ruta = '/api/auditorias/' + a.data.id;
  await api('POST', ruta + '/cronograma', activityPayload());
  const crear = ruta + '/evaluaciones';
  const valido = evalPayload({ nivel_actual: 4, nivel_objetivo: 4, hallazgo: undefined });
  const r = await api('POST', crear, valido);
  assert.equal(r.status, 201);
  const editar = '/api/evaluaciones/' + r.data.id;
  for (const [metodo, url] of [['POST', crear], ['PUT', editar]]) {
    const alto = await api(metodo, url, { ...valido, nivel_actual: 5 });
    assert.equal(alto.status, 422);
    assert.match(alto.data.detalles.nivel_actual, /superar/);
    const fuera = await api(metodo, url, { ...valido, objetivo_codigo: 'DSS06' });
    assert.equal(fuera.status, 422);
    assert.match(fuera.data.detalles.objetivo_codigo, /alcance/);
  }
  const indicadores = await api('GET', ruta + '/kpis');
  assert.equal(indicadores.data.resumen.total_objetivos, 6);
  assert.equal(indicadores.data.resumen.total_evaluados, 1);
  assert.deepEqual(indicadores.data.dominios.map(d => d.codigo), ['BAI', 'DSS']);
  for (const informe of ['ejecutivo', 'tecnico']) {
    const { data } = await api('GET', ruta + '/informe/' + informe);
    assert.equal(data.auditoria.tipo_auditoria, 'itgc');
    assert.equal(data.auditoria.empresa_ruc, a.data.empresa_ruc);
    assert.equal(data.resumen.total_objetivos, 6);
    assert.equal((data.secciones || data.cumplimiento_por_dominio).length, 2);
  }
  const cambio = auditPayload({ tipo_auditoria: 'gobierno' });
  assert.equal((await api('PUT', ruta, cambio)).data.code, 'ALCANCE_CON_EVALUACIONES');
  assert.equal((await api('DELETE', editar)).status, 200);
  assert.equal((await api('PUT', ruta, cambio)).status, 200);
  const baja = (await api('GET', '/api/eliminados')).data.find(e => e.auditoria_codigo === a.data.codigo);
  assert.match(baja.bloqueo, /alcance/);
  assert.equal((await api('POST', '/api/historial/' + baja.id + '/restaurar')).status, 409);
});

test('los endpoints de negocio requieren un token de Supabase', async () => {
  autorizacion = undefined;
  const bloqueado = await api('GET', '/api/dominios', undefined, { Cookie: 'cobit_sesion=antigua' });
  assert.equal(bloqueado.status, 401);
  assert.equal(bloqueado.data.code, 'NO_AUTENTICADO');
});

test('Eliminados usa el historial únicamente si falta la ruta en el servidor anterior', async () => {
  const { consultarEliminados } = require('../public/eliminados');
  const eventos = [
    { id: 5, entidad: 'Auditoría', entidad_id: 1, auditoria_id: 1, auditoria_nombre: 'TI', accion: 'Eliminación' },
    { id: 4, entidad: 'Cronograma', entidad_id: 1, auditoria_id: 1, accion: 'Restauración' },
    { id: 3, entidad: 'Cronograma', entidad_id: 1, auditoria_id: 1, accion: 'Eliminación' },
    { id: 2, entidad: 'Evaluación', entidad_id: 1, auditoria_id: 1, accion: 'Eliminación',
      detalles: { objetivo: 'EDM01', hallazgos: [1] } },
    { id: 1, entidad: 'Evaluación', entidad_id: 1, auditoria_id: 1, accion: 'Eliminación' },
  ];
  const anterior = await consultarEliminados(async ruta => {
    if (ruta === '/eliminados') throw Object.assign(new Error('Ruta de API no encontrada.'), { status: 404 });
    if (ruta === '/auditorias') return [];
    assert.equal(ruta, '/historial');
    return eventos;
  });
  assert.equal(anterior.parcial, true);
  assert.deepEqual(anterior.registros.map(r => r.nombre), ['TI', 'EDM01']);
  assert.equal(anterior.registros[1].con_hallazgo, true);
  assert.match(anterior.registros[1].bloqueo, /auditoría/);
  const actual = await consultarEliminados(async ruta => {
    assert.equal(ruta, '/eliminados');
    return [];
  });
  assert.deepEqual(actual, { parcial: false, registros: [] });
  for (const status of [401, 403, 500]) {
    await assert.rejects(consultarEliminados(async ruta => {
      assert.equal(ruta, '/eliminados');
      throw Object.assign(new Error(), { status });
    }), { status });
  }
});

test('el calendario incluye todos los días de descanso nacional y las extensiones anunciadas', () => {
  const esperados = {
    2025: '01-01 01-02 01-03 03-03 03-04 04-17 04-18 05-02 05-23 08-11 10-09 10-10 11-03 11-04 12-25',
    2026: '01-01 01-02 02-16 02-17 04-03 04-30 05-01 05-25 08-10 10-09 11-02 11-03 11-20 12-25',
    2027: '01-01 02-08 02-09 03-26 04-30 05-24 08-09 10-08 11-01 11-02 12-25',
    2028: '01-01 02-28 02-29 04-14 05-01 05-26 08-11 10-09 11-02 11-03 12-25',
    2029: '01-01 02-12 02-13 03-30 04-30 05-25 08-10 10-08 11-01 11-02 12-25',
    2030: '01-01 03-04 03-05 04-19 05-03 05-24 08-09 10-11 11-01 11-04 12-25',
  };
  for (const [anio, dias] of Object.entries(esperados)) {
    const encontrados = [];
    for (let i = 1; i <= 366; i++) {
      const fecha = new Date(Date.UTC(Number(anio), 0, i)).toISOString().slice(0, 10);
      if (fecha.startsWith(anio) && feriado(fecha)) encontrados.push(fecha.slice(5));
    }
    assert.equal(encontrados.join(' '), dias, anio);
  }
});

test('agrupa extensiones, feriados consecutivos y fines de semana incluso al cambiar de mes o año', () => {
  const { descansosDelAnio, errorFecha } = require('../public/calendario');
  for (const [inicio, fin, retorno, total] of [
    ['2025-01-01', '2025-01-05', '2025-01-06', 5],
    ['2025-04-17', '2025-04-20', '2025-04-21', 4],
    ['2026-01-01', '2026-01-04', '2026-01-05', 4],
    ['2026-04-30', '2026-05-03', '2026-05-04', 4],
    ['2026-10-31', '2026-11-03', '2026-11-04', 4],
    ['2026-11-20', '2026-11-22', '2026-11-23', 3],
    ['2027-02-06', '2027-02-09', '2027-02-10', 4],
    ['2028-02-26', '2028-02-29', '2028-03-01', 4],
    ['2028-12-30', '2029-01-01', '2029-01-02', 3],
  ]) {
    for (const anio of new Set([inicio.slice(0, 4), fin.slice(0, 4)])) {
      const lista = descansosDelAnio(Number(anio)).filter(d => d.inicio === inicio);
      assert.equal(lista.length, 1, inicio);
      assert.equal(lista[0].fin, fin);
      assert.equal(lista[0].retorno, retorno);
      assert.equal(lista[0].total, total);
    }
    assert.equal(habil(inicio), retorno);
    assert.equal(errorFecha(retorno), '');
  }
  assert.equal(feriado('2026-12-24'), '');
  assert.equal(feriado('2026-12-31'), '');
  assert.match(errorFecha('2027-02-08'), /Carnaval.*10\/02\/2027/);
});

test('Nochevieja y otras celebraciones conservan la jornada que les corresponde', () => {
  const { celebracion, errorFecha } = require('../public/calendario');
  assert.match(celebracion('2026-12-31'), /Nochevieja/);
  assert.match(celebracion('2026-12-24'), /Nochebuena/);
  assert.equal(habil('2026-12-31'), '2026-12-31');
  assert.equal(errorFecha('2026-12-31'), '');
  assert.match(celebracion('2028-12-31'), /Nochevieja/);
  assert.equal(habil('2028-12-31'), '2029-01-02');
  assert.match(celebracion('2027-08-10'), /Primer Grito/);
  assert.equal(feriado('2027-08-09'), 'Primer Grito de Independencia');
  assert.match(celebracion('2027-03-25'), /Jueves Santo/);
  assert.equal(habil('2027-03-25'), '2027-03-25');
});
