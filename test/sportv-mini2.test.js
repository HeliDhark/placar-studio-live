'use strict';

// Tabela mini 2v do SporTV: siglas, todos os times, o grupo do jogo, destaque que dá para desligar.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load() {
  const window = { PlacarSportvTableRules: { zoneColor: color => color || '#ffffff' } };
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'sportv-mini2.js'), 'utf8'), vm.createContext({ window }));
  return window.PlacarSportvMini2Rules;
}
const game = { teams: { home: { catalogTeamId: 'gre' }, away: { catalogTeamId: 'bah' } } };
const row = (position, teamId, abbr, j = 35) => ({ position, teamId, abbr, name: abbr, p: 40 - position, j });

test('mini 2v: rodada no título, siglas e os times do jogo em destaque', () => {
  const R = load();
  const view = R.mini2View({ pages: [[row(1, 'fla', 'FLA'), row(6, 'bah', 'BAH'), row(18, 'gre', 'GRE')]], pageTitles: ['BRASILEIRÃO'] }, game);
  assert.equal(view.title, '35ª RODADA');
  assert.deepEqual(view.rows.map(item => [item.abbr, item.playing]), [['FLA', false], ['BAH', true], ['GRE', true]]);
});

test('mini 2v: sem destacar', () => {
  const R = load();
  const view = R.mini2View({ highlightTeams: false, pages: [[row(1, 'gre', 'GRE')]] }, game);
  assert.equal(view.rows[0].playing, false);
});

test('mini 2v: com grupos, mostra o grupo do jogo com o nome do grupo', () => {
  const R = load();
  const snapshot = { pages: [[row(1, 'a1', 'AAA', 2)], [row(1, 'bah', 'BAH', 2), row(2, 'x', 'XXX', 2)]], pageTitles: ['COPA · GRUPO A', 'COPA · GRUPO B'] };
  const view = R.mini2View(snapshot, game);
  assert.equal(view.title, 'GRUPO B');
  assert.equal(view.rows.length, 2);
});

test('mini 2v: entra esticando e sai espremendo nos tempos medidos', () => {
  const R = load();
  assert.equal(R.openAt(0, false), 0);
  assert.equal(R.openAt(R.ENTER_MS, false), 1);
  assert.equal(R.openAt(R.LEAVE_MS, true), 0);
});
