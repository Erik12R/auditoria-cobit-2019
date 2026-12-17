'use strict';

/**
 * Crea o actualiza un usuario de acceso.
 *
 * Uso:
 *   npm run usuario -- <usuario> <contraseña> [nombre] [Administrador|Auditor]
 *
 * Ejemplo:
 *   npm run usuario -- jperez ClaveSegura2026 "Juan Pérez" Auditor
 *
 * La tabla de usuarios la crea la aplicación en su primer arranque.
 */
require('dotenv').config({ quiet: true });

const crypto = require('node:crypto');
const { Pool } = require('pg');

const [usuarioArg, password, nombreArg, rolArg] = process.argv.slice(2);

function salir(mensaje) {
  console.error(mensaje);
  process.exit(1);
}

if (!usuarioArg || !password) {
  salir('Uso: npm run usuario -- <usuario> <contraseña> [nombre] [Administrador|Auditor]');
}

const usuario = String(usuarioArg).trim().toLowerCase();
if (!/^[a-z0-9._-]{3,40}$/.test(usuario)) {
  salir('El usuario debe tener entre 3 y 40 caracteres: letras, números, punto, guion o guion bajo.');
}
if (String(password).length < 8) {
  salir('La contraseña debe tener al menos 8 caracteres.');
}

const nombre = String(nombreArg || usuarioArg).trim();
const rol = rolArg === 'Administrador' ? 'Administrador' : 'Auditor';

function hashPassword(clave) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(clave), salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL ||
    'postgres://postgres:postgres@localhost:5432/auditoria_cobit',
  max: 2,
  connectionTimeoutMillis: 8000,
});

pool.query(`
  INSERT INTO usuario (usuario, nombre, password_hash, rol, activo)
  VALUES ($1, $2, $3, $4, TRUE)
  ON CONFLICT (usuario) DO UPDATE
    SET nombre = EXCLUDED.nombre,
        password_hash = EXCLUDED.password_hash,
        rol = EXCLUDED.rol,
        activo = TRUE
  RETURNING usuario, nombre, rol
`, [usuario, nombre, hashPassword(password), rol])
  .then(({ rows }) => {
    const creado = rows[0];
    console.log(`Usuario "${creado.usuario}" (${creado.rol}) creado o actualizado correctamente.`);
  })
  .catch((error) => {
    if (error && error.code === '42P01') {
      console.error('La tabla de usuarios todavía no existe. Inicie la aplicación al menos una vez y reintente.');
    } else {
      console.error('No se pudo guardar el usuario:', error.message);
    }
    process.exitCode = 1;
  })
  .finally(() => pool.end());
