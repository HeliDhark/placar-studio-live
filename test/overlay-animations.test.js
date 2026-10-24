'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(projectRoot, file), 'utf8');

function loadCommon() {
  const window = {};
  vm.runInNewContext(read('public/js/common.js'), { window, Date, Math, JSON, Number, String, Object, Array });
  return window.Placar;
}

const { goalEvents, nameRevealStep } = loadCommon();
const snapshot = (home, away, extra = {}) => ({ gameId: 'game_1', home, away, period: 'SECOND_HALF', ...extra });

test('gol dispara só para o lado cujo placar aumentou', () => {
  assert.deepEqual([...goalEvents(snapshot(1, 0), snapshot(2, 0))], ['home']);
  assert.deepEqual([...goalEvents(snapshot(1, 0), snapshot(1, 1))], ['away']);
  assert.deepEqual([...goalEvents(snapshot(1, 1), snapshot(2, 2))], ['home', 'away']);
});

test('correções para baixo e placar igual não disparam gol', () => {
  assert.deepEqual([...goalEvents(snapshot(2, 0), snapshot(1, 0))], []);
  assert.deepEqual([...goalEvents(snapshot(2, 1), snapshot(2, 1))], []);
});

test('abrir a fonte, trocar de jogo e pênaltis não disparam gol', () => {
  assert.deepEqual([...goalEvents(null, snapshot(3, 0))], []);
  assert.deepEqual([...goalEvents(snapshot(0, 0), snapshot(1, 0, { gameId: 'game_2' }))], []);
  assert.deepEqual([...goalEvents(snapshot(1, 1), snapshot(2, 1, { period: 'PENALTIES' }))], []);
  assert.deepEqual([...goalEvents(snapshot(1, 1), snapshot(2, 1, { period: 'PENALTY_WAIT' }))], []);
});

test('painel tem botões para testar o gol sem mudar o placar', () => {
  const html = read('public/control.html');
  assert.match(html, /data-goal-test="home"/);
  assert.match(html, /data-goal-test="away"/);
});

// Nome no placar: a sigla abre no nome por alguns segundos ou fica travada.
const reveal = (id, sides, locked = false) => ({ id, sides, locked });
const shown = step => [...step.sides];

test('primeira leitura não toca pedido antigo, mas mostra nome travado', () => {
  assert.deepEqual(shown(nameRevealStep(null, reveal(50, ['home']), 1000, 6)), []);
  assert.deepEqual(shown(nameRevealStep(null, reveal(50, ['away'], true), 1000, 6)), ['away']);
  assert.deepEqual(shown(nameRevealStep(null, undefined, 1000, 6)), []);
});

test('pedido novo mostra o nome pelos segundos configurados e depois volta', () => {
  const first = nameRevealStep(null, reveal(50, ['home']), 1000, 6);
  const started = nameRevealStep(first.memory, reveal(60, ['home', 'away']), 2000, 6);
  assert.deepEqual(shown(started), ['home', 'away']);
  assert.deepEqual(shown(nameRevealStep(started.memory, reveal(60, ['home', 'away']), 7999, 6)), ['home', 'away']);
  const ended = nameRevealStep(started.memory, reveal(60, ['home', 'away']), 8000, 6);
  assert.deepEqual(shown(ended), []);
  assert.equal(ended.endsAt, 0);
  assert.equal(started.endsAt, 8000);
});

test('destravar não toca de novo e lados inválidos são ignorados', () => {
  const base = nameRevealStep(null, reveal(70, ['home'], true), 1000, 6);
  const unlocked = nameRevealStep(base.memory, reveal(70, ['home'], false), 30000, 6);
  assert.deepEqual(shown(unlocked), []);
  const odd = nameRevealStep(base.memory, reveal(80, ['home', 'meio', 'home']), 31000, 6);
  assert.deepEqual(shown(odd), ['home']);
});

test('duração fica entre 2 e 30 segundos', () => {
  const base = nameRevealStep(null, reveal(1, []), 0, 6);
  assert.equal(nameRevealStep(base.memory, reveal(2, ['home']), 1000, 0).endsAt, 3000);
  assert.equal(nameRevealStep(base.memory, reveal(2, ['home']), 1000, 99).endsAt, 31000);
  assert.equal(nameRevealStep(base.memory, reveal(2, ['home']), 1000, 'x').endsAt, 7000);
});

// Relógio: a largura da cápsula é medida num molde com o dígito mais largo, não nos dígitos reais.
