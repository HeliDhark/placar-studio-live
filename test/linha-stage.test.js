'use strict';

// Coordenador das telas cheias do Modelo Linha: quem ocupa a tela, gols guardados (com as faixas deles) e a limpeza na
// troca de cena.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public/js/linha-stage.js'), 'utf8'), vm.createContext({ window, Array, Object }), { filename: 'linha-stage.js' });
const S = window.PlacarLinhaStage;

test('tela ocupada, gols guardados e limpeza', () => {
  const calls = [];
  const screen = name => ({ on: false, busy() { return this.on; }, stop(animated) { calls.push(`${name}:${animated}`); this.on = false; } });
  const a = screen('a');
  const b = screen('b');
  S.register('a', a);
  S.register('b', b);
  assert.equal(S.busy(), false);
  assert.equal(S.owner(), null);
  assert.equal(S.hold('home', ['x']), false, 'sem tela ocupada, não guarda');
  a.on = true;
  assert.equal(S.busy(), true);
  assert.equal(S.owner(), 'a');
  assert.equal(S.hold('home', ['autor']), true);
  assert.equal(S.hold('away', []), true);
  assert.equal(S.hold('home', []), true);
  S.dropHeld('home');
  assert.deepEqual(JSON.parse(JSON.stringify(S.takeHeld())), [{ side: 'home', strips: ['autor'] }, { side: 'away', strips: [] }], 'tira o último gol daquele lado');
  assert.deepEqual(S.takeHeld().length, 0, 'entregues uma vez');
  S.hold('home', []);
  S.reset();
  assert.deepEqual(calls, ['a:false', 'b:false']);
  assert.equal(S.takeHeld().length, 0, 'troca de cena esquece os guardados');
  assert.equal(S.busy(), false);
});

test('gol guardado é do jogo dele: trocar o jogo da cena descarta', () => {
  const screen = { on: true, busy() { return this.on; }, stop() { this.on = false; } };
  S.register('c', screen);
  S.hold('home', [], 'jogoA');
  S.hold('away', [], 'jogoB');
  screen.on = false;
  assert.deepEqual(JSON.parse(JSON.stringify(S.takeHeld('jogoB'))), [{ side: 'away', strips: [], gameId: 'jogoB' }], 'só o do jogo da cena');
  assert.equal(S.takeHeld('jogoA').length, 0, 'os outros foram descartados');
});
