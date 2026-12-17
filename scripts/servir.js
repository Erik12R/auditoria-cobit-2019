'use strict';

const express = require('express');
const path = require('node:path');
const { networkInterfaces } = require('node:os');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { configuracionSupabase } = require('../lib/configuracion-supabase');

const publicDir = path.join(__dirname, '..', 'public');
const cabecerasSolicitud = ['accept', 'authorization', 'content-type', 'x-auditor-nombre', 'x-auditor-cedula'];
const cabecerasRespuesta = ['content-type', 'content-disposition'];

function crearAplicacionWeb(configuracion, solicitar = fetch) {
  const app = express();
  const { url, clave } = configuracion;
  const prefijo = '/functions/v1/cobit';
  app.disable('x-powered-by');

  app.get('/supabase-publicacion.json', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ url, clave });
  });
  app.use(['/api', '/uploads'], express.raw({ type: 'application/json', limit: '15mb' }), async (req, res) => {
    const destino = new URL(url + prefijo + req.originalUrl);
    if (!(destino.pathname.startsWith(prefijo + '/api/') || destino.pathname.startsWith(prefijo + '/uploads/'))) {
      return res.status(404).json({ error: 'Ruta de API no encontrada.' });
    }

    const headers = new Headers({ apikey: clave });
    for (const nombre of cabecerasSolicitud) {
      const valor = req.get(nombre);
      if (valor) headers.set(nombre, valor);
    }

    res.set('Cache-Control', 'private, no-store');
    try {
      const respuesta = await solicitar(destino, {
        method: req.method,
        headers,
        body: req.body?.length && !['GET', 'HEAD'].includes(req.method) ? req.body : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(45000),
      });
      res.status(respuesta.status);
      for (const nombre of cabecerasRespuesta) {
        const valor = respuesta.headers.get(nombre);
        if (valor) res.set(nombre, valor);
      }
      if (respuesta.body) await pipeline(Readable.fromWeb(respuesta.body), res);
      else res.end();
    } catch (_) {
      if (!res.headersSent && !res.destroyed) {
        res.status(502).json({ error: 'No fue posible conectar con la API de Supabase.' });
      }
    }
  });
  app.get(['/', '/login'], (_req, res) => res.redirect('/login.html'));
  app.use(express.static(publicDir, { index: false }));
  return app;
}

if (require.main === module) {
  require('dotenv').config({ quiet: true });
  try {
    const host = process.env.HOST || '0.0.0.0';
    const puerto = Number(process.env.PORT || 3000);
    const app = crearAplicacionWeb(configuracionSupabase());
    app.listen(puerto, host, () => {
      const direccion = host === '0.0.0.0' ? 'localhost' : host;
      console.log(`Auditoría COBIT 2019 · http://${direccion}:${puerto}/login.html`);
      if (host === '0.0.0.0') {
        for (const redes of Object.values(networkInterfaces())) {
          for (const red of redes || []) {
            if (red.family === 'IPv4' && !red.internal) console.log(`  http://${red.address}:${puerto}/login.html`);
          }
        }
      }
    });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { crearAplicacionWeb };
