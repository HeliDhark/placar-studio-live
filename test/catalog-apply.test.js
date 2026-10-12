'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');

function loadModule() {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map });
  for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/catalog-apply.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
  }
  return window.PlacarCatalogApply;
}

const apply = loadModule();

function fixture() {
  const players = Array.from({ length: 14 }, (_, index) => ({
    id: `p${index}`, name: `Jogador ${index}`, number: String(index + 1), position: index === 0 ? 'GK' : index < 5 ? 'DF' : index < 9 ? 'MF' : 'FW',
    memberships: [{ teamId: 'flamengo', number: '', position: '', photo: '' }]
  }));
  const catalog = {
    teams: [
      { id: 'flamengo', name: 'Flamengo', abbr: 'FLA', primary: '#c8102e', secondary: '#111111', textColor: '#ffffff', crest: '/fla.png',
        formation: '4-3-3', playerIds: [], defaultStarterIds: ['p13', 'p12'], coachIds: ['c1'] },
      { id: 'bahia-fla', name: 'Bahia Flamengo', abbr: 'BAF', crest: '/baf.png', playerIds: [], defaultStarterIds: [], coachIds: [] },
      { id: 'nacional-uy', name: 'Nacional', abbr: 'NAC', crest: '/nac.png', playerIds: [], defaultStarterIds: [], coachIds: [] },
      { id: 'nacional-pt', name: 'Nacional', abbr: 'NAC', crest: '/nac2.png', playerIds: [], defaultStarterIds: [], coachIds: [] },
      { id: 'sao-paulo', name: 'São Paulo', abbr: 'SAO', crest: '/sp.png', playerIds: [], defaultStarterIds: [], coachIds: [] }
    ],
    players,
    coaches: [{ id: 'c1', name: 'Técnico', teamIds: ['flamengo'] }]
  };
  const game = {
    teams: { home: { name: 'TIME DA CASA', source: 'flashscore' }, away: { name: 'TIME VISITANTE', source: 'flashscore' } },
    match: { competition: 'CAMPEONATO', competitionSource: 'manual' },
    lineups: { sourceMode: 'flashscore', sync: true, home: {}, away: {} },
    flashscore: { sync: { teams: true, crests: true, abbreviations: false, homeTeam: true, awayTeam: true, competition: false } }
  };
  return { catalog, game };
}

test('aplicar time na casa desliga só a identidade da casa', () => {
  const { catalog, game } = fixture();
  apply.applyTeamToGame(catalog, catalog.teams[0], 'home', game);
  assert.equal(game.flashscore.sync.homeTeam, false);
  assert.equal(game.flashscore.sync.awayTeam, true);
  assert.equal(game.flashscore.sync.teams, true);
  assert.equal(game.flashscore.sync.crests, true);
  assert.equal(game.teams.home.source, 'catalog');
  assert.equal(game.teams.home.name, 'Flamengo');
  assert.equal(game.teams.home.crest, '/fla.png');
  assert.equal(game.teams.away.name, 'TIME VISITANTE');
});

test('escalação da casa recebe até 11 titulares com os padrões primeiro', () => {
  const { catalog, game } = fixture();
  apply.applyTeamToGame(catalog, catalog.teams[0], 'home', game);
  const starters = game.lineups.home.starters.filter(player => player.name);
  assert.equal(starters.length, 11);
  const ids = starters.map(player => player.catalogPlayerId);
  assert.ok(ids.includes('p13') && ids.includes('p12'));
  assert.equal(game.lineups.home.bench.length, 3);
  assert.equal(game.lineups.home.coach, 'Técnico');
});

test('aplicar competição marca a fonte Banco', () => {
  const { game } = fixture();
  apply.applyCompetitionToGame({ id: 'liberta', name: 'Libertadores', logo: '/lib.png' }, game);
  assert.equal(game.match.competition, 'Libertadores');
  assert.equal(game.match.competitionSource, 'catalog');
  assert.equal(game.flashscore.sync.competition, false);
});

test('searchTeams põe quem começa com o termo antes de quem só contém', () => {
  const { catalog } = fixture();
  const names = apply.searchTeams(catalog, 'fla').map(team => team.name);
  assert.deepEqual(names, ['Flamengo', 'Bahia Flamengo']);
  assert.deepEqual(apply.searchTeams(catalog, 'sao').map(team => team.id), ['sao-paulo']);
  assert.equal(apply.searchTeams(catalog, '').length, 5);
});

test('findUniqueTeamByName só devolve quando não há ambiguidade', () => {
  const { catalog } = fixture();
  assert.equal(apply.findUniqueTeamByName(catalog, 'Nacional'), null);
  assert.equal(apply.findUniqueTeamByName(catalog, '  SAO paulo ').id, 'sao-paulo');
  assert.equal(apply.findUniqueTeamByName(catalog, 'Palmeiras'), null);
});
