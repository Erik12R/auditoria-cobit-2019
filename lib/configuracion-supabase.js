'use strict';

function esAnon(clave, referencia) {
  if (!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(clave)) return false;
  try {
    const payload = JSON.parse(Buffer.from(clave.split('.')[1], 'base64url'));
    return payload.role === 'anon' && payload.ref === referencia;
  } catch (_) {
    return false;
  }
}

function configuracionSupabase(entorno = process.env) {
  const url = (entorno.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const referencia = /^https:\/\/([a-z0-9]+)\.supabase\.co$/.exec(url)?.[1];
  const publicable = (entorno.SUPABASE_PUBLISHABLE_KEY || '').trim();
  const anon = (entorno.SUPABASE_ANON_KEY || '').trim();
  if (!referencia || Boolean(publicable) === Boolean(anon)
      || (publicable && !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publicable))
      || (anon && !esAnon(anon, referencia))) {
    throw new Error('Complete SUPABASE_URL y una sola clave pública válida del mismo proyecto en .env.');
  }
  return { url, clave: publicable || anon };
}

module.exports = { configuracionSupabase };
