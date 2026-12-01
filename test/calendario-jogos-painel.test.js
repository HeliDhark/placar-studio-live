'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
const context = vm.createContext({ window, Date });
for (const file of ['round-feed.js', 'real-games.js', 'geo-round.js', 'tv-round.js', 'sportv-round.js', 'soma-views.js', 'tv-texts.js', 'tv-next.js', 'sportv-texts.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js', file), 'utf8'), context, { filename: file });
}
const R = window.PlacarRealGames;
const plain = value => JSON.parse(JSON.stringify(value));
const competition = { id: 'liga', name: 'Liga', sofaSeason: { tournamentId: '17', id: '111', name: '2025/26', autoUpdate: false } };
const catalog = { competitions: [competition], teams: [{ id: 'a', name: 'Azuis FC', abbr: 'AZU', externalIds: { sofascore: '12' } }] };
const event = (eventId, round, status, startAt, stage = '') => ({
  eventId, round, stage, status, startAt, homeName: 'Azuis', homeExternalId: '12', awayName: 'Brancos', awayExternalId: '13',
  homeScore: status === 'finished' ? 3 : null, awayScore: status === 'finished' ? 0 : null
});
const games = [event('94', 4, 'pending', 4200), event('92', 2, 'postponed', 2200), event('91', 1, 'finished', 1000), event('93', 3, 'cancelled', 3200)];
const feed = { tournamentId: '17', seasonId: '111', enabled: true, round: 4, games: [{ eventId: '94', homeId: 'a', awayName: 'Brancos', status: 'pending' }] };
const calendar = { tournamentId: '17', seasonId: '111', games: [...games, games[0]], updatedAt: 10 };
const state = (live = { calendar, feed }) => ({ catalog, visual: { liveRounds: { liga: live } } });

test('Preparar jogo usa a edição selecionada, inclusive para clubes fora do Banco', () => {
  const entries = R.prepareFixtures(state(), competition);
  const row = entries.find(item => item.eventId === '94');
  assert.equal(row.home.id, 'a');
  assert.equal(row.away.name, 'Brancos');
  assert.equal(entries.length, 4);
  assert.equal(R.prepareFixtures(state({ calendar: { ...calendar, seasonId: '222' }, feed }), competition).length, 0);
  assert.equal(R.prepareFixtures(state(), { ...competition, sofaSeason: null, externalIds: { sofascore: '17' } }).length, 0);
});

test('as artes consultam todos os eventos da edição apenas uma vez, mesmo com o mesmo mando e clube fora do Banco', () => {
  const list = R.list(state());
  assert.equal(list.length, 4);
  assert.equal(new Set(list.map(row => row.key)).size, 4);
  assert.equal(list[0].home.name, 'Azuis FC');
  assert.equal(list[0].away.name, 'Brancos');
  assert.deepEqual([...R.upcoming(state(), 'liga')].map(row => row.stage), ['4ª rodada']);
  assert.match(R.label(list.find(row => row.status === 'finished')), /3 x 0, encerrado/);
  assert.match(R.label(list.find(row => row.status === 'postponed')), /adiado/i);
  assert.match(R.label(list.find(row => row.status === 'cancelled')), /cancelado/i);
});

test('o cache da temporada anterior e o de outro torneio nunca preenchem Jogos', () => {
  const known = { eventId: 'old', homeId: 'a', awayId: 'a', status: 'finished' };
  for (const foreign of [{ seasonId: '99' }, { tournamentId: '99' }]) {
    const live = { calendar: { ...calendar, ...foreign }, feed: { ...feed, ...foreign, games: [known] } };
    assert.deepEqual(plain(R.list(state(live))), []);
  }
});

test('a seleção de rodada vai ao ar com o placar ou a situação exata, sem modificar os jogos da tabela', () => {
  const liveRounds = state().visual.liveRounds;
  const original = JSON.stringify(liveRounds);
  const select = round => ({ tournamentId: '17', seasonId: '111', round, stage: '' });
  const geo = (round, selection = select(round)) => window.PlacarGeoRoundRules.geoRoundView(catalog, liveRounds, 'liga', {}, selection);
  assert.match(geo(1).head, /RODADA 1/);
  assert.equal(geo(1).pages[0][0].center, '3 × 0');
  assert.equal(geo(2).pages[0][0].note, 'ADIADO');
  assert.equal(geo(1, { ...select(1), seasonId: '99' }), null);
  const tv = window.PlacarTvRoundRules.tvRoundView(catalog, liveRounds, 'liga', {}, 0, select(3));
  assert.equal(tv.round, 'RODADA 3');
  assert.equal(tv.pages[0][0].tag, 'CANCELADO');
  const sportv = window.PlacarSportvRoundRules.sportvRoundView(catalog, liveRounds, 'liga', {}, 0, [], select(2));
  assert.equal(sportv.cards[0].when, 'ADIADO');
  assert.equal(sportv.cards[0].score, null);
  const soma = window.PlacarSomaViews.roundView({ competitionId: 'liga', calendarRound: select(3) }, {}, catalog, liveRounds);
  assert.match(soma.pages[0][0].note, /CANCELADO/);
  assert.equal(JSON.stringify(liveRounds), original);
});

test('Próximos, Próximo no centro e Resultado exibem nomes vindos da edição mesmo sem o clube no Banco', () => {
  const names = { homeId: 'a', awayId: '', awayName: 'Brancos' };
  const next = window.PlacarTvNextRules.nextSnapshot({ games: [names] }, catalog);
  assert.equal(next.games.length, 1);
  assert.equal(next.games[0].away.name, 'BRANCOS');
  const matchup = window.PlacarTvTextsRules.matchupSnapshot(names, catalog);
  assert.equal(matchup.away.name, 'BRANCOS');
  const result = window.PlacarTvTextsRules.resultSnapshot({ mode: 'other', homeScore: 3, awayScore: 0, ...names }, {}, catalog);
  assert.equal(result.away.abbr, 'BRA');
  assert.equal(result.home.score, '3');
  const scoreRequest = { mode: 'other', ...names, homeScore: 3, awayScore: 0 };
  assert.equal(window.PlacarSomaViews.resultView(scoreRequest, {}, catalog).away.name, 'Brancos');
  assert.equal(window.PlacarSportvTextRules.resultView(scoreRequest, {}, catalog).away.name, 'BRANCOS');
});

test('a fase identifica partidas sem número e distingue fases com o mesmo número de rodada', () => {
  const live = { calendar: { ...calendar, games: [event('201', 1, 'pending', 100, 'Grupo A'), event('202', 1, 'finished', 110, 'Grupo B'), event('203', 0, 'pending', 200, 'Final')] } };
  const selection = { tournamentId: '17', seasonId: '111', round: 1, stage: 'Grupo B' };
  const round = window.PlacarGeoRoundRules.geoRoundView(catalog, { liga: live }, 'liga', {}, selection);
  assert.ok(round);
  assert.equal(round.pages.flat().length, 1);
  assert.match(round.head, /GRUPO B/);
  assert.equal(round.pages[0][0].center, '3 × 0');
});

test('um placar ainda ausente na edição não vira vitória ou empate de zero gols nas artes', () => {
  const live = { calendar: { ...calendar, games: [{ ...games[2], homeScore: null, awayScore: null }] } };
  const selection = { tournamentId: '17', seasonId: '111', round: 1, stage: '' };
  const entry = R.list(state(live))[0];
  assert.match(R.label(entry), /placar indisponível/i);
  const rounds = { liga: live };
  assert.equal(window.PlacarGeoRoundRules.geoRoundView(catalog, rounds, 'liga', {}, selection).pages[0][0].center, '×');
  assert.equal(window.PlacarTvRoundRules.tvRoundView(catalog, rounds, 'liga', {}, 0, selection).pages[0][0].homeScore, null);
  assert.equal(window.PlacarSportvRoundRules.sportvRoundView(catalog, rounds, 'liga', {}, 0, [], selection).cards[0].score, null);
});

test('artilharia só aceita a resposta da edição solicitada se ela ainda estiver selecionada', async () => {
  const selected = { ...competition, externalIds: { sofascore: '17' } };
  const calls = [];
  const request = async (kind, id, query, seasonId) => {
    calls.push([kind, id, seasonId]);
    return { seasonId: '111', goals: [{ name: 'Carlos', goals: 7 }] };
  };
  const data = await R.fetchScorers(selected, () => selected, request);
  assert.equal(data.goals[0].goals, 7);
  assert.deepEqual(calls, [['scorers', '17', '111']]);
  const changed = { ...selected, sofaSeason: { ...selected.sofaSeason, id: '222' } };
  await assert.rejects(R.fetchScorers(selected, () => changed, request), /edição/i);
  await assert.rejects(R.fetchScorers(selected, () => ({ ...selected, id: 'outra' }), request), /edição/i);
  await assert.rejects(R.fetchScorers(selected, () => selected, async () => ({ seasonId: '222', goals: [] })), /edição/i);
});

test('o destaque da transmissão distingue dois encontros dos mesmos times pelo evento do link', () => {
  const teams = [...catalog.teams, { id: 'b', name: 'Brancos', externalIds: { sofascore: '13' } }];
  const game = { teams: { home: { catalogTeamId: 'a' }, away: { catalogTeamId: 'b' } }, sofascore: { url: 'https://www.sofascore.com/football/match/azuis-brancos/abc#id:94' } };
  const select = round => ({ tournamentId: '17', seasonId: '111', round, stage: '' });
  const view = round => window.PlacarGeoRoundRules.geoRoundView({ ...catalog, teams }, state().visual.liveRounds, 'liga', game, select(round)).pages[0][0];
  assert.equal(view(1).live, null);
  assert.ok(view(4).live);
});
