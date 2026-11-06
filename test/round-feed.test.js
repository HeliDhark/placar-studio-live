'use strict';

// Jogos da rodada pelo SofaScore: reconhecimento dos times no Banco, grupos, desconhecidos e IDs aprendidos.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { matchFeedTeam, buildRoundFeed } = require('../public/js/round-feed');
const { extractRoundFeed } = require('../windows-feeder/sofascore-reader');
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sofascore-round-laliga.json'), 'utf8'));
const plain = value => JSON.parse(JSON.stringify(value));
const feed = () => extractRoundFeed(fixture.event, fixture.roundEvents);
const idOf = name => String(fixture.roundEvents.events.flatMap(item => [item.homeTeam, item.awayTeam]).find(team => team.name === name).id);

test('reconhecimento: pelo ID do SofaScore, pelo nome (aprende o ID) e nome repetido não reconhece', () => {
  const catalog = { teams: [
    { id: 'bar', name: 'Barcelona', externalIds: { sofascore: idOf('FC Barcelona') } },
    { id: 'rma', name: 'Real Madrid', externalIds: {} },
    { id: 'val1', name: 'Valencia', externalIds: {} },
    { id: 'val2', name: 'Valência', externalIds: {} },
    { id: 'mal', name: 'Málaga', externalIds: {} }
  ] };
  assert.deepEqual(plain(matchFeedTeam(catalog, { externalId: idOf('FC Barcelona'), name: 'FC Barcelona' })), { teamId: 'bar', learned: false });
  assert.deepEqual(plain(matchFeedTeam(catalog, { externalId: idOf('Real Madrid'), name: 'Real Madrid' })), { teamId: 'rma', learned: true });
  assert.deepEqual(plain(matchFeedTeam(catalog, { externalId: '999', name: 'Málaga CF' })), { teamId: 'mal', learned: true }, 'sem o "CF"');
  assert.equal(matchFeedTeam(catalog, { externalId: '998', name: 'Valencia' }), null, 'dois times com o mesmo nome');
  const other = { teams: [{ id: 'x', name: 'Real Madrid', externalIds: { sofascore: '123' } }] };
  assert.equal(matchFeedTeam(other, { externalId: '456', name: 'Real Madrid' }), null, 'time com outro ID do SofaScore não é o mesmo');
});

test('rodada: jogos reconhecidos, desconhecidos sem repetição, IDs aprendidos e com o jogo da transmissão', () => {
  const catalog = { teams: [
    { id: 'ala', name: 'Alavés', externalIds: {} },
    { id: 'mal', name: 'Málaga', externalIds: {} },
    { id: 'bar', name: 'Barcelona', externalIds: { sofascore: idOf('FC Barcelona') } },
    { id: 'rma', name: 'Real Madrid', externalIds: {} }
  ] };
  const competition = { id: 'laliga', format: { groups: [] }, standings: { main: [{ teamId: 'bar' }, { teamId: 'rma' }] } };
  const result = plain(buildRoundFeed(catalog, competition, feed()));
  assert.equal(result.games.length, 10, 'inclui Alavés x Málaga, o jogo da transmissão');
  const transmissao = result.games.find(game => game.eventId === '16421077');
  assert.deepEqual([transmissao.homeId, transmissao.awayId, transmissao.unknown], ['ala', 'mal', false]);
  const classico = result.games.find(game => game.homeAbbr === 'BAR');
  assert.deepEqual([classico.homeId, classico.awayId, classico.unknown, classico.groupId, classico.status, classico.id], ['bar', 'rma', false, 'main', 'pending', 'sofa_16421080']);
  const unknown = result.games.find(game => game.homeAbbr === 'SEV');
  assert.equal(unknown.unknown, true);
  assert.equal(result.unknownTeams.length, 16, '8 jogos com os dois times fora do Banco');
  assert.ok(result.unknownTeams.every(team => team.externalId && team.name && team.abbr));
  assert.deepEqual(result.learnedIds.filter(item => item.teamId === 'rma'), [{ teamId: 'rma', sofascore: idOf('Real Madrid') }]);
});

test('rodada: times do jogo da transmissão fora do Banco também entram no cadastro', () => {
  const result = plain(buildRoundFeed({ teams: [] }, { id: 'laliga', format: { groups: [] }, standings: { main: [] } }, feed()));
  assert.equal(result.unknownTeams.length, 20);
  assert.ok(result.unknownTeams.some(team => team.externalId === idOf('Deportivo Alavés')));
});

test('rodada com grupos: cada jogo vai para o grupo dos seus times', () => {
  const catalog = { teams: [{ id: 'bar', name: 'Barcelona', externalIds: {} }, { id: 'rma', name: 'Real Madrid', externalIds: {} }] };
  const competition = { id: 'copa', format: { groups: [{ id: 'g1', name: 'Grupo A' }, { id: 'g2', name: 'Grupo B' }] }, standings: { g1: [], g2: [{ teamId: 'bar' }, { teamId: 'rma' }] } };
  const classico = plain(buildRoundFeed(catalog, competition, feed(), '')).games.find(game => game.homeAbbr === 'BAR');
  assert.equal(classico.groupId, 'g2');
});

// Servidor: guarda os jogos na competição certa, grava IDs aprendidos e respeita a chave desligada.
const { applyRoundFeed, normalizeLiveRounds } = require('../server');

function serverState() {
  return {
    catalog: { teams: [
      { id: 'bar', name: 'Barcelona', externalIds: { sofascore: idOf('FC Barcelona') } },
      { id: 'rma', name: 'Real Madrid', externalIds: { flashscore: '', sofascore: '', scores365: '' } }
    ], competitions: [{ id: 'laliga', name: 'LaLiga', externalIds: { flashscore: '', sofascore: '', scores365: '' }, format: { groups: [] }, standings: { main: [{ teamId: 'bar' }, { teamId: 'rma' }] } }] },
    visual: { liveRounds: {} }
  };
}
const gameLinked = (competitionId = 'laliga') => ({ id: 'g1', match: { catalogCompetitionId: competitionId } });
const payload = () => ({ eventId: '16421077', roundFeed: feed() });

test('servidor: competição ligada ao jogo recebe a rodada e grava o ID do torneio e os IDs aprendidos', () => {
  const target = serverState();
  assert.equal(applyRoundFeed(gameLinked(), payload(), target), true);
  const round = target.visual.liveRounds.laliga;
  assert.equal(round.feed.games.length, 10, 'com o jogo da transmissão (Alavés x Málaga)');
  assert.ok(round.feed.unknownTeams.some(team => team.name.includes('Alav')), 'times da transmissão fora do Banco entram no cadastro');
  assert.deepEqual([round.feed.enabled, round.feed.round, round.feed.tournamentId], [true, 10, '8']);
  assert.equal(target.catalog.competitions[0].externalIds.sofascore, '8');
  assert.equal(target.catalog.teams[1].externalIds.sofascore, idOf('Real Madrid'));
  // Próxima vez: reconhecida pelo ID do torneio, mesmo sem estar ligada ao jogo.
  assert.equal(applyRoundFeed(gameLinked(''), payload(), target), true);
});

test('servidor: sem competição não aplica; chave desligada preserva a lista; normalização corta o inválido', () => {
  const target = serverState();
  assert.equal(applyRoundFeed(gameLinked(''), payload(), target), false, 'nenhuma competição com o ID nem ligada ao jogo');
  applyRoundFeed(gameLinked(), payload(), target);
  target.visual.liveRounds.laliga.feed.enabled = false;
  target.visual.liveRounds.laliga.feed.games = [];
  assert.equal(applyRoundFeed(gameLinked(), payload(), target), false);
  assert.equal(target.visual.liveRounds.laliga.feed.games.length, 0, 'desligado: não substitui');
  const normalized = plain(normalizeLiveRounds({ laliga: { games: [], closedGameId: '', closedEventIds: ['1', '1', '2'],
    feed: { enabled: true, round: 10, games: [{ id: 'sofa_1', eventId: '1', homeId: 'bar', awayId: 'rma', homeScore: 150, status: 'xx', homeName: 'B' }] } } }));
  assert.deepEqual(normalized.laliga.closedEventIds, ['1', '2']);
  assert.deepEqual([normalized.laliga.feed.games[0].homeScore, normalized.laliga.feed.games[0].status], [99, 'pending']);
});

// Classificação ao vivo: prioridade dos pares e jogos já fechados.
const vm = require('node:vm');
const standingsWindow = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public/js/standings.js'), 'utf8'), { window: standingsWindow, Math, Number, String, Object, Array, Map, Set, JSON });
const S = standingsWindow.PlacarStandings;

test('liveRound: transmissão > alimentador > digitado; desconhecidos, desligado e já fechados ficam fora', () => {
  const competition = { id: 'laliga', format: { groups: [] }, standings: { main: [] } };
  const feedState = { enabled: true, games: [
    { id: 'sofa_1', eventId: '1', groupId: 'main', homeId: 'bar', awayId: 'rma', homeScore: 2, awayScore: 1, status: 'live', unknown: false },
    { id: 'sofa_2', eventId: '2', groupId: 'main', homeId: 'sev', awayId: '', homeScore: 0, awayScore: 0, status: 'live', unknown: true },
    { id: 'sofa_3', eventId: '3', groupId: 'main', homeId: 'val', awayId: 'vil', homeScore: 1, awayScore: 0, status: 'finished', unknown: false }
  ] };
  const typed = [{ id: 'j1', groupId: 'main', homeId: 'rma', awayId: 'bar', homeScore: 0, awayScore: 0, status: 'live' }, { id: 'j2', groupId: 'main', homeId: 'ath', awayId: 'get', homeScore: 1, awayScore: 1, status: 'live' }];
  const ids = round => plain(round.games).map(game => game.id).sort();
  assert.deepEqual(ids(S.liveRound(competition, typed, null, '', feedState, [])), ['j2', 'sofa_1', 'sofa_3'], 'mesmo par: alimentador no lugar do digitado');
  assert.deepEqual(ids(S.liveRound(competition, typed, null, '', feedState, ['3'])), ['j2', 'sofa_1'], 'jogo já fechado não conta de novo');
  assert.deepEqual(ids(S.liveRound(competition, typed, null, '', { ...feedState, enabled: false }, [])), ['j1', 'j2'], 'desligado: só os digitados');
});

test('liveRound: jogo da transmissão ligado vale o placar; fechado, a cópia do SofaScore não conta de novo', () => {
  const competition = { id: 'laliga', format: { groups: [] }, standings: { main: [{ teamId: 'bar' }, { teamId: 'rma' }] } };
  const feedState = { enabled: true, games: [{ id: 'sofa_1', eventId: '1', groupId: 'main', homeId: 'bar', awayId: 'rma', homeScore: 0, awayScore: 0, status: 'live', unknown: false }] };
  const game = { id: 'g1', match: { catalogCompetitionId: 'laliga', period: 'SECOND_HALF', scoreHome: 2, scoreAway: 0 }, teams: { home: { catalogTeamId: 'bar' }, away: { catalogTeamId: 'rma' } } };
  const ids = round => plain(round.games).map(item => item.id);
  assert.deepEqual(ids(S.liveRound(competition, [], game, '', feedState, [])), ['broadcast'], 'placar da transmissão no lugar do SofaScore');
  assert.deepEqual(ids(S.liveRound(competition, [], game, 'g1', feedState, [])), [], 'transmissão fechada: nem ela nem a cópia');
  assert.deepEqual(ids(S.liveRound(competition, [], null, '', feedState, [])), ['sofa_1'], 'sem ligar no Preparar jogo: vale o SofaScore');
});

// Painel: cadastrar os times que faltam (sem duplicar, ligados à competição).
const applyWindow = {};
const applyBox = vm.createContext({ window: applyWindow, Math, Number, String, Object, Array, Map, Set, JSON, Date });
for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/catalog-apply.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), applyBox);
const Apply = applyWindow.PlacarCatalogApply;

test('cadastro dos times que faltam: cria com ID, sigla, cores e escudo; não duplica; liga à competição', () => {
  const catalog = { teams: [{ id: 'sev', name: 'Sevilla', abbr: 'SEV', externalIds: { flashscore: '', sofascore: '', scores365: '' } }],
    competitions: [{ id: 'laliga', name: 'LaLiga', participantIds: ['sev'], guestIds: [], format: { groups: [] }, standings: { main: [] } }] };
  const unknown = [
    { externalId: '2833', name: 'Sevilla', abbr: 'SEV', colors: { primary: '#ffffff', secondary: '#ff0000', text: '#000000' } },
    { externalId: '2824', name: 'Osasuna', abbr: 'OSA', colors: { primary: '#d91a21', secondary: '#0a346f', text: '#ffffff' } }
  ];
  const next = plain(Apply.teamsFromRoundFeed(catalog, 'laliga', unknown));
  assert.equal(next.teams.length, 2, 'Sevilla já existia: não duplica');
  assert.equal(next.teams[0].externalIds.sofascore, '2833', 'ganha o ID do SofaScore');
  const osasuna = next.teams.find(team => team.name === 'Osasuna');
  assert.deepEqual([osasuna.abbr, osasuna.primary, osasuna.secondary, osasuna.externalIds.sofascore, osasuna.type], ['OSA', '#d91a21', '#0a346f', '2824', 'club']);
  assert.match(osasuna.crest, /\/api\/image-proxy\?url=.*team%2F2824%2Fimage/);
  assert.deepEqual(next.competitions[0].participantIds.sort(), [osasuna.id, 'sev'].sort());
  assert.deepEqual(next.competitions[0].standings.main.map(row => row.teamId).sort(), [osasuna.id, 'sev'].sort(), 'liga sem grupos: entram na tabela com zero');
  assert.equal(catalog.teams.length, 1, 'não mexe no original');
});

test('rodada: hora de início de cada jogo (para a tela de jogos da rodada) passa do alimentador ao servidor', () => {
  const raw = feed();
  const classico = raw.games.find(game => game.homeAbbr === 'BAR');
  const original = fixture.roundEvents.events.find(item => String(item.id) === classico.eventId);
  assert.equal(classico.startAt, Number(original.startTimestamp));
  const built = plain(buildRoundFeed({ teams: [] }, { id: 'laliga', format: { groups: [] }, standings: {} }, raw));
  assert.equal(built.games.find(game => game.eventId === classico.eventId).startAt, classico.startAt);
  const { normalizeLiveRounds } = require('../server');
  const normalized = plain(normalizeLiveRounds({ laliga: { games: [], feed: { enabled: true, games: built.games } } }));
  assert.equal(normalized.laliga.feed.games.find(game => game.eventId === classico.eventId).startAt, classico.startAt);
});
