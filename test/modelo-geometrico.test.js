'use strict';

// Modelo Geométrico: servidor (modelo por cena e o placar aberto pelo botão), painel e regras puras do placar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('servidor: cena aceita o Modelo Geométrico e guarda se o placar está aberto', () => {
  const { migrateState } = require('../server');
  const value = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'default-state.json'), 'utf8'));
  value.visuals.items[0].modules.scoreboard = { ...value.visuals.items[0].modules.scoreboard, template: 'geometrico', open: 1, x: 10 };
  value.visuals.items[1].modules.scoreboard = { ...value.visuals.items[1].modules.scoreboard, template: 'geometrico' };
  migrateState(value);
  const [first, second] = value.visuals.items.map(item => item.modules.scoreboard);
  assert.deepEqual([first.template, first.open, first.x], ['geometrico', true, 10]);
  assert.deepEqual([second.template, second.open], ['geometrico', false], 'sem o campo: fechado');
});

test('painel: opção do modelo e botões de abrir/fechar', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'control.html'), 'utf8');
  assert.ok(html.includes('<option value="geometrico">Modelo Geométrico</option>'));
  assert.ok(html.includes('id="visualGeoOpen"'));
  assert.ok(html.includes('id="liveGeoOpen"'));
});
