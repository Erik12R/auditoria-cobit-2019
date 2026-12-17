'use strict';

/**
 * Prepara la base de datos real antes de arrancar el servidor.
 *
 * - Crea la base indicada en DATABASE_URL si todavía no existe.
 * - Aplica database.sql (tablas, restricciones, triggers y catálogo COBIT)
 *   únicamente cuando el esquema aún no está creado.
 * - Si el esquema ya existe, no borra ni modifica datos: solo verifica
 *   que el catálogo COBIT tenga los 5 dominios y 40 objetivos.
 *
 * Uso: node scripts/preparar-base.js
 */
require('dotenv').config({ quiet: true });

const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { esSupabase } = require('../lib/postgres');

function fail(message) {
  console.error(`\n[ERROR] ${message}\n`);
  process.exit(1);
}

function mensajeAmigable(error) {
  if (error.code === '28P01' || /password authentication failed/i.test(error.message)) {
    return 'La contraseña de PostgreSQL no es correcta. Abra el archivo .env y corrija DATABASE_URL.';
  }
  if (error.code === 'ECONNREFUSED' || /ECONNREFUSED/.test(error.message)) {
    return 'PostgreSQL no está iniciado o el puerto indicado en .env es incorrecto.';
  }
  if (error.code === '3D000') {
    return 'La base de datos indicada no existe y no se pudo crear.';
  }
  if (error.code === '42501' || /permission denied/i.test(error.message)) {
    return 'El usuario de PostgreSQL no tiene permisos suficientes para preparar la base de datos.';
  }
  if (error.code === 'ENOTFOUND') {
    return 'No se encontró el servidor PostgreSQL indicado en DATABASE_URL.';
  }
  return error.message;
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    fail('Falta DATABASE_URL en el archivo .env. Copie .env.example como .env.');
  }
  if (/CAMBIA_ESTA_CLAVE|TU_CLAVE/i.test(url)) {
    fail('Todavía no reemplazó CAMBIA_ESTA_CLAVE por la contraseña real en el archivo .env.');
  }

  let parsed;
  try {
    parsed = new URL(url);
  } catch (_) {
    fail('DATABASE_URL no tiene un formato válido. Ejemplo: postgres://postgres:CLAVE@localhost:5432/auditoria_cobit');
  }

  const supabase = esSupabase(url);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, '')) || 'auditoria_cobit';

  // Los proveedores administrados ya entregan una base creada.
  if (!supabase && !process.argv.includes('--existente')) {
    // 1) Crear la base de datos si no existe, conectando a la base de mantenimiento.
    const adminUrl = new URL(url);
    adminUrl.pathname = '/postgres';
    const admin = new Client({ connectionString: adminUrl.toString(), connectionTimeoutMillis: 8000 });
    try {
      await admin.connect();
      const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
      if (!exists.rowCount) {
        const safeName = `"${dbName.replace(/"/g, '""')}"`;
        await admin.query(`CREATE DATABASE ${safeName}`);
        console.log(`Base de datos "${dbName}" creada.`);
      } else {
        console.log(`Base de datos "${dbName}" encontrada.`);
      }
    } finally {
      await admin.end().catch(() => {});
    }
  }

  // 2) Crear el esquema solo si la tabla principal todavía no existe.
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 8000 });
  try {
    await client.connect();
    // Serializa la inicialización con otros procesos que arranquen a la vez.
    await client.query('SELECT pg_advisory_lock(20190001)');
    const exists = await client.query(
      "SELECT to_regclass('public.auditoria') AS tabla, to_regclass('public.evidencia_adjunto') AS adjuntos"
    );
    if (supabase && (!exists.rows[0].tabla || !exists.rows[0].adjuntos)) {
      throw new Error('Ejecute supabase.sql en el SQL Editor del proyecto Supabase.');
    }
    if (!exists.rows[0].tabla) {
      console.log('Creando tablas, reglas y catálogo COBIT...');
      const sql = fs.readFileSync(path.join(__dirname, '..', 'database.sql'), 'utf8');
      await client.query(sql);
      console.log('Esquema creado correctamente.');
    } else {
      const counts = await client.query(
        'SELECT (SELECT COUNT(*) FROM dominio) AS dominios, (SELECT COUNT(*) FROM objetivo) AS objetivos'
      );
      const dominios = Number(counts.rows[0].dominios);
      const objetivos = Number(counts.rows[0].objetivos);
      console.log(`Esquema verificado: ${dominios} dominios y ${objetivos} objetivos COBIT.`);
      if (dominios !== 5 || objetivos !== 40) {
        console.warn('[AVISO] El catálogo COBIT no tiene los 5 dominios y 40 objetivos esperados.');
      }
    }
  } finally {
    await client.end().catch(() => {});
  }

  console.log('Base de datos lista para recibir auditorías.');
}

main().catch((error) => fail(mensajeAmigable(error)));
