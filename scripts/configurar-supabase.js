'use strict';

require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const { configuracionSupabase } = require('../lib/configuracion-supabase');

try {
  const configuracion = configuracionSupabase();
  const archivo = path.join(__dirname, '..', 'supabase-publicacion.json');
  fs.writeFileSync(archivo, JSON.stringify(configuracion, null, 2) + '\n');
  console.log('Configuración pública de Supabase generada en supabase-publicacion.json.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
