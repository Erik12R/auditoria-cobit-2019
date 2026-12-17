'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { exportar } = require('../public/informes-excel');

function nodo(tagName, textContent, numerico = false) {
  return { tagName, textContent, classList: { contains: (clase) => clase === 'num' && numerico } };
}

function leerPaquete(bytes) {
  const archivos = new Map();
  let offset = 0;
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    const tamano = bytes.readUInt32LE(offset + 18);
    const largoNombre = bytes.readUInt16LE(offset + 26);
    const largoExtra = bytes.readUInt16LE(offset + 28);
    const inicioNombre = offset + 30;
    const inicioDatos = inicioNombre + largoNombre + largoExtra;
    const nombre = bytes.toString('utf8', inicioNombre, inicioNombre + largoNombre);
    archivos.set(nombre, bytes.toString('utf8', inicioDatos, inicioDatos + tamano));
    offset = inicioDatos + tamano;
  }
  assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50);
  assert.equal(bytes.readUInt32LE(bytes.length - 6), offset);
  return archivos;
}

test('descarga informes técnico y ejecutivo como libros XLSX con texto y cifras', async () => {
  const informe = {
    querySelectorAll: () => [
      nodo('H2', 'Evaluación de TI'),
      { ...nodo('DT', 'RUC'), nextElementSibling: nodo('DD', '0123456789001') },
      { tagName: 'TR', cells: [nodo('TH', 'Objetivo'), nodo('TH', 'Nivel actual', true)] },
      { tagName: 'TR', cells: [nodo('TD', 'DSS05 · Seguridad & operación'), nodo('TD', '2.50', true)] },
      nodo('P', '=Texto <literal>'),
    ],
  };
  for (const [tipo, nombreHoja] of [['tecnico', 'Informe técnico'], ['ejecutivo', 'Informe ejecutivo']]) {
    const { blob, nombre } = exportar(informe, tipo, 'AUD-2026-001');
    assert.equal(nombre, `${tipo}-AUD-2026-001.xlsx`);
    assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const archivos = leerPaquete(Buffer.from(await blob.arrayBuffer()));
    assert.match(archivos.get('[Content_Types].xml'), /spreadsheetml\.sheet\.main\+xml/);
    assert.ok(archivos.get('xl/workbook.xml').includes(`name="${nombreHoja}"`));
    const celdas = archivos.get('xl/worksheets/sheet1.xml');
    assert.match(celdas, /Evaluación de TI/);
    assert.match(celdas, /0123456789001/);
    assert.match(celdas, /DSS05 · Seguridad &amp; operación/);
    assert.match(celdas, /<c r="B4" s="0"><v>2\.5<\/v><\/c>/);
    assert.match(celdas, /<c r="A5" s="0" t="inlineStr"><is><t xml:space="preserve">=Texto &lt;literal&gt;<\/t>/);
  }
});
