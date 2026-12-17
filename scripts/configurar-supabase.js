'use strict';

require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const path = require('node:path');

function esAnon(clave, referencia) {
  if (!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(clave)) return false;
  try {
    const payload = JSON.parse(Buffer.from(clave.split('.')[1], 'base64url'));
    return payload.role === 'anon' && payload.ref === referencia;
  } catch (_) {
    return false;
  }
}

const url = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
const referencia = /^https:\/\/([a-z0-9]+)\.supabase\.co$/.exec(url)?.[1];
const publicable = (process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
const anon = (process.env.SUPABASE_ANON_KEY || '').trim();

if (!referencia || Boolean(publicable) === Boolean(anon)
    || (publicable && !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publicable))
    || (anon && !esAnon(anon, referencia))) {
  console.error('Complete SUPABASE_URL y una sola clave pública válida del mismo proyecto en .env.');
  process.exitCode = 1;
} else {
  const archivo = path.join(__dirname, '..', 'supabase-publicacion.json');
  fs.writeFileSync(archivo, JSON.stringify({ url, clave: publicable || anon }, null, 2) + '\n');
  console.log('Configuración pública de Supabase generada en supabase-publicacion.json.');
}
