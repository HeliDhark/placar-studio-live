'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// A aba e o servidor são simulados. Nenhuma consulta chega ao navegador ou ao placar em uso.
process.env.PLACAR_SERVER_URL = 'http://127.0.0.1:0';
const { readCompetition, runImportJob, dueCompetition } = require('../windows-feeder/manager');
const target = { competitionId: 'copa', tournamentId: '15', seasonId: '100', pinnedSeason: true, wantCalendar: true };
const base = '/api/v1/unique-tournament/15/season/100';
const prefix = '/api/v1/unique-tournament/15';
const event = (id, type = 'finished') => ({
  id, tournament: { uniqueTournament: { id: 15 } }, season: { id: 100 }, roundInfo: { round: 2, name: 'Semifinal' },
  homeTeam: { id: 11, name: 'Clube Azul' }, awayTeam: { id: 22, name: 'Clube Branco' },
  homeScore: type === 'finished' ? { current: 4, penalties: 3 } : {}, awayScore: type === 'finished' ? { current: 2, penalties: 2 } : {},
  status: { type }, startTimestamp: 1800000000 + id
});
const page = (events, hasNextPage = false) => ({ events, hasNextPage });

function setup(t, routes) {
  const paths = [];
  const posts = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'http://127.0.0.1:0');
    posts.push({ path: parsed.pathname, ...JSON.parse(options.body) });
    return { ok: true, text: async () => '{"ok":true,"applied":true}' };
  });
  t.mock.method(fs, 'existsSync', () => false);
  t.mock.method(fs, 'appendFileSync', () => {});
  const client = { async call(method, { expression }) {
    assert.equal(method, 'Runtime.evaluate');
    const value = await vm.runInNewContext(expression, { fetch: async url => {
      const path = new URL(url, 'https://www.sofascore.com').pathname;
      paths.push(path);
      const answer = routes[path];
      return { ok: Boolean(answer), status: answer ? 200 : 403, json: async () => answer, text: async () => '' };
    } });
    return { result: { value } };
  } };
  return { paths, posts, client };
}

test('calendário da edição traz passado e futuro paginados, placar sem pênaltis e um registro por evento', async t => {
  const { client, posts, paths } = setup(t, {
    [base + '/events/last/0']: page([event(2), event(3, 'canceled')], true),
    [base + '/events/last/1']: page([{ ...event(1), slug: 'azul-branco', customId: 'aBc' }, event(2)]),
    [base + '/events/next/0']: page([event(2), { ...event(4, 'inprogress'), homeScore: {current: 0}, awayScore: {current: 0} }], true),
    [base + '/events/next/1']: page([{ ...event(5, 'postponed'), startTimestamp:null }, { ...event(6, 'notstarted'), startTimestamp:0 }])
  });
  await readCompetition(client, target);
  assert.equal(posts.length, 1);
  const { path, competitionId, pinnedSeason, calendar } = posts[0];
  assert.deepEqual([path, competitionId, calendar.tournamentId, calendar.seasonId], ['/api/windows-feeder/competition-feed', 'copa', '15', '100']);
  assert.equal(calendar.games.length, 6);
  assert.equal(pinnedSeason, true);
  const games = Object.fromEntries(calendar.games.map(game => [game.eventId, game]));
  assert.deepEqual(games['1'], { eventId:'1', eventPath:'azul-branco/aBc', round:2, stage:'Semifinal', homeName:'Clube Azul', awayName:'Clube Branco',
    homeExternalId:'11', awayExternalId:'22', homeScore:1, awayScore:0, status:'finished', startAt:1800000001 });
  assert.deepEqual([games['3'].status, games['4'].status, games['5'].status, games['6'].status, games['6'].homeScore], ['cancelled','live','postponed','pending',null]);
  assert.deepEqual([games['5'].startAt, games['6'].startAt], [0, 0]);
  assert.equal(paths.length, 4);
});

for (const [label, badPage] of Object.entries({
  'sem resposta': null,
  'lista truncada': {events: []},
  'torneio diferente': page([{...event(2), tournament: { uniqueTournament: { id: 99 } }}]),
  'temporada diferente': page([{...event(2), season: { id: 101 }}]),
  'sem identificação de edição': page([{...event(2), season: null}]),
  'sem identificação do time': page([{...event(2), homeTeam: {name:'Azul'}}]),
  'resultado incompleto': page([{...event(2), awayScore: {}}]),
  'próxima página anunciada mas vazia': page([]),
  'página repetida que promete mais jogos': page([event(1)], true)
})) {
  test('calendário descarta carga parcial em caso de ' + label, async t => {
    const { client, posts } = setup(t, {
      [base + '/events/last/0']: page([event(1)], true), [base + '/events/last/1']: badPage,
      [base + '/events/next/0']: page([])
    });
    await readCompetition(client, target);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].calendar, undefined);
    const error = posts[0].calendarError;
    assert.deepEqual([posts[0].competitionId, error.tournamentId, error.seasonId], ['copa','15','100']);
    assert.ok(error.message);
    if (label === 'sem resposta') assert.match(error.message, /HTTP 403/);
  });
}

test('edição com calendário publicado vazio retorna lista vazia', async t => {
  const { client, posts } = setup(t, {[base + '/events/last/0']: page([]), [base + '/events/next/0']: page([])});
  await readCompetition(client,target);
  assert.deepEqual(posts[0]?.calendar?.games, []);
});

test('rodada fixada rejeita evento alheio, tabela mantém a identidade e chave nunca consulta edição automática', async t => {
  const { client, posts, paths } = setup(t, {
    [base + '/rounds']: {currentRound: {round: 2}},
    [base + '/events/round/2']: page([{ ...event(1), season: { id: 101 } }]),
    [base + '/standings/total']: {standings: [{rows:[{position:1,team:{id:11,name:'Azul'}}]}]}
  });
  await readCompetition(client, {...target, wantCalendar:false, wantRound:true, wantCup:true, wantStandings:true});
  assert.ok(paths.every(path => path.startsWith(base + '/')), paths.join(', '));
  assert.equal(posts.length, 1);
  assert.ok(!posts[0].roundFeed);
  assert.deepEqual([posts[0].competitionId, posts[0].seasonId, posts[0].standingsFeed.seasonId], ['copa','100','100']);
});

test('rodada e copa indisponíveis na edição fixada não fazem o leitor buscar a edição atual', async t => {
  const { client, paths } = setup(t, { [prefix + '/seasons']: { seasons: [{id: 200}] } });
  await readCompetition(client, {...target,wantCalendar:false,wantRound:true,wantCup:true});
  assert.ok(paths.length > 0 && paths.every(path => path.startsWith(base + '/')), paths.join(', '));
});

const tree = name => ({cupTrees:[{ name, rounds:[{order:1, type:1, description:'Final', blocks:[{order:1,events:[],participants:[]}]}] }]});
test('mesmo torneio com duas edições manda cada chave com a competição e temporada certas', async t => {
  const { client, posts } = setup(t, {[base + '/cuptrees']:tree('Anterior'), [prefix + '/season/200/cuptrees']:tree('Atual')});
  await readCompetition(client, {...target,wantCalendar:false,wantCup:true});
  await readCompetition(client, {...target,competitionId:'copa-b',seasonId:'200',wantCalendar:false,wantCup:true});
  assert.deepEqual(posts.map(p => [p.path,p.competitionId,p.seasonId,p.cup.name]), [
    ['/api/windows-feeder/cup-feed','copa','100','Anterior'], ['/api/windows-feeder/cup-feed','copa-b','200','Atual']
  ]);
  assert.ok(posts.every(p => p.pinnedSeason === true));
});

test('chave de edição fixada recusa detalhe de um jogo de outra edição', async t => {
  const cup = tree('Anterior');
  cup.cupTrees[0].rounds[0].blocks[0].events = [200];
  const { client, posts } = setup(t,{[base + '/cuptrees']:cup, '/api/v1/event/200':{event:{...event(200),season:{id:101}}}});
  await assert.rejects(() => readCompetition(client,{...target,wantCalendar:false,wantCup:true}), /edição/);
  assert.equal(posts.length, 0);
});

test('troca de edição e novo pedido manual vencem o intervalo de atualização', () => {
  assert.equal(typeof dueCompetition, 'function');
  const seen = {at:200000,refreshAt:999,tournamentId:'15',pinnedSeasonId:'100'};
  assert.equal(dueCompetition(target,seen,210000,120000), null);
  assert.deepEqual(dueCompetition({...target, seasonId:'200'},seen,210000,120000).seasonId, '200');
  assert.equal(dueCompetition({...target, refreshAt:1001},seen,210000,120000).forced, true);
});

test('trabalho seasons devolve todas as edições publicadas do torneio com IDs distintos', async t => {
  const { client, posts, paths } = setup(t, { [prefix + '/seasons']:{seasons:[
    {id:200,name:'Liga 2026'}, {id:100,name:'Liga 2025'}, {id:100,name:'Liga 2025'}]} });
  assert.equal(typeof runImportJob, 'function');
  await runImportJob({id:'j',kind:'seasons',sofascoreId:'15'}, work => work(client));
  assert.deepEqual(posts[0].data.seasons, [{id:'200',name:'Liga 2026'}, {id:'100',name:'Liga 2025'}]);
  assert.deepEqual(paths,[prefix + '/seasons']);
});

test('importações de competição, chave e artilharia respeitam edição anterior salva', async t => {
  const { client, posts, paths } = setup(t, {
    [prefix + '/seasons']:{seasons:[{id:200,name:'Liga atual'}, {id:100,name:'Liga anterior'}]},
    [prefix]:{uniqueTournament:{id:15,name:'Liga'}},
    [base + '/teams']:{teams:[{id:11,name:'Clube Azul'}]},
    '/api/v1/team/11':{team:{id:11,name:'Clube Azul'}},
    '/api/v1/team/11/players':{players:[{player:{id:123,name:'Contratação de 2026'}}]},
    [base + '/standings/total']:{standings:[]},
    [base + '/cuptrees']:tree('Copa anterior'),
    [base + '/top-players/overall']:{topPlayers:{goals:[{player:{id:3,name:'Atleta'},statistics:{goals:4}}]}}
  });
  assert.equal(typeof runImportJob, 'function');
  for (const kind of ['competition','cuptree','scorers']) {
    await runImportJob({id:kind,kind,sofascoreId:'15',seasonId:'100'}, work => work(client));
  }
  const results = posts.filter(p=>p.path.endsWith('/import-result'));
  assert.deepEqual(results.map(p => [p.id,p.ok,p.data?.seasonId]), [['competition',true,'100'],['cuptree',true,'100'],['scorers',true,'100']]);
  assert.equal(results[0].data.teams[0].externalId, '11');
  assert.deepEqual(results[0].data.teams[0].players || [], [], 'o elenco atual não substitui o da edição anterior');
  assert.equal(results[1].data.name, 'Copa anterior');
  assert.equal(results[2].data.goals[0].goals, 4);
  assert.ok(paths.every(path => !path.includes('/season/200/')));
});
