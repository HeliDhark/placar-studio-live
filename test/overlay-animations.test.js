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

const { goalEvents } = loadCommon();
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

test('overlay padrão tem faixa de gol e animações de entrada, saída e gol', () => {
  const html = read('public/overlay.html');
  const css = read('public/css/overlay.css');
  assert.match(html, /id="goalBanner"/);
  assert.doesNotMatch(html, /id="goalTeam"/, 'a faixa mostra só GOOOOL, sem o nome do time');
  assert.match(html, />GOOOOL</);
  assert.doesNotMatch(html, /id="goalCrest"/, 'o escudo que anda é o do próprio placar, sem cópia na faixa');
  assert.match(css, /data-goal-side="home"] .score-crest.home/);
  assert.match(css, /data-goal-side="away"] .score-crest.away/);
  for (const name of ['board-open', 'team-slide-home', 'team-slide-away', 'strip-drop', 'clock-rise', 'goal-sweep-home', 'goal-sweep-away', 'goal-grow', 'goal-crest-home', 'goal-crest-away']) {
    assert.match(css, new RegExp(`@keyframes ${name}\\b`), `falta @keyframes ${name}`);
  }
  assert.match(css, /\.score-stage\.is-entering/);
  assert.match(css, /\.score-stage\.is-leaving/);
  assert.match(css, /\.score-stage\.goal-active/);
});

test('painel tem botões para testar o gol sem mudar o placar', () => {
  const html = read('public/control.html');
  assert.match(html, /data-goal-test="home"/);
  assert.match(html, /data-goal-test="away"/);
});
