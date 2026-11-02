'use strict';

// Limpar elenco: marcar sem número / números repetidos, remover do time (quem fica sem time sai do Banco)
// e a reimportação do SofaScore tirando quem não veio mais na lista.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map });
for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/catalog-apply.js']) {
  vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
}
const apply = window.PlacarCatalogApply;
const plain = value => JSON.parse(JSON.stringify(value));

const member = (teamId, number) => ({ teamId, number, position: 'MF', photo: '' });
function fixture() {
  return {
    places: [],
    teams: [
      { id: 'cap', name: 'Athletico', type: 'club', playerIds: ['a', 'b', 'c', 'd', 'e', 'm'], defaultStarterIds: ['b', 'c'] },
      { id: 'sel', name: 'Brasil', type: 'national', playerIds: ['c'], defaultStarterIds: [] }
    ],
    players: [
      { id: 'a', name: 'Ana', number: '9', externalId: '1', sourceProvider: 'sofascore', memberships: [member('cap', '9')] },
      { id: 'b', name: 'Bruno', number: '', externalId: '2', sourceProvider: 'sofascore', memberships: [member('cap', '')] },
      { id: 'c', name: 'Caio', number: '9', externalId: '3', sourceProvider: 'sofascore', memberships: [member('cap', '9'), member('sel', '10')] },
      { id: 'd', name: 'Davi', number: '07', externalId: '4', sourceProvider: 'sofascore', memberships: [member('cap', '07')] },
      { id: 'e', name: 'Edu', number: '', externalId: '5', sourceProvider: 'sofascore', memberships: [member('cap', '')] },
      { id: 'm', name: 'Manual', number: '7', externalId: '', sourceProvider: '', memberships: [member('cap', '7')] }
    ],
    coaches: [],
    competitions: []
  };
}

test('ordem da lista e marcações rápidas: sem número e números repetidos (fica o de cima)', () => {
  const catalog = fixture();
  const team = catalog.teams[0];
  assert.deepEqual(plain(apply.cleanRosterList(catalog, team).map(item => [item.id, item.number])), [['d', '07'], ['m', '7'], ['a', '9'], ['c', '9'], ['b', ''], ['e', '']]);
  assert.deepEqual(plain(apply.cleanRosterMarks(catalog, team, 'noNumber')), ['b', 'e']);
  assert.deepEqual(plain(apply.cleanRosterMarks(catalog, team, 'dupNumber')), ['m', 'c'], '07 conta igual a 7');
});

test('remover do elenco: sai do time e dos titulares; sem outro time, sai do Banco', () => {
  const next = apply.cleanRoster(fixture(), 'cap', ['b', 'c', 'm']);
  const team = next.teams.find(item => item.id === 'cap');
  assert.deepEqual(plain(apply.rosterForTeam(next, team).map(player => player.id).sort()), ['a', 'd', 'e']);
  assert.deepEqual(plain(team.defaultStarterIds), []);
  assert.deepEqual(plain(next.players.map(player => player.id).sort()), ['a', 'c', 'd', 'e'], 'Caio continua (está na seleção)');
  assert.deepEqual(plain(next.players.find(player => player.id === 'c').memberships.map(item => item.teamId)), ['sel']);
});

test('reimportar troca o elenco: sai quem veio do SofaScore e não está mais na lista; o manual fica', () => {
  const data = { externalId: '1967', name: 'Athletico', players: [{ externalId: '1', name: 'Ana', number: '9' }, { externalId: '4', name: 'Davi', number: '8' }, { externalId: '6', name: 'Novo', number: '11' }] };
  const catalog = fixture();
  catalog.teams[0].externalIds = { sofascore: '1967' };
  catalog.teams[0].externalId = '1967';
  catalog.places = [{ id: 'br', kind: 'country', name: 'Brasil', parentId: 'sul' }];
  catalog.teams[0].placeId = 'br';
  const { catalog: next, teamId } = apply.importTeam(catalog, data, 'br');
  assert.equal(teamId, 'cap');
  const team = next.teams.find(item => item.id === 'cap');
  assert.deepEqual(plain(apply.rosterForTeam(next, team).map(player => player.name).sort()), ['Ana', 'Davi', 'Manual', 'Novo']);
  assert.ok(!next.players.some(player => ['b', 'e'].includes(player.id)), 'quem saiu e não tem outro time sai do Banco');
  assert.ok(next.players.some(player => player.id === 'c'), 'Caio continua no Banco (seleção)');
});

test('reimportação sem lista de jogadores não apaga o elenco', () => {
  const catalog = fixture();
  catalog.places = [{ id: 'br', kind: 'country', name: 'Brasil', parentId: 'sul' }];
  Object.assign(catalog.teams[0], { placeId: 'br', externalId: '1967', externalIds: { sofascore: '1967' } });
  const { catalog: next } = apply.importTeam(catalog, { externalId: '1967', name: 'Athletico', players: [] }, 'br');
  assert.equal(apply.rosterForTeam(next, next.teams.find(item => item.id === 'cap')).length, 6);
});

test('catalogBench: reservas do Banco até o máximo, por número (sem número no fim), fora os titulares', () => {
  const catalog = fixture();
  const team = catalog.teams[0];
  assert.deepEqual(plain(apply.catalogBench(catalog, team, ['a'], 3).map(player => player.name)), ['Davi', 'Manual', 'Caio']);
  assert.deepEqual(plain(apply.catalogBench(catalog, team, [], 0)), []);
  assert.equal(apply.catalogBench(catalog, team, [], 99).length, 6);
});

test('applyTeamToGame: banco do jogo respeita o máximo de reservas (12 se não escolhido)', () => {
  const catalog = fixture();
  const players = Array.from({ length: 30 }, (_, index) => ({ id: `p${index}`, name: `Jogador ${index}`, number: String(index + 1), externalId: '', memberships: [member('cap', String(index + 1))] }));
  catalog.players = players;
  catalog.teams[0].playerIds = players.map(player => player.id);
  catalog.teams[0].defaultStarterIds = [];
  const game = { teams: { home: {} }, lineups: { home: {} }, match: {} };
  apply.applyTeamToGame(catalog, catalog.teams[0], 'home', game);
  assert.equal(game.lineups.home.bench.length, 12);
  assert.equal(game.lineups.home.benchMax, 12);
  const game2 = { teams: { home: {} }, lineups: { home: { benchMax: 5 } }, match: {} };
  apply.applyTeamToGame(catalog, catalog.teams[0], 'home', game2);
  assert.equal(game2.lineups.home.bench.length, 5);
  assert.equal(game2.lineups.home.benchMax, 5);
});
