'use strict';

// Artes salvas do Ao vivo: cada uma guarda os seus campos e vai ao ar sozinha.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function rules() {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'saved-arts.js'), 'utf8'), vm.createContext({ window }));
  return window.PlacarSavedArtsRules;
}

test('artes salvas: o nome do botão é o primeiro texto, e cada uma fica separada', () => {
  const R = rules();
  let list = R.addSaved([], { fields: { nameShowName: 'Ana Ribeiro', nameShowLine: 'Repórter', nameShowSeconds: '10' } }, 1);
  list = R.addSaved(list, { fields: { nameShowName: 'Bia Souza' }, extras: [{ name: 'Caio' }] }, 2);
  assert.deepEqual(list.map(item => item.label), ['Ana Ribeiro', 'Bia Souza']);
  assert.equal(list[0].extras.length, 0);
  assert.equal(list[1].extras.length, 1);
  assert.deepEqual(R.removeSaved(list, list[0].id).map(item => item.label), ['Bia Souza']);
});

test('artes salvas: sem texto vira "Arte N" e guarda no máximo 30', () => {
  const R = rules();
  assert.equal(R.addSaved([], { fields: { x: '10', y: '#ffffff' } }, 1)[0].label, 'Arte 1');
  let list = [];
  for (let i = 0; i < 35; i += 1) list = R.addSaved(list, { fields: { a: `T${i}` } }, i + 1);
  assert.equal(list.length, R.MAX);
});
