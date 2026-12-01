'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function loadApply() {
  const window = {};
  const ctx = vm.createContext({ window, Math, Date, Number, String, Object, Array, Set, Map, JSON });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'common.js'), 'utf8'), ctx, { filename: 'common.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'control-rules.js'), 'utf8'), ctx, { filename: 'control-rules.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'catalog-apply.js'), 'utf8'), ctx, { filename: 'catalog-apply.js' });
  return window.PlacarCatalogApply;
}

function make11Team(prefix) {
  return {
    source: 'catalog',
    formation: '4-3-3',
    benchMax: 12,
    starters: Array.from({ length: 11 }, (_, i) => ({
      catalogPlayerId: `${prefix}_p${i + 1}`,
      number: String(i + 1),
      name: `${prefix} Jogador ${i + 1}`,
      position: i === 0 ? 'GK' : i < 5 ? 'DF' : i < 8 ? 'MF' : 'FW',
      photo: '',
      captain: i === 7,
      yellowCards: 0
    })),
    bench: [
      { catalogPlayerId: `${prefix}_b1`, number: '12', name: `${prefix} Reserva 1`, position: 'GK', photo: '', captain: false, yellowCards: 0 }
    ]
  };
}

test('resizeLineups reduz de 11 para 5, joga os 6 excedentes para o banco sem capitão e ajusta formação', () => {
  const apply = loadApply();
  const next = apply.resizeLineups({ home: make11Team('H'), away: make11Team('A') }, 5);

  for (const side of ['home', 'away']) {
    const team = next[side];
    assert.equal(team.starters.slice(0, 5).filter(p => p.name).length, 5);
    assert.equal(team.starters.slice(5).filter(p => p.name).length, 0);
    assert.equal(team.bench.length, 7); // 6 excedentes + 1 reserva que já estava
    assert.equal(team.bench.some(p => p.captain), false);
    const sum = team.formation.split('-').reduce((acc, n) => acc + Number(n), 0);
    assert.equal(sum, 4); // 4 de linha + 1 goleiro = 5
  }
});

test('applyCompetitionToGame com 5 jogadores readequa automaticamente os dois times já escalados com 11', () => {
  const apply = loadApply();
  const game = {
    match: { playersPerSide: 11 },
    lineups: { home: make11Team('H'), away: make11Team('A') },
    sofascore: { sync: { competition: true } }
  };
  apply.applyCompetitionToGame({ id: 'comp_futsal', name: 'Copa Futsal', logo: '', playersPerSide: 5 }, game);

  assert.equal(game.match.playersPerSide, 5);
  assert.equal(game.lineups.home.starters.slice(0, 5).filter(p => p.name).length, 5);
  assert.equal(game.lineups.home.starters.slice(5).filter(p => p.name).length, 0);
  assert.equal(game.lineups.home.bench.length, 7);
  assert.equal(game.lineups.away.bench.length, 7);
});
