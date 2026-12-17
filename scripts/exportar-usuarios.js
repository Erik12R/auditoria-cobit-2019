'use strict';

require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const { Pool, escapeLiteral } = require('pg');

async function exportar() {
  if (!process.env.DATABASE_URL) throw new Error('Configure la base actual en DATABASE_URL.');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  try {
    const { rows } = await pool.query('SELECT usuario, nombre, password_hash, rol, activo FROM usuario ORDER BY id');
    if (!rows.length) throw new Error('La base actual no tiene usuarios para importar.');

    const valores = rows.map(({ usuario, nombre, password_hash: hash, rol, activo }) => {
      const datos = [usuario, nombre, hash, rol].map(escapeLiteral);
      return '(' + [...datos, activo ? 'TRUE' : 'FALSE'].join(', ') + ')';
    });
    const sql = [
      'BEGIN;',
      'INSERT INTO public.usuario (usuario, nombre, password_hash, rol, activo) VALUES',
      valores.join(',\n'),
      'ON CONFLICT (usuario) DO NOTHING;',
      'COMMIT;',
    ].join('\n');
    const carpeta = path.join(__dirname, '..', '.publicacion');
    fs.mkdirSync(carpeta, { mode: 0o700, recursive: true });
    fs.writeFileSync(path.join(carpeta, 'usuarios-supabase.sql'), sql + '\n', { mode: 0o600, flag: 'wx' });
    console.log(`Se exportaron ${rows.length} cuentas a .publicacion/usuarios-supabase.sql.`);
  } finally {
    await pool.end();
  }
}

exportar().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
