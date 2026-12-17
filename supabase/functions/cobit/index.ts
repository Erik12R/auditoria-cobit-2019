import process from 'node:process';
import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import express from 'express';

process.env.COBIT_SUPABASE_EDGE = 'true';
const { default: api } = await import('../../../server.js');
const app = express();
app.disable('x-powered-by');

const origen = Deno.env.get('COBIT_ORIGEN') || 'https://erik12r.github.io';
const publicables = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}');
const claves = [Deno.env.get('SUPABASE_ANON_KEY'), ...Object.values(publicables)]
  .filter((clave) => typeof clave === 'string' && clave.length > 0)
  .map((clave) => Buffer.from(clave));

app.use('/cobit', (req, res, next) => {
  res.vary('Origin');
  res.set('Cache-Control', 'no-store');
  const solicitante = req.get('Origin');
  if (solicitante && solicitante !== origen) {
    return res.status(403).json({ error: 'Origen de la solicitud no autorizado.' });
  }
  if (solicitante) res.set('Access-Control-Allow-Origin', origen);
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'apikey, content-type, x-cobit-session, x-auditor-nombre, x-auditor-cedula');
    return res.sendStatus(204);
  }
  if (!req.path.startsWith('/api/') && !req.path.startsWith('/uploads/')) {
    return res.status(404).json({ error: 'Ruta de API no encontrada.' });
  }
  const recibida = Buffer.from(req.get('apikey') || '');
  if (!claves.some((clave) => clave.length === recibida.length && timingSafeEqual(clave, recibida))) {
    return res.status(401).json({ error: 'La clave pública de Supabase es incorrecta.' });
  }
  next();
}, api.createApp());

app.listen(8000);
