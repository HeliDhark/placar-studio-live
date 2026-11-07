'use strict';

// Todos os grupos numa tela (Geométrico) e o aviso automático da tabela no Geométrico: regras puras.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
for (const file of ['public/js/common.js', 'public/js/standings.js', 'public/js/geo-groups.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
const G = window.PlacarGeoGroupsRules;
const plain = value => JSON.parse(JSON.stringify(value));

const teams = Array.from({ length: 16 }, (_, index) => ({ id: `t${index}`, name: `Time ${index}`, abbr: `T${String(index).padStart(2, '0')}`, crest: '', primary: '#123456' }));
const competition = groupCount => {
  const groups = Array.from({ length: groupCount }, (_, index) => ({ id: `g${index}`, name: `Grupo ${'ABCD'[index]}` }));
  const standings = Object.fromEntries(groups.map((group, index) => [group.id, [0, 1, 2, 3].map(row => ({ teamId: `t${index * 4 + row}`, w: 3 - row, d: 0, l: row, gf: 6 - row, ga: 2 + row }))]));
  return { id: 'c', name: 'Copa Teste', format: { template: 'blank', points: { win: 3, draw: 1 }, tiebreakers: [], zones: [{ name: 'Oitavas', from: 1, to: 2, color: '#17bc4b' }], groups }, standings };
};

test('grade: 2 colunas até 4 grupos (nome inteiro), 4 colunas acima; linhas cabem na tela', () => {
  assert.deepEqual([G.gridLayout(2, 4).cols, G.gridLayout(2, 4).fullNames, G.gridLayout(2, 4).rowH], [2, true, 96]);
  assert.equal(G.gridLayout(4, 4).cols, 2);
  const eight = G.gridLayout(8, 4);
  assert.deepEqual([eight.cols, eight.rows, eight.fullNames], [4, 2, false]);
  const twelve = G.gridLayout(12, 4);
  assert.deepEqual([twelve.cols, twelve.rows], [4, 3]);
  [G.gridLayout(8, 4), twelve, G.gridLayout(16, 4)].forEach(layout => {
    const bottom = layout.top + 44 + (layout.rows - 1) * (layout.blockH + layout.vgap) + layout.blockH;
    assert.ok(bottom <= 1080 - 60, `cabe na tela (fim em ${bottom})`);
  });
});

test('grupos: um bloco por grupo, J/SG/PTS, zona, times do jogo marcados e legenda', () => {
  const catalog = { teams, competitions: [competition(4)] };
  const game = { id: 'g', teams: { home: { catalogTeamId: 't5' }, away: { catalogTeamId: 't6' } }, match: { catalogCompetitionId: 'c', period: 'SECOND_HALF', scoreHome: 0, scoreAway: 0 } };
  const view = plain(G.groupsView(catalog, { competitionId: 'c', groupId: 'grid' }, game, {}));
  assert.equal(view.title, 'COPA TESTE · FASE DE GRUPOS');
  assert.deepEqual(view.groups.map(group => group.name), ['GRUPO A', 'GRUPO B', 'GRUPO C', 'GRUPO D']);
  const first = view.groups[0].rows[0];
  assert.deepEqual([first.position, first.abbr, first.j, first.sg, first.p, first.zone], [1, 'T00', 3, '+4', 9, '#17bc4b']);
  assert.deepEqual(view.groups[1].rows.filter(row => row.live).map(row => row.abbr), ['T05', 'T06']);
  assert.deepEqual(view.zones, [{ name: 'OITAVAS', color: '#17bc4b' }]);
  assert.equal(G.groupsView({ teams, competitions: [{ ...competition(1), format: { ...competition(1).format, groups: [] } }] }, { competitionId: 'c' }, game, {}), null, 'sem grupos: não mostra');
});

test('tabela comum ignora o pedido de grupos numa tela; o aviso automático usa a tabela do Geométrico', () => {
  const table = fs.readFileSync(path.join(projectRoot, 'public/js/geo-table.js'), 'utf8');
  assert.match(table, /request\.groupId === 'grid'\) request = \{ \.\.\.request, action: 'hide' \}/);
  assert.match(table, /function show\(request, game, context = \{\}, onDone = null\)/);
  const overlay = fs.readFileSync(path.join(projectRoot, 'public/js/overlay.js'), 'utf8');
  assert.match(overlay, /window\.PlacarGeoTable\.show\(request, game/);
});
