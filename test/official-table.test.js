'use strict';

// Tabela oficial pelo SofaScore (Entrega 2): tabela do Banco trocada pela oficial, sem contar jogo duas vezes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { buildOfficialTable, buildRoundFeed } = require('../public/js/round-feed');
const { extractStandingsFeed } = require('../windows-feeder/sofascore-reader');
const { applyStandingsFeed, normalizeLiveRounds } = require('../server');
const standings = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sofascore-standings-brasileirao.json'), 'utf8'));
const plain = value => JSON.parse(JSON.stringify(value));
const officialFeed = () => extractStandingsFeed({ tournament: { uniqueTournament: { id: 325 } }, season: { id: 87678 } }, standings);

const standingsWindow = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public/js/standings.js'), 'utf8'), { window: standingsWindow, Math, Number, String, Object, Array, Map, Set, JSON });
const S = standingsWindow.PlacarStandings;

test('tabela oficial: linhas dos times reconhecidos, ordem do SofaScore, desconhecidos e IDs aprendidos', () => {
  const catalog = { teams: [{ id: 'pal', name: 'Palmeiras', externalIds: { sofascore: '1963' } }, { id: 'fla', name: 'Flamengo', externalIds: {} }] };
  const result = plain(buildOfficialTable(catalog, officialFeed()));
  assert.deepEqual(result.rows, [{ teamId: 'fla', w: 20, d: 7, l: 4, gf: 61, ga: 25 }, { teamId: 'pal', w: 19, d: 9, l: 3, gf: 54, ga: 22 }]);
  assert.deepEqual(result.order, ['fla', 'pal']);
  assert.equal(result.unknownTeams.length, 18);
  assert.deepEqual(result.unknownTeams[0], { externalId: '1954', name: 'Cruzeiro', abbr: 'CRU', colors: { primary: '#0033cc', secondary: '#0033cc', text: '#0033cc' } });
  assert.deepEqual(result.learnedIds, [{ teamId: 'fla', sofascore: '5981' }]);
});

const catalog = { teams: [{ id: 'bar', name: 'Barcelona', externalIds: { sofascore: '10' } }, { id: 'rma', name: 'Real Madrid', externalIds: { sofascore: '20' } }] };
const competitionWith = played => ({ id: 'liga', format: { groups: [] }, standings: { main: [{ teamId: 'bar', w: played, d: 0, l: 0 }, { teamId: 'rma', w: 0, d: 0, l: played }] } });
const roundWith = status => ({ games: [{ eventId: '1', status, homeExternalId: '10', awayExternalId: '20', homeName: 'Barcelona', awayName: 'Real Madrid', homeScore: 1, awayScore: 0 }] });
const bases = result => { const game = plain(result.games[0]); return [game.homeBase, game.awayBase]; };

test('bases: não começou acompanha a tabela; ao vivo guarda a anterior; visto já encerrado fica sem base', () => {
  assert.deepEqual(bases(buildRoundFeed(catalog, competitionWith(5), roundWith('pending'))), [5, 5]);
  const pending = buildRoundFeed(catalog, competitionWith(5), roundWith('pending')).games;
  assert.deepEqual(bases(buildRoundFeed(catalog, competitionWith(6), roundWith('pending'), pending)), [6, 6], 'não começou: segue a tabela');
  assert.deepEqual(bases(buildRoundFeed(catalog, competitionWith(6), roundWith('live'), pending)), [5, 5], 'começou: fica a base de antes');
  assert.deepEqual(bases(buildRoundFeed(catalog, competitionWith(5), roundWith('live'))), [5, 5], 'visto pela primeira vez ao vivo');
  assert.deepEqual(bases(buildRoundFeed(catalog, competitionWith(5), roundWith('finished'))), [null, null], 'visto já encerrado');
});

test('liveRound com a tabela oficial: só soma o jogo que a tabela ainda não contou', () => {
  const feedGame = (homeBase, awayBase) => ({ enabled: true, games: [{ id: 'sofa_1', eventId: '1', groupId: 'main', homeId: 'bar', awayId: 'rma', homeScore: 1, awayScore: 0, status: 'finished', unknown: false, homeBase, awayBase }] });
  const ids = round => plain(round.games).map(item => item.id);
  const on = { enabled: true };
  assert.deepEqual(ids(S.liveRound(competitionWith(5), [], null, '', feedGame(5, 5), [], on)), ['sofa_1'], 'tabela ainda sem o jogo');
  assert.deepEqual(ids(S.liveRound(competitionWith(6), [], null, '', feedGame(5, 5), [], on)), [], 'tabela já contou');
  assert.deepEqual(ids(S.liveRound(competitionWith(6), [], null, '', feedGame(null, null), [], on)), [], 'sem base: já está na oficial');
  assert.deepEqual(ids(S.liveRound(competitionWith(6), [], null, '', feedGame(5, 5), [], { enabled: false })), ['sofa_1'], 'desligada: como antes');
  const game = { id: 'g1', match: { catalogCompetitionId: 'liga', period: 'FINISHED', scoreHome: 1, scoreAway: 0 }, teams: { home: { catalogTeamId: 'bar' }, away: { catalogTeamId: 'rma' } } };
  assert.deepEqual(ids(S.liveRound(competitionWith(5), [], game, '', feedGame(5, 5), [], on)), ['broadcast'], 'transmissão ainda não contada');
  assert.deepEqual(ids(S.liveRound(competitionWith(6), [], game, '', feedGame(5, 5), [], on)), [], 'transmissão já na oficial');
});

function serverState(enabled) {
  return {
    catalog: { teams: [{ id: 'fla', name: 'Flamengo', externalIds: { flashscore: '', sofascore: '', scores365: '' } }, { id: 'pal', name: 'Palmeiras', externalIds: { sofascore: '1963' } }],
      competitions: [{ id: 'br', name: 'Brasileirão', externalIds: { flashscore: '', sofascore: '325', scores365: '' }, participantIds: [], format: { groups: [] }, standings: { main: [{ teamId: 'pal', w: 0, d: 0, l: 0, gf: 0, ga: 0 }] }, manualOrder: {} }] },
    visual: { liveRounds: enabled === undefined ? {} : { br: { games: [], closedGameId: '', closedEventIds: [], official: { enabled } } } }
  };
}
const payload = () => ({ eventId: '99', standingsFeed: officialFeed() });

test('servidor: chave ligada troca a tabela do Banco pela oficial; desligada ou com grupos, não mexe', () => {
  const target = serverState(true);
  assert.equal(applyStandingsFeed({ match: {} }, payload(), target), true);
  const competition = target.catalog.competitions[0];
  assert.deepEqual(plain(competition.standings.main), [{ teamId: 'fla', w: 20, d: 7, l: 4, gf: 61, ga: 25 }, { teamId: 'pal', w: 19, d: 9, l: 3, gf: 54, ga: 22 }]);
  assert.deepEqual(plain(competition.manualOrder.main), ['fla', 'pal']);
  assert.deepEqual(plain(competition.participantIds), ['fla', 'pal']);
  assert.equal(target.catalog.teams[0].externalIds.sofascore, '5981');
  const official = target.visual.liveRounds.br.official;
  assert.equal(official.enabled, true);
  assert.ok(official.updatedAt > 0);
  assert.equal(official.unknownTeams.length, 18);

  for (const off of [serverState(false), serverState()]) {
    assert.equal(applyStandingsFeed({ match: {} }, payload(), off), false);
    assert.equal(off.catalog.competitions[0].standings.main.length, 1, 'desligada: tabela intacta');
  }
  const grouped = serverState(true);
  grouped.catalog.competitions[0].format.groups = [{ id: 'g1', name: 'Grupo A' }];
  assert.equal(applyStandingsFeed({ match: {} }, payload(), grouped), false, 'com grupos: fora desta entrega');
});

test('normalização: guarda a chave da tabela oficial e as bases dos jogos', () => {
  const normalized = plain(normalizeLiveRounds({ br: {
    games: [], official: { enabled: true, updatedAt: 5, unknownTeams: [{ externalId: '1', name: 'Remo', abbr: 'CDR', colors: null }, { name: '' }] },
    feed: { enabled: true, games: [{ id: 'sofa_1', eventId: '1', homeId: 'a', awayId: 'b', homeBase: 31, awayBase: null }] }
  } }));
  assert.deepEqual([normalized.br.official.enabled, normalized.br.official.updatedAt, normalized.br.official.unknownTeams.length], [true, 5, 1]);
  assert.deepEqual([normalized.br.feed.games[0].homeBase, normalized.br.feed.games[0].awayBase], [31, null]);
  assert.equal(normalizeLiveRounds({ br: { games: [] } }).br.official, undefined);
});
