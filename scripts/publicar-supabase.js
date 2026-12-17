'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const raiz = path.join(__dirname, '..');
const adaptador = `
import express from 'express';
import pg from 'pg';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import crypto from 'node:crypto';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import { fileURLToPath } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const modulos = new Map([
  ['express', express], ['pg', pg], ['path', path],
  ['node:os', os], ['node:fs', fs], ['node:crypto', crypto],
]);
function require(nombre) {
  if (!modulos.has(nombre)) throw new Error('Módulo no disponible en Supabase: ' + nombre);
  return modulos.get(nombre);
}
`;

function ejecutar(paquete, args) {
  const resultado = spawnSync(process.execPath, [
    process.env.npm_execpath, 'exec', '--yes', '--package=' + paquete, '--', ...args,
  ], { cwd: raiz, stdio: 'inherit' });

  if (resultado.error) throw resultado.error;
  if (resultado.status !== 0) throw new Error('No se completó ' + args[0] + '.');
}

async function publicar() {
  const { url, clave } = require('../supabase-publicacion.json');
  const referencia = /^https:\/\/([a-z0-9]+)\.supabase\.co$/.exec(url)?.[1];
  if (!referencia || !clave) throw new Error('Ejecute primero npm run configurar:supabase.');

  ejecutar('esbuild@0.25.12', [
    'esbuild', 'server.js', '--bundle', '--platform=node', '--format=esm',
    '--packages=external', '--define:process.env.COBIT_SUPABASE_EDGE="true"',
    '--banner:js=' + adaptador, '--outfile=supabase/functions/cobit/api.mjs',
  ]);
  ejecutar('supabase@3.4.0', [
    'supabase', 'functions', 'deploy', 'cobit', '--remote=' + referencia, '--use-api',
  ]);

  const respuesta = await fetch(url + '/functions/v1/cobit/api/health', {
    headers: { apikey: clave },
    signal: AbortSignal.timeout(12000),
  });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok || datos.ok !== true) {
    throw new Error('Supabase publicó la función, pero la API respondió HTTP '
      + respuesta.status + (datos.code ? ' (' + datos.code + ')' : '') + '. Revise los Logs de cobit.');
  }
  console.log('La función cobit está activa y conectada a PostgreSQL.');
}

publicar().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
