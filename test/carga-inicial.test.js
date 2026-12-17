'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const path = require('node:path');

const app = readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const arranque = app.slice(
  app.indexOf('  async function cargarInicio('),
  app.indexOf('  if (document.readyState'),
);

function preparar(apiFetch) {
  const nodos = new Map([
    ['#panel-loading', { hidden: false }],
    ['#view-panel', { setAttribute() {} }],
    ['#btn-new-audit', { disabled: true }],
  ]);
  const state = { view: 'panel' };
  const llamadas = [];
  const contexto = {
    AbortSignal,
    state,
    $: id => nodos.get(id),
    document: { documentElement: { dataset: { theme: 'dark' } } },
    localStorage: { getItem: () => '7' },
    apiFetch: (ruta, opciones) => {
      llamadas.push(ruta);
      return apiFetch(ruta, opciones);
    },
    setTheme() {},
    bindEvents() {},
    renderSesion(usuario) { state.usuario = usuario; },
    aplicarCatalogos() {},
    aplicarAuditoria(auditoria) { state.audit = auditoria; },
    aplicarAlcance() {},
    setApiStatus() {},
    renderAll() { state.renderizado = true; },
    renderReportPlaceholder() {},
    switchView() {},
    toast() {},
  };
  runInNewContext(arranque, contexto);
  return { contexto, nodos, llamadas, state };
}

test('la recarga muestra el panel con una petición y aplaza el historial', async () => {
  const auditoria = { id: '7' };
  const { contexto, nodos, llamadas, state } = preparar(async () => ({
    usuario: { email: 'auditor@example.com' }, auditoria, auditorias: [auditoria],
  }));
  await contexto.boot();
  assert.deepEqual(llamadas, ['/inicio?auditoria=7']);
  assert.equal(state.renderizado, true);
  assert.equal(state.audit.id, '7');
  assert.equal(nodos.get('#panel-loading').hidden, true);
  assert.equal(nodos.get('#btn-new-audit').disabled, false);
});

test('la recarga puede usar la función anterior mientras se publica la nueva', async () => {
  const auditoria = { id: '7' };
  const { contexto, llamadas, state } = preparar(async (ruta) => {
    if (ruta.startsWith('/inicio')) throw Object.assign(new Error('Ruta de API no encontrada.'), { status: 404 });
    if (ruta === '/auditorias') return [{ id: '2' }, auditoria];
    if (ruta === '/auditorias/7') return auditoria;
    return [];
  });
  await contexto.boot();
  assert.equal(state.audit.id, '7');
  assert.equal(state.renderizado, true);
  assert.equal(llamadas.includes('/historial'), false);
  assert.equal(llamadas.includes('/health'), false);
});
