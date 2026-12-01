'use strict';

// Competição sem jogo ligado: o alimentador lê a rodada atual, a tabela oficial e a chave pelo ID do torneio, a cada
// 2 min ou na hora pelo "Atualizar agora". O servidor aplica como se viesse da aba de um jogo.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { competitionFeedTargets, applyCompetitionFeed, competitionRefreshAt, normalizeCatalog } = require('../server');

function sampleState(live) {
  const catalog = normalizeCatalog({
    places: [{ id: 'eng', name: 'Inglaterra', kind: 'country' }],
    teams: [
      { id: 'ars', name: 'Arsenal', abbr: 'ARS', placeId: 'eng', externalIds: { sofascore: '42' } },
      { id: 'che', name: 'Chelsea', abbr: 'CHE', placeId: 'eng', externalIds: { sofascore: '38' } }
    ],
    competitions: [
      { id: 'pl', name: 'Premier League', placeId: 'eng', externalIds: { sofascore: '17' }, participantIds: ['ars', 'che'] },
      { id: 'sem', name: 'Sem número', placeId: 'eng', participantIds: [] }
    ]
  });
  return { catalog, visual: { liveRounds: live } };
}

test('servidor: só entram competições com número do SofaScore e alguma chave ligada (ou o botão)', () => {
  competitionRefreshAt.clear();
  let state = sampleState({});
  assert.deepEqual(competitionFeedTargets(state), [], 'nada ligado, nada lido');
  state = sampleState({ pl: { feed: { enabled: true, seasonId: '61627', games: [] }, official: { enabled: true } } });
  const [item] = competitionFeedTargets(state);
  assert.deepEqual([item.competitionId, item.tournamentId, item.seasonId, item.wantRound, item.wantStandings, item.wantCup], ['pl', '17', '61627', true, true, false]);
  // Botão "Atualizar agora" numa competição sem nada ligado: lê a rodada mesmo assim (por 1 min).
  competitionRefreshAt.set('pl', Date.now());
  const forced = competitionFeedTargets(sampleState({}));
  assert.equal(forced.length, 1);
  assert.equal(forced[0].wantRound, true);
  competitionRefreshAt.clear();
});

test('servidor: rodada e tabela de uma competição sem jogo entram pelo ID do torneio', () => {
  const state = sampleState({ pl: { games: [], closedGameId: '', closedEventIds: [], official: { enabled: true } } });
  const applied = applyCompetitionFeed({
    tournamentId: '17',
    roundFeed: { tournamentId: '17', seasonId: '61627', round: 9, games: [{ eventId: '1', status: 'pending', homeExternalId: '42', awayExternalId: '38', homeName: 'Arsenal', awayName: 'Chelsea', homeAbbr: 'ARS', awayAbbr: 'CHE', homeScore: 0, awayScore: 0, startTimestamp: 1794000000 }] },
    standingsFeed: { tournamentId: '17', seasonId: '61627', tables: 1, rows: [
      { position: 1, externalId: '38', name: 'Chelsea', abbr: 'CHE', matches: 8, wins: 6, draws: 1, losses: 1, scoresFor: 15, scoresAgainst: 5 },
      { position: 2, externalId: '42', name: 'Arsenal', abbr: 'ARS', matches: 8, wins: 5, draws: 2, losses: 1, scoresFor: 12, scoresAgainst: 6 }
    ], groups: [] }
  }, state);
  assert.equal(applied, true);
  const live = state.visual.liveRounds.pl;
  assert.equal(live.feed.round, 9, 'rodada atual');
  assert.equal(live.feed.games.length, 1);
  assert.ok(live.official.updatedAt > 0, 'tabela oficial carimbada');
  const pl = state.catalog.competitions.find(item => item.id === 'pl');
  assert.deepEqual(pl.standings.main.map(row => row.teamId), ['che', 'ars']);
});

test('alimentador: lê rodada atual (com slug de copa) e tabela pela aba e manda ao servidor', async () => {
  const posts = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => { posts.push({ path: req.url, body: JSON.parse(body || '{}') }); res.end('{"ok":true}'); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  process.env.PLACAR_SERVER_URL = `http://127.0.0.1:${server.address().port}`;
  delete require.cache[require.resolve('../windows-feeder/manager')];
  const { readCompetition } = require('../windows-feeder/manager');
  const asked = [];
  const answers = [
    [/\/rounds$/, { currentRound: { round: 5, slug: 'round-of-16' } }],
    [/\/events\/round\/5\/slug\/round-of-16$/, { events: [{ id: 9, status: { type: 'notstarted' }, homeTeam: { id: 42, name: 'Arsenal', nameCode: 'ARS' }, awayTeam: { id: 38, name: 'Chelsea', nameCode: 'CHE' }, startTimestamp: 1794000000 }] }],
    [/\/standings\/total$/, { standings: [{ rows: [{ position: 1, team: { id: 38, name: 'Chelsea', nameCode: 'CHE' }, matches: 1, wins: 1 }] }] }]
  ];
  const client = {
    call: async (method, params) => {
      const apiPath = JSON.parse(params.expression.match(/fetch\(base \+ ("[^"]+")\)/)[1]);
      asked.push(apiPath);
      const found = answers.find(([pattern]) => pattern.test(apiPath));
      return { result: { value: found ? found[1] : null } };
    }
  };
  try {
    await readCompetition(client, { competitionId: 'pl', tournamentId: '17', seasonId: '61627', wantRound: true, wantStandings: true, wantCup: false });
  } finally {
    server.close();
    delete process.env.PLACAR_SERVER_URL;
  }
  assert.ok(asked.includes('/api/v1/unique-tournament/17/season/61627/events/round/5/slug/round-of-16'), asked.join(' | '));
  const sent = posts.find(post => post.path === '/api/windows-feeder/competition-feed');
  assert.ok(sent, 'mandou ao servidor');
  assert.equal(sent.body.roundFeed.round, 5);
  assert.equal(sent.body.roundFeed.games[0].status, 'pending');
  assert.equal(sent.body.standingsFeed.rows[0].externalId, '38');
});

// Copa do Brasil (373) com um jogo da segunda divisão espanhola (54) ligado nela: ficou com a rodada e a temporada de lá,
// e a chave era pedida com a temporada errada (cuptrees vazio) para sempre.
test('servidor: dados de outro torneio não entram numa competição que tem o próprio número', () => {
  const { applyRoundFeed, applyStandingsFeed } = require('../server');
  const game = { id: 'g1', match: { catalogCompetitionId: 'pl' } };
  const foreign = { tournamentId: '54', seasonId: '97280', round: 12, games: [{ eventId: '9', status: 'finished', homeName: 'Eibar', awayName: 'Almería' }] };
  const state = sampleState({ pl: { games: [], closedGameId: '', closedEventIds: [], official: { enabled: true } } });
  assert.equal(applyRoundFeed(game, { roundFeed: foreign }, state), false);
  assert.equal(applyStandingsFeed(game, { standingsFeed: { tournamentId: '54', rows: [{ name: 'Eibar' }] } }, state), false);
  assert.equal(state.visual.liveRounds.pl.feed, undefined);
  // Sem número próprio, a competição ligada ao jogo continua aprendendo o dela.
  const learn = sampleState({ sem: { games: [], closedGameId: '', closedEventIds: [] } });
  assert.equal(applyRoundFeed({ id: 'g1', match: { catalogCompetitionId: 'sem' } }, { roundFeed: foreign }, learn), true);
  assert.equal(learn.catalog.competitions.find(item => item.id === 'sem').externalIds.sofascore, '54');
});

test('servidor: rodada de outro torneio já guardada é esvaziada e a temporada dela não é usada', () => {
  const { dropForeignFeeds, normalizeLiveRounds } = require('../server');
  competitionRefreshAt.clear();
  const live = { pl: { feed: { enabled: true, tournamentId: '54', seasonId: '97280', round: 12, games: [{ eventId: '9', homeName: 'Eibar', awayName: 'Almería', status: 'finished' }], unknownTeams: [{ name: 'Eibar' }] }, cup: { enabled: true } } };
  assert.equal(competitionFeedTargets(sampleState(live))[0].seasonId, '');
  const state = sampleState({});
  const clean = dropForeignFeeds(normalizeLiveRounds(live), state.catalog.competitions);
  assert.deepEqual([clean.pl.feed.enabled, clean.pl.feed.tournamentId, clean.pl.feed.seasonId, clean.pl.feed.games.length, clean.pl.feed.unknownTeams.length], [true, '', '', 0, 0]);
  assert.equal(clean.pl.cup.enabled, true);
  const right = dropForeignFeeds(normalizeLiveRounds({ pl: { feed: { enabled: true, tournamentId: '17', seasonId: '61627', games: [] } } }), state.catalog.competitions);
  assert.equal(right.pl.feed.seasonId, '61627');
});

test('alimentador: temporada sem dados é trocada pela atual, uma pergunta a cada 10 min', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '../windows-feeder/manager.js'), 'utf8');
  assert.match(source, /freshSeason\(client, id, feed\.seasonId\)/);
  assert.match(source, /freshSeason\(client, id, seasonId\)/);
  assert.match(source, /< 600000\) return ''/);
});
