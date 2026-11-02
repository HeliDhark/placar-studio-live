'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/flag-shield.js'), 'utf8'), vm.createContext({ window, Math, Number, String, Object, Array, Map, Set }));
  return window.PlacarFlagShieldRules;
}

test('escudo de seleção: chave ligada por padrão só nas seleções; o time pode ligar ou desligar', () => {
  const { shieldEnabled } = load();
  assert.equal(shieldEnabled({ type: 'national' }), true);
  assert.equal(shieldEnabled({ type: 'club' }), false);
  assert.equal(shieldEnabled({ type: 'national', flagShield: false }), false);
  assert.equal(shieldEnabled({ type: 'club', flagShield: true }), true);
  assert.equal(shieldEnabled(null), false);
});

test('escudo de seleção: corte da bandeira (automático, centro, esquerda, direita e livre)', () => {
  const { flagPositionX } = load();
  assert.equal(flagPositionX({ name: 'Brasil' }), 50, 'automático: pelo meio');
  assert.equal(flagPositionX({ name: 'China' }), 0, 'automático: bandeira com desenho no canto vai pela esquerda');
  assert.equal(flagPositionX({ name: 'Estados Unidos' }), 0);
  assert.equal(flagPositionX({ name: 'Uruguai Sub-20' }), 0);
  assert.equal(flagPositionX({ name: 'Chile', flagPosition: 'center' }), 50);
  assert.equal(flagPositionX({ name: 'Brasil', flagPosition: 'left' }), 0);
  assert.equal(flagPositionX({ name: 'Brasil', flagPosition: 'right' }), 100);
  assert.equal(flagPositionX({ flagPosition: 'custom', flagPositionX: 37 }), 37);
  assert.equal(flagPositionX({ flagPosition: 'custom', flagPositionX: 140 }), 100);
});
