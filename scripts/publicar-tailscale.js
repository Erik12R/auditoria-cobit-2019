'use strict';

require('dotenv').config({ quiet: true });

const { spawn, spawnSync } = require('node:child_process');
const { createServer } = require('node:net');
const path = require('node:path');
const { setTimeout: esperar } = require('node:timers/promises');

const raiz = path.resolve(__dirname, '..');
const local = 'http://127.0.0.1:3100';
const puertoPublico = '8443';

function ejecutar(programa, args, opciones = {}) {
  const resultado = spawnSync(programa, args, { cwd: raiz, encoding: 'utf8', ...opciones });
  if (resultado.error) throw resultado.error;
  if (resultado.status !== 0) {
    throw new Error([programa, ...args].join(' ') + ' falló. ' + (resultado.stderr || '').trim());
  }
  return resultado.stdout;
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
  const entorno = { ...process.env, HOST: '127.0.0.1', PORT: '3100' };
  const servidor = observarProceso(
    spawn(process.execPath, ['scripts/servir.js'], { cwd: raiz, env: entorno, stdio: 'inherit' })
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
    console.log('\nEnlace verificado   ' + basePublica + '/login.html');
    console.log('Acceso con correo y contraseña de Supabase Auth.');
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
