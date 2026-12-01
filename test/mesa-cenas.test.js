'use strict';

// Mesa: o que cada cena do OBS mostra, destino da arte e aviso da cena sem placar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const window = {};
const context = vm.createContext({ window, URL, Math, JSON, Number, String, Object, Array, Set, Map, decodeURIComponent });
['arts.js', 'obs-scene.js', 'mesa-scenes.js'].forEach(file => vm.runInContext(read(`public/js/${file}`), context));
const A = window.PlacarArts;
const R = window.PlacarMesaScenesRules;
const state = { artLinks: [{ id: 'est', so: ['estatisticas'], pos: 'full' }], visuals: { mainId: 'v1', items: [{ id: 'v1', arts: { off: [] } }, { id: 'v2', arts: { off: ['copa'] } }] } };
const ctx = { place: '127.0.0.1:4567', state, arts: A, rules: window.PlacarObsSceneRules };
const urls = { Placar: 'http://localhost:4567/overlay.html?visual=v2', So: 'http://127.0.0.1:4567/overlay.html?link=est', Site: 'https://exemplo.com/' };

test('cena: placar inteiro menos o desligado, só a arte do link, ou nada', () => {
  const board = R.groupsOf(['Placar', 'Site'], urls, ctx);
  assert.ok(board.has('placar') && board.has('estatisticas') && !board.has('copa'));
  assert.deepEqual([...R.groupsOf(['So'], urls, ctx)], ['estatisticas']);
  assert.equal(R.groupsOf(['Site', 'Câmera'], urls, ctx).size, 0);
  assert.equal(R.sceneLabel(board, A).label, 'com placar');
  assert.equal(R.sceneLabel(new Set(['estatisticas']), A).label, 'só Estatísticas');
  assert.equal(R.sceneLabel(new Set(['estatisticas', 'copa', 'textos']), A).label, 'só 3 artes');
  assert.equal(R.sceneLabel(new Set(), A).label, 'sem placar');
});

test('aviso: só quando a cena conhecida não mostra a arte', () => {
  assert.equal(R.problem('Jogo', new Set(['placar', 'estatisticas']), 'estatisticas', A), null);
  assert.equal(R.problem('Jogo', undefined, 'estatisticas', A), null);
  const bad = R.problem('Intervalo', new Set(['placar']), 'copa', A);
  assert.equal(bad.empty, false);
  assert.equal(R.problem('Vazia', new Set(), 'copa', A).empty, true);
  assert.match(bad.message, /"Intervalo" não mostra Copa/);
});

test('destino guardado e link reaproveitado', () => {
  assert.deepEqual(['now', 'next', 'queue', 'x', null].map(R.cleanDest), ['now', 'next', 'queue', 'now', 'now']);
  assert.equal(R.sameLink(state.artLinks, ['estatisticas']).id, 'est');
  assert.equal(R.sameLink(state.artLinks, ['estatisticas', 'copa']), null);
  assert.equal(R.sameLink([{ ...state.artLinks[0], theme: 'linha' }], ['estatisticas']), null);
});
