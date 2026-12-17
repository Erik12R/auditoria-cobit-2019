'use strict';

require('dotenv').config({ quiet: true });

const { spawn, spawnSync } = require('node:child_process');
const { createServer } = require('node:net');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { esSupabase } = require('../lib/postgres');
const { setTimeout: esperar } = require('node:timers/promises');

const raiz = path.resolve(__dirname, '..');
const local = 'http://127.0.0.1:3100';
const puertoPublico = '8443';
const carpetaPrivada = path.join(raiz, '.publicacion');
const archivoPrivado = path.join(carpetaPrivada, 'admin-password');

function ejecutar(programa, args, opciones = {}) {
  const resultado = spawnSync(programa, args, { cwd: raiz, encoding: 'utf8', ...opciones });
  if (resultado.error) throw resultado.error;
  if (resultado.status !== 0) {
    throw new Error([programa, ...args].join(' ') + ' falló. ' + (resultado.stderr || '').trim());
  }
  return resultado.stdout;
}

function prepararEntorno() {
  if (!process.env.DATABASE_URL) throw new Error('Falta la conexión PostgreSQL en el archivo .env del proyecto.');
  const db = new URL(process.env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(db.protocol)) throw new Error('DATABASE_URL debe apuntar a PostgreSQL.');
  const supabase = esSupabase(db.href);
  if (!supabase) {
    const nombre = 'auditoria_cobit_publica';
    if (decodeURIComponent(db.pathname) === '/' + nombre) {
      throw new Error('La conexión de origen debe apuntar a la base habitual del proyecto.');
    }
    db.pathname = '/' + nombre;
  }

  fs.mkdirSync(carpetaPrivada, { recursive: true, mode: 0o700 });
  let password = supabase ? process.env.ADMIN_PASSWORD : '';
  if (!password) {
    try {
      fs.writeFileSync(archivoPrivado, randomBytes(24).toString('base64url') + '\n', { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    password = fs.readFileSync(archivoPrivado, 'utf8').trim();
  }

  return {
    ...process.env,
    DATABASE_URL: db.href,
    ADMIN_USER: supabase ? (process.env.ADMIN_USER || 'admin').trim().toLowerCase() : 'admin',
    ADMIN_PASSWORD: password,
    HOST: '127.0.0.1',
    PORT: '3100',
    TZ: 'America/Guayaquil',
    COBIT_PUBLICO: 'true',
    EVIDENCIAS_EN_POSTGRES: 'true',
    UPLOADS_DIR: path.join(carpetaPrivada, 'uploads'),
  };
}

async function esperarServicio(base, trabajo, intentos, validarLogin) {
  for (let intento = 0; intento < intentos; intento++) {
    if (trabajo.error) throw trabajo.error;
    const { proceso } = trabajo;
    if (proceso.exitCode !== null || proceso.signalCode !== null) {
      throw new Error('El proceso terminó antes de que estuviera disponible ' + base);
    }
    try {
      const salud = await fetch(base + '/api/health', { signal: AbortSignal.timeout(2000) });
      if (salud.ok && (await salud.json()).servicio === 'auditoria-cobit-2019') {
        if (!validarLogin) return;
        const login = await fetch(base + '/login.html', { signal: AbortSignal.timeout(2000) });
        if (login.ok && (await login.text()).includes('id="login-form"')) return;
      }
    } catch (_) { /* El proceso o el dominio HTTPS todavía están arrancando. */ }
    await esperar(1000);
  }
  throw new Error('No se pudo abrir la aplicación en ' + base);
}

async function verificarInicioSesion(base, entorno) {
  const respuesta = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario: entorno.ADMIN_USER, password: entorno.ADMIN_PASSWORD }),
    signal: AbortSignal.timeout(5000),
  });
  if (!respuesta.ok) {
    throw new Error('El enlace HTTPS responde, pero la cuenta de administrador no pudo iniciar sesión.');
  }
  const cookie = respuesta.headers.get('set-cookie');
  if (!cookie?.startsWith('cobit_sesion=') || !/;\s*Secure(?:;|$)/i.test(cookie)) {
    throw new Error('La aplicación no devolvió una cookie segura de sesión.');
  }
  await fetch(base + '/api/auth/logout', {
    method: 'POST',
    headers: { Cookie: cookie.split(';')[0] },
    signal: AbortSignal.timeout(5000),
  });
}

function comprobarPuertoLocal() {
  return new Promise((resolve, reject) => {
    const comprobacion = createServer();
    comprobacion.once('error', reject);
    comprobacion.listen(3100, '127.0.0.1', () => comprobacion.close(resolve));
  });
}

function observarProceso(proceso) {
  let error;
  proceso.once('error', causa => { error = causa; });
  const terminado = new Promise(resolve => proceso.once('close', resolve));
  return { proceso, terminado, get error() { return error; } };
}

async function iniciar() {
  const estado = JSON.parse(ejecutar('tailscale', ['status', '--json']));
  const dominio = (estado.Self?.DNSName || '').replace(/\.$/, '');
  if (estado.BackendState !== 'Running' || !dominio.endsWith('.ts.net')) {
    throw new Error('Conecta Tailscale en esta computadora y vuelve a ejecutar el comando.');
  }
  const configuracion = JSON.parse(ejecutar('tailscale', ['funnel', 'status', '--json']));
  if (configuracion?.TCP?.[puertoPublico]) {
    throw new Error('El puerto público 8443 ya está en uso por Tailscale. Ejecuta tailscale funnel status para identificarlo.');
  }

  await comprobarPuertoLocal();
  const entorno = prepararEntorno();
  ejecutar(process.execPath, ['scripts/preparar-base.js'], { env: entorno, stdio: 'inherit' });
  const servidor = observarProceso(
    spawn(process.execPath, ['server.js'], { cwd: raiz, env: entorno, stdio: 'inherit' })
  );
  let embudo;
  const cerrar = () => {
    embudo?.proceso.kill('SIGTERM');
    servidor.proceso.kill('SIGTERM');
  };
  process.once('SIGINT', cerrar);
  process.once('SIGTERM', cerrar);
  try {
    await esperarServicio(local, servidor, 20, false);
    embudo = observarProceso(
      spawn('tailscale', ['funnel', '--https=' + puertoPublico, local], { cwd: raiz, stdio: 'inherit' })
    );
    const basePublica = 'https://' + dominio + ':' + puertoPublico;
    await esperarServicio(basePublica, embudo, 50, true);
    await verificarInicioSesion(basePublica, entorno);
    const url = basePublica + '/login.html';
    fs.writeFileSync(path.join(raiz, 'publicacion.json'), JSON.stringify({ url }, null, 2) + '\n');
    console.log('\nEnlace verificado   ' + url);
    const usaClaveConfigurada = esSupabase(entorno.DATABASE_URL) && Boolean(process.env.ADMIN_PASSWORD);
    console.log('Usuario inicial   ' + entorno.ADMIN_USER);
    console.log('Contraseña inicial configurada en   ' + (usaClaveConfigurada ? '.env' : archivoPrivado));
    console.log('Para conectar GitHub Pages, confirma y sube el cambio de publicacion.json desde GitHub Desktop.');
    console.log('Mantén esta terminal abierta mientras quieras recibir conexiones.');
    await Promise.race([servidor.terminado, embudo.terminado]);
  } finally {
    cerrar();
    process.removeListener('SIGINT', cerrar);
    process.removeListener('SIGTERM', cerrar);
  }
}

iniciar().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
