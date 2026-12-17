import process from 'node:process';
import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import express from 'express';

process.env.COBIT_SUPABASE_EDGE = 'true';
const { default: api } = await import('../../../server.js');
const app = express();
app.disable('x-powered-by');

const origen = Deno.env.get('COBIT_ORIGEN') || 'https://erik12r.github.io';
const urlSupabase = Deno.env.get('SUPABASE_URL');
if (!urlSupabase) throw new Error('Falta SUPABASE_URL en la función de Supabase.');
const urlUsuario = new URL('/auth/v1/user', urlSupabase);
const urlAjustes = new URL('/auth/v1/settings', urlSupabase);
const publicables = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}');
const claves = [Deno.env.get('SUPABASE_ANON_KEY'), ...Object.values(publicables)]
  .filter((clave) => typeof clave === 'string' && clave.length > 0)
  .map((clave) => Buffer.from(clave));
let altasCerradasHasta = 0;

async function altasCerradas(apikey) {
  if (Date.now() < altasCerradasHasta) return true;
  const respuesta = await fetch(urlAjustes, {
    headers: { apikey },
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
  });
  if (!respuesta.ok) throw new Error('No se pudo consultar la configuración de Supabase Auth.');
  const ajustes = await respuesta.json();
  if (ajustes.disable_signup !== true) return false;
  altasCerradasHasta = Date.now() + 60000;
  return true;
}

app.use('/cobit', async (req, res, next) => {
  res.vary('Origin');
  res.set('Cache-Control', 'no-store');
  const solicitante = req.get('Origin');
  if (solicitante && solicitante !== origen) {
    return res.status(403).json({ error: 'Origen de la solicitud no autorizado.' });
  }
  if (solicitante) res.set('Access-Control-Allow-Origin', origen);
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'apikey, authorization, content-type, x-auditor-nombre, x-auditor-cedula');
    return res.sendStatus(204);
  }
  if (!req.path.startsWith('/api/') && !req.path.startsWith('/uploads/')) {
    return res.status(404).json({ error: 'Ruta de API no encontrada.' });
  }
  const apikey = req.get('apikey') || '';
  const recibida = Buffer.from(apikey);
  if (!claves.some((clave) => clave.length === recibida.length && timingSafeEqual(clave, recibida))) {
    return res.status(401).json({ error: 'La clave pública de Supabase es incorrecta.' });
  }
  if (req.path === '/api/health' && req.method === 'GET') return next();
  const authorization = req.get('Authorization') || '';
  const sinSesion = () => res.status(401).json({
    error: 'Sesión expirada o no iniciada. Inicie sesión nuevamente.',
    code: 'NO_AUTENTICADO',
  });
  if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/i.test(authorization)) return sinSesion();

  let cuenta;
  try {
    const respuesta = await fetch(urlUsuario, {
      headers: { apikey, authorization },
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    });
    if ([400, 401, 403, 404].includes(respuesta.status)) return sinSesion();
    if (!respuesta.ok) throw new Error('Supabase Auth no respondió correctamente.');
    cuenta = await respuesta.json();
    if (cuenta?.role !== 'authenticated' || cuenta.is_anonymous
        || !cuenta.email_confirmed_at || !cuenta.email || !cuenta.id) return sinSesion();
    if (!(await altasCerradas(apikey))) {
      return res.status(403).json({
        error: 'Desactive el registro público en Supabase Auth para limitar el acceso a las cuentas autorizadas.',
        code: 'REGISTRO_PUBLICO_ACTIVO',
      });
    }
  } catch (_) {
    return res.status(503).json({ error: 'No se pudo verificar la sesión en Supabase.' });
  }
  req.usuarioSupabase = {
    id: cuenta.id,
    email: cuenta.email,
    nombre: cuenta.email,
    rol: 'Auditor',
  };
  next();
}, api.createApp());

app.listen(8000);
