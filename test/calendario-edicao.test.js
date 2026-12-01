'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeCatalog, normalizeLiveRounds, dropForeignFeeds, applyCompetitionFeed, applyCupFeed,
  competitionFeedTargets, competitionRefreshAt } = require('../server');

const binding = (id, autoUpdate = true) => ({ id, tournamentId: '325', name: 'Edição ' + id, autoUpdate });
const make = (...seasons) => ({ catalog: normalizeCatalog({ competitions: seasons.map((s, i) =>
  ({ id: 'liga' + i, name: 'Campeonato', externalIds: { sofascore: '325' }, sofaSeason: s })) }), visual: { liveRounds: {} } });
const fixture = (eventId, status) => ({ eventId, round: 3, stage: '', homeExternalId: '11', awayExternalId: '22',
  homeName: 'Azul', awayName: 'Vermelho', homeScore: status === 'finished' ? 0 : null,
  awayScore: status === 'finished' ? 0 : null, status, startAt: 1800000000 });
const payload = (id, competitionId = 'liga0', games = [fixture('6', 'finished'), fixture('9', 'pending')]) =>
  ({ competitionId, calendar: { tournamentId: '325', seasonId: id, games } });

test('edição escolhida e calendário atravessam normalização e reinício, inclusive com automático desligado', () => {
  const s = make(binding('100', false), binding('200'));
  assert.deepEqual(s.catalog.competitions[0].sofaSeason, binding('100', false));
  const active = () => competitionFeedTargets(s).map(t => [t.competitionId, t.seasonId, t.wantCalendar]);
  assert.deepEqual(active(), [['liga1','200',true]]);
  competitionRefreshAt.set('liga0', Date.now());
  try {
    assert.deepEqual(active(), [['liga0','100',true], ['liga1','200',true]]);
    assert.equal(competitionFeedTargets(s)[0].wantRound, false);
  } finally { competitionRefreshAt.delete('liga0'); }
  assert.equal(applyCompetitionFeed(payload('100'), s), true);
  const [done, next] = normalizeLiveRounds(JSON.parse(JSON.stringify(s.visual.liveRounds))).liga0.calendar.games;
  assert.deepEqual([done.homeScore, next.homeScore, next.status], [0, null, 'pending']);
  assert.deepEqual(active(), [['liga1','200',true]]);
});

test('um retorno de edição antiga, clube duplicado no torneio ou carga parcial não troca o calendário', () => {
  const s = make(binding('100'), binding('200'));
  assert.ok(applyCompetitionFeed(payload('100'), s));
  assert.ok(applyCompetitionFeed(payload('200','liga1'), s));
  assert.equal(applyCompetitionFeed(payload('200','liga0'), s), false);
  assert.equal(applyCompetitionFeed(payload('100','liga0',[fixture('6','finished'),{}]), s), false);
  assert.equal(applyCompetitionFeed({ competitionId: 'liga0', roundFeed: { tournamentId:'325',seasonId:'200',round:1,games:[] } },s), false);
  assert.equal(applyCupFeed({competitionId:'liga0',tournamentId:'325',seasonId:'200',cup:{phases:[]}},s), false);
  assert.equal(applyCompetitionFeed({competitionId:'liga0', calendarError:{tournamentId:'325',seasonId:'100',message:'Falha de leitura'}},s), true);
  assert.deepEqual(s.visual.liveRounds.liga0.calendar.games.map(g=>g.eventId), ['6','9']);
  assert.equal(s.visual.liveRounds.liga0.calendar.error,'Falha de leitura');
  s.catalog.competitions[0].sofaSeason=binding('300');
  dropForeignFeeds(s.visual.liveRounds,s.catalog.competitions);
  assert.equal(s.visual.liveRounds.liga0.calendar,undefined);
  assert.equal(s.visual.liveRounds.liga1.calendar.seasonId,'200');
});

test('dados anteriores sem edição conservam o comportamento antigo', () => {
  const s=make(undefined, {...binding('100'), tournamentId:'17'});
  assert.ok(s.catalog.competitions.every(c=>!c.sofaSeason));
  assert.deepEqual(competitionFeedTargets(s),[]);
  assert.equal(applyCompetitionFeed(payload('100'),s),false);
});

test('respostas em trânsito depois de desvincular uma edição não alteram rodada, tabela ou copa', () => {
  const s = make(binding('100'));
  s.visual.liveRounds.liga0 = { official: { enabled: true }, cup: { enabled: true } };
  const address = { competitionId: 'liga0', tournamentId: '325', seasonId: '100', pinnedSeason: true };
  delete s.catalog.competitions[0].sofaSeason;
  const before = JSON.stringify(s);
  assert.equal(applyCompetitionFeed({ ...address, roundFeed: { ...address, games: [], round: 2 },
    standingsFeed: { ...address, rows: [] } }, s), false);
  assert.equal(applyCupFeed({ ...address, cup: { phases: [] } }, s), false);
  assert.equal(JSON.stringify(s), before);
});

test('o automático ao reabrir consulta somente as edições vencidas e habilitadas', () => {
  const s = make(binding('100'), binding('200', false));
  assert.ok(applyCompetitionFeed(payload('100'), s));
  assert.ok(applyCompetitionFeed(payload('200', 'liga1'), s));
  const restored = JSON.parse(JSON.stringify(s));
  restored.catalog = normalizeCatalog(restored.catalog);
  restored.visual.liveRounds = normalizeLiveRounds(restored.visual.liveRounds, restored.catalog.competitions);
  const savedAt = restored.visual.liveRounds.liga0.calendar.updatedAt;
  assert.deepEqual(competitionFeedTargets(restored, savedAt + 14 * 60000), []);
  const due = competitionFeedTargets(restored, savedAt + 15 * 60000);
  assert.deepEqual(due.map(target => [target.competitionId, target.tournamentId, target.seasonId, target.wantCalendar]),
    [['liga0', '325', '100', true]]);
});

test('registro automático persiste por edição e reconcilia calendário e rodada com exibição desligada', () => {
  for (const enabled of [false, true]) {
    const season = { ...binding('100'), ...(enabled ? {recordMatches: true} : {}) };
    const s = make(season);
    assert.deepEqual(s.catalog.competitions[0].sofaSeason, season);
    s.catalog.teams = ['Azul','Vermelho'].map((name,i) => ({id:'t'+i, name, externalIds:{sofascore:String(11*(i+1))}}));
    const competition = s.catalog.competitions[0];
    competition.participantIds = ['t0','t1'];
    const event = fixture('6','pending');
    s.visual.liveRounds.liga0 = { feed:{ enabled:false } };
    assert.ok(applyCompetitionFeed(payload('100','liga0',[event]),s));
    assert.equal(competition.matches.length, enabled ? 1 : 0);
    const feed = {competitionId:'liga0', roundFeed:{tournamentId:'325',seasonId:'100',round:3,games:[fixture('6','finished')]}};
    applyCompetitionFeed(feed,s);
    applyCompetitionFeed(feed,s);
    assert.equal(s.visual.liveRounds.liga0.feed.enabled,false);
    assert.equal(competition.matches.length,enabled ? 1 : 0);
    if (enabled) {
      assert.equal(competition.matches[0].status,'finished');
      assert.equal(competition.matches[0].homeScore,0);
      assert.equal(applyCompetitionFeed(payload('200'),s),false);
    }
  }
});
