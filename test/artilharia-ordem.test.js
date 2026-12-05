'use strict';

// Artilharia manual: a arte respeita a ordem montada no painel (arrastar); da competição, por gols.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function rules() {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'geo-scorers.js'), 'utf8'), vm.createContext({ window }));
  return window.PlacarGeoScorersRules;
}
const rows = [{ name: 'Bia', goals: 3 }, { name: 'Ana', goals: 5 }, { name: 'Caio', goals: 3 }];

test('artilharia manual: ordem do painel', () => {
  const view = rules().scorersView({ match: {} }, { competitions: [] }, { manual: true, rows });
  assert.deepEqual(view.players.map(p => p.name), ['BIA', 'ANA', 'CAIO']);
});

test('artilharia da competição: por gols, empatados dividem a posição', () => {
  const view = rules().scorersView({ match: { catalogCompetitionId: 'c' } }, { competitions: [{ id: 'c', name: 'Copa', scorers: rows }] }, {});
  assert.deepEqual(view.players.map(p => [p.position, p.name]), [[1, 'ANA'], [2, 'BIA'], [2, 'CAIO']]);
});
