'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeCatalog, normalizeLiveRounds, competitionFeedTargets, applyStandingsFeed } = require('../server');

const teams = ['a', 'b', 'c', 'd'].map(id => ({ id, name: id }));
const game = (id, round, homeId, awayId, status = 'finished') => ({
  id, round, groupId: 'main', homeId, awayId, startAt: 1796252400, status,
  homeScore: status === 'finished' ? 0 : null, awayScore: status === 'finished' ? 2 : null,
  source: 'manual', eventId: ''
});
function catalog(matches, tableMode = 'matches') {
  return normalizeCatalog({ teams, competitions: [{ id: 'liga', name: 'Liga', externalIds: { sofascore: '325' },
    participantIds: teams.map(t => t.id), matches, tableMode }] });
}
test('a rodada opcional do jogo digitado ao vivo sobrevive à gravação', () => {
  const games = [game('ida', 1, 'a', 'b'), game('volta', 7, 'b', 'a'), game('antigo', undefined, 'c', 'd')];
  const rows = normalizeLiveRounds({ liga: { games } }).liga.games;
  assert.deepEqual(rows.map(g => g.round), [1,7,undefined]);
});
test('jogos encerrados, futuros e não realizados continuam no Banco depois da normalização', () => {
  const games = [game('g1',1,'a','b'),game('g2',1,'c','d','pending'),game('g3',2,'b','a','notPlayed')];
  const saved = normalizeCatalog(JSON.parse(JSON.stringify(catalog(games)))).competitions[0];
  assert.equal(saved.tableMode, 'matches');
  assert.deepEqual(saved.matches, games);
  assert.equal(catalog([{...games[0],startAt:Number.MAX_SAFE_INTEGER}]).competitions[0].matches[0].startAt, 0);
});
test('servidor rejeita rodada inválida, time repetido, time inexistente e resultado incompleto', () => {
  const first = game('g1',1,'a','b');
  const bad = [game('g2',1,'c','a'),game('g3',2,'a','a'),game('g4',2,'d','x'),
    game('g5',0,'a','b'),{...game('g6',2,'b','a'),awayScore:null}];
  assert.deepEqual(catalog([first,...bad]).competitions[0].matches,[first]);
});
test('um clube não joga em dois grupos na mesma rodada', () => {
  const c = catalog([]).competitions[0];
  c.format.groups = [{id:'a',name:'A'},{id:'b',name:'B'}];
  c.matches = [{...game('primeiro',3,'a','b'),groupId:'a'},{...game('duplicado',3,'c','a'),groupId:'b'}];
  assert.deepEqual(normalizeCatalog({teams,competitions:[c]}).competitions[0].matches.map(m=>m.id),['primeiro']);
});
test('cálculo por jogos preserva a tabela digitada mesmo quando chegam dados oficiais antigos', () => {
  const state = { catalog:catalog([]),visual:{liveRounds:{liga:{official:{enabled:true}}}} };
  assert.equal(competitionFeedTargets(state).some(t => t.wantStandings), false);
  assert.equal(applyStandingsFeed({match:{catalogCompetitionId:'liga'}},{standingsFeed:{tournamentId:'325',rows:[]}},state), false);
  assert.equal(catalog([], 'outro').competitions[0].tableMode, 'manual');
});
