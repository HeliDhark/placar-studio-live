'use strict';

// Tabela oficial com grupos (1.0.54): a classificação real da Libertadores 2026 (8 grupos) entra nos grupos do Banco,
// casados pela letra; o grupo que falta é criado. Vale para "Importar times" e para a chave "Tabela oficial".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { officialGroups, buildOfficialGroups } = require('../public/js/round-feed');
const { extractStandingsFeed } = require('../windows-feeder/sofascore-reader');
const { normalizeCompetition } = require('../public/js/sofascore-import');
const { applyStandingsFeed } = require('../server');
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sofascore-standings-libertadores-grupos.json'), 'utf8'));
const plain = value => JSON.parse(JSON.stringify(value));
const feed = () => extractStandingsFeed({ tournament: { uniqueTournament: { id: 384 } }, season: { id: 87760 } }, fixture);
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/round-feed.js', 'public/js/catalog-apply.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
}
const apply = window.PlacarCatalogApply;

test('leitura: as 8 tabelas viram grupos com a letra; a primeira continua em rows', () => {
  const result = feed();
  assert.deepEqual(result.groups.map(group => [group.name, group.rows.length]), LETTERS.map(letter => [`Group ${letter}`, 4]));
  assert.deepEqual(result.groups[0].rows[0], { position: 1, externalId: '5981', name: 'Flamengo', abbr: 'FLA', colors: { primary: '#ff0000', secondary: '#000000', text: '#000000' }, matches: 6, wins: 5, draws: 1, losses: 0, scoresFor: 14, scoresAgainst: 2 });
  assert.deepEqual(result.rows, result.groups[0].rows);
});

test('grupos: casados pela letra; os que faltam são criados no fim, com id e nome pela letra', () => {
  const fresh = officialGroups({ groups: [] }, feed().groups);
  assert.deepEqual(fresh.groups, LETTERS.map(letter => ({ id: `grupo_${letter.toLowerCase()}`, name: `Grupo ${letter}` })));
  assert.deepEqual(fresh.ids, LETTERS.map(letter => `grupo_${letter.toLowerCase()}`));
  const mixed = officialGroups({ groups: [{ id: 'g3', name: 'Grupo C' }, { id: 'grupo_a', name: 'Chave 1' }] }, feed().groups.slice(0, 3));
  assert.deepEqual(mixed.groups, [{ id: 'g3', name: 'Grupo C' }, { id: 'grupo_a', name: 'Chave 1' }, { id: 'grupo_a_2', name: 'Grupo A' }, { id: 'grupo_b', name: 'Grupo B' }]);
  assert.deepEqual(mixed.ids, ['grupo_a_2', 'grupo_b', 'g3']);
});

test('tabelas dos grupos: só times do Banco, na ordem do SofaScore; o resto vai para a lista', () => {
  const catalog = { teams: [{ id: 'fla', name: 'Flamengo', externalIds: { sofascore: '5981' } }, { id: 'est', name: 'Estudiantes de La Plata', externalIds: {} }, { id: 'pal', name: 'Palmeiras', externalIds: { sofascore: '1963' } }] };
  const built = buildOfficialGroups(catalog, { format: { groups: [] } }, feed());
  assert.equal(built.groups.length, 8);
  assert.deepEqual(plain(built.standings.grupo_a), [{ teamId: 'fla', w: 5, d: 1, l: 0, gf: 14, ga: 2 }, { teamId: 'est', w: 2, d: 3, l: 1, gf: 6, ga: 5 }]);
  assert.deepEqual(built.order.grupo_f, ['pal']);
  assert.deepEqual(built.order.grupo_b, []);
  assert.equal(built.unknownTeams.length, 29);
  assert.deepEqual(built.learnedIds, [{ teamId: 'est', sofascore: '3206' }]);
});

const serverTarget = enabled => ({
  catalog: { teams: [{ id: 'fla', name: 'Flamengo', externalIds: { sofascore: '5981' } }, { id: 'pal', name: 'Palmeiras', externalIds: { sofascore: '1963' } }],
    competitions: [{ id: 'liberta', name: 'Libertadores', format: { groups: [] }, participantIds: [], externalIds: { sofascore: '384' } }] },
  visual: { liveRounds: { liberta: { games: [], official: { enabled } } } }
});

test('servidor: chave ligada cria os grupos e troca a tabela de cada um; desligada não mexe', () => {
  const off = serverTarget(false);
  assert.equal(applyStandingsFeed({ match: {} }, { standingsFeed: feed() }, off), false);
  assert.deepEqual(off.catalog.competitions[0].format.groups, []);
  const on = serverTarget(true);
  assert.equal(applyStandingsFeed({ match: {} }, { standingsFeed: feed() }, on), true);
  const competition = on.catalog.competitions[0];
  assert.equal(competition.format.groups.length, 8);
  assert.deepEqual(plain(competition.standings.grupo_a), [{ teamId: 'fla', w: 5, d: 1, l: 0, gf: 14, ga: 2 }]);
  assert.deepEqual(plain(competition.manualOrder.grupo_f), ['pal']);
  assert.deepEqual(competition.participantIds.sort(), ['fla', 'pal']);
  assert.equal(on.visual.liveRounds.liberta.official.unknownTeams.length, 30);
  assert.ok(on.visual.liveRounds.liberta.official.updatedAt > 0);
});

test('servidor: tabela única com grupos no Banco continua recusada', () => {
  const target = serverTarget(true);
  target.catalog.competitions[0].format.groups = [{ id: 'grupo_a', name: 'Grupo A' }];
  const single = { ...feed(), groups: [feed().groups[0]] };
  assert.equal(applyStandingsFeed({ match: {} }, { standingsFeed: single }, target), false);
});

test('importar times: a competição com grupos ganha os 8 grupos, os 4 times de cada um e a classificação', () => {
  const data = normalizeCompetition({ uniqueTournament: { id: 384, name: 'CONMEBOL Libertadores', category: { name: 'South America' } } }, { seasons: [{ id: 87760, name: '2026' }] },
    { teams: fixture.standings.flatMap(table => table.rows.map(row => row.team)) }, fixture);
  assert.deepEqual(data.standings, []);
  assert.deepEqual(data.groups.map(group => [group.name, group.rows.length]), LETTERS.map(letter => [`Group ${letter}`, 4]));
  const catalog = {
    places: [{ id: 'continent_america_sul', kind: 'continent', name: 'América do Sul', parentId: 'world' }],
    teams: [], players: [], coaches: [],
    competitions: [{ id: 'liberta', name: 'Libertadores', placeId: 'continent_america_sul', participantIds: [], format: { groups: [] }, standings: {}, externalIds: {} }]
  };
  const result = apply.importCompetition(catalog, 'liberta', data);
  const competition = result.catalog.competitions[0];
  assert.equal(result.summary.teams, 32);
  assert.deepEqual(plain(competition.format.groups.map(group => group.name)), LETTERS.map(letter => `Grupo ${letter}`));
  const teamName = id => result.catalog.teams.find(team => team.id === id).name;
  assert.deepEqual(plain(competition.manualOrder.grupo_d.map(teamName)), ['Universidad Católica', 'Cruzeiro', 'Boca Juniors', 'Barcelona SC Guayaquil']);
  assert.deepEqual(plain(competition.standings.grupo_h[1]), { teamId: competition.manualOrder.grupo_h[1], w: 4, d: 1, l: 1, gf: 9, ga: 1 });
  assert.equal(competition.standings.main, undefined);
});
