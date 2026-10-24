'use strict';

// Importar pelo link (Parte 4): time com elenco e técnico no país certo, sem duplicar; competição com todos os times,
// países que faltam criados no continente, participantes e classificação.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/catalog-apply.js']) {
  vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
}
const apply = window.PlacarCatalogApply;
const plain = value => JSON.parse(JSON.stringify(value));

const base = () => ({
  places: [
    { id: 'continent_america_sul', kind: 'continent', name: 'América do Sul', parentId: 'world' },
    { id: 'br', kind: 'country', name: 'Brasil', parentId: 'continent_america_sul' }
  ],
  teams: [{ id: 'fla', name: 'Flamengo', abbr: 'FLA', type: 'club', placeId: 'br', crest: '/meu-escudo.png', externalIds: {}, playerIds: ['p-old'] }],
  players: [{ id: 'p-old', name: 'Arrascaeta', number: '14', position: 'MF', memberships: [{ teamId: 'fla', number: '14', position: 'MF' }], externalIds: {} }],
  coaches: [],
  competitions: [{ id: 'brasileirao', name: 'Campeonato Brasileiro', placeId: 'br', participantIds: ['manual'], format: { groups: [] }, standings: {}, externalIds: {} }]
});
const team = (id, name, extra = {}) => ({
  externalId: id, name, abbr: name.slice(0, 3).toUpperCase(), national: false, category: 'principal',
  colors: { primary: '#ff0000', secondary: '#000000', text: '#ffffff' }, country: { code: 'BR', name: 'Brasil' }, coach: null, players: [], ...extra
});

test('importar time: cria no país com escudo pelo proxy, elenco e técnico; o mesmo nome no país é atualizado sem duplicar', () => {
  const data = team('5981', 'Flamengo', {
    coach: { externalId: '77', name: 'Filipe Luís' },
    players: [{ externalId: '900', name: 'Arrascaeta', number: '10', position: 'MF' }, { externalId: '901', name: 'Pedro', number: '9', position: 'FW' }]
  });
  const { catalog, teamId } = apply.importTeam(base(), data, 'br');
  const result = plain(catalog);
  assert.equal(teamId, 'fla', 'Flamengo do Brasil reaproveitado pelo nome');
  assert.equal(result.teams.length, 1);
  const flamengo = result.teams[0];
  assert.equal(flamengo.externalIds.sofascore, '5981');
  assert.equal(flamengo.crest, '/meu-escudo.png', 'escudo que já existe fica');
  assert.deepEqual(result.players.map(p => p.name).sort(), ['Arrascaeta', 'Pedro'], 'Arrascaeta reaproveitado pelo nome no elenco');
  assert.equal(result.players.find(p => p.name === 'Arrascaeta').externalId, '900');
  assert.equal(result.players.find(p => p.name === 'Pedro').memberships[0].number, '9');
  assert.equal(result.coaches[0].name, 'Filipe Luís');
  assert.deepEqual(flamengo.coachIds, [result.coaches[0].id]);

  const novo = apply.importTeam(base(), team('1954', 'Cruzeiro'), 'br');
  const cruzeiro = plain(novo.catalog).teams.find(item => item.id === novo.teamId);
  assert.deepEqual([cruzeiro.placeId, cruzeiro.abbr, cruzeiro.primary], ['br', 'CRU', '#ff0000']);
  assert.match(cruzeiro.crest, /image-proxy\?url=.*team%2F1954%2Fimage/);
});

test('importar competição: times nos países (país que falta nasce no continente), participantes, ID e tabela', () => {
  const data = {
    externalId: '325', name: 'Brasileirão Betano', seasonId: '87678',
    teams: [team('5981', 'Flamengo'), team('1954', 'Cruzeiro'), team('3215', 'Nacional', { country: { code: 'UY', name: 'Uruguai' } })],
    standings: [
      { position: 1, externalId: '1954', name: 'Cruzeiro', wins: 20, draws: 7, losses: 4, scoresFor: 61, scoresAgainst: 25, matches: 31 },
      { position: 2, externalId: '5981', name: 'Flamengo', wins: 19, draws: 9, losses: 3, scoresFor: 54, scoresAgainst: 22, matches: 31 }
    ]
  };
  const before = base();
  before.teams.push({ id: 'manual', name: 'Time Manual', type: 'club', placeId: 'br', externalIds: {} });
  const { catalog, summary } = apply.importCompetition(before, 'brasileirao', data);
  const result = plain(catalog);
  const uruguay = result.places.find(place => place.code === 'UY');
  assert.deepEqual([uruguay.name, uruguay.parentId], ['Uruguai', 'continent_america_sul']);
  assert.equal(result.places.find(place => place.id === 'br').code, 'BR', 'Brasil ganha o código');
  assert.equal(result.teams.find(item => item.name === 'Nacional').placeId, uruguay.id);
  const competition = result.competitions[0];
  assert.equal(competition.externalIds.sofascore, '325');
  assert.equal(competition.participantIds.length, 4, 'os 3 importados e o manual');
  assert.ok(competition.participantIds.includes('fla') && competition.participantIds.includes('manual'));
  const cruzeiroId = result.teams.find(item => item.name === 'Cruzeiro').id;
  assert.deepEqual(competition.standings.main.map(row => row.teamId), [cruzeiroId, 'fla']);
  assert.deepEqual(competition.manualOrder.main, [cruzeiroId, 'fla']);
  assert.deepEqual(plain(summary), { teams: 3, created: 2, players: 0 });

  // Importar de novo na temporada seguinte: quem saiu deixa a competição (e continua no país).
  const again = apply.importCompetition(catalog, 'brasileirao', { ...data, teams: [team('5981', 'Flamengo')], standings: [] });
  const next = plain(again.catalog);
  assert.deepEqual(next.competitions[0].participantIds.sort(), ['fla', 'manual']);
  assert.ok(next.teams.some(item => item.name === 'Cruzeiro'), 'Cruzeiro continua no Banco');
});
