'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateMatch, generateSchedule, mergeMatchDraft } = require('../public/js/catalog-matches');

const ids = ['a', 'b', 'c', 'd', 'e'];
const match = { id: 'm1', round: 1, groupId: 'main', homeId: 'a', awayId: 'b', status: 'finished', homeScore: 0, awayScore: 1, startAt: 0 };
const validate = (changes, matches = []) => validateMatch({ ...match, ...changes }, matches, ids, ['main', 'g2']);

test('registro por edição preserva resultado manual e atualiza um agendado sem repetir o jogo', () => {
  const { registerCalendar } = require('../public/js/catalog-matches');
  const feed = require('../public/js/round-feed');
  const season = { id: '100', tournamentId: '20' };
  const teams = ['a','b'].map(id => ({ id, name: id }));
  const event = { eventId: '91', round: 1, homeName: 'a', awayName: 'b', status: 'finished', homeScore: 3, awayScore: 1, startAt: 0 };
  const run = (matches, events = [event], seasonId = '100') => registerCalendar(matches, { games: events, tournamentId: '20', seasonId }, season, { teams }, { participantIds: ['a','b'] }, feed);
  const first = run([{ ...match, source:'manual', eventId:'' }]);
  assert.equal(first.matches[0].homeScore, 0);
  assert.equal(first.matches[0].eventId, '91');
  assert.deepEqual(run(first.matches).matches, first.matches);
  const pending = run([{ ...match, status:'pending', source:'manual', homeScore:null, awayScore:null }]);
  assert.equal(pending.matches[0].homeScore, 3);
  assert.equal(run(pending.matches,[{...event,homeScore:4}]).matches[0].homeScore,4);
  assert.equal(run([], [{...event, homeName:'Outro'}]).matches.length,0);
  assert.throws(()=>run([], [event], '99'), /edição/);
  assert.throws(()=>run([{...first.matches[0],seasonId:'99'}]), /outra edição/);
});

test('editor de jogos valida participantes, rodada, grupo, data e placar antes de aplicar', () => {
  assert.doesNotThrow(() => validate({}, [match]));
  assert.doesNotThrow(() => validate({ startAt: 253402300799 }));
  assert.throws(() => validate({ startAt: 253402300800 }), /data/i);
  for (const changes of [{ homeId: 'z' }, { homeId: 'b' }, { round: 0 }, { round: 1001 }, { round: 1.5 }, { groupId: 'x' }, { status: 'bad' }, { startAt: NaN }, { homeScore: '' }, { homeScore: null }, { homeScore: -1 }, { awayScore: 100 }, { awayScore: 1.5 }]) {
    assert.throws(() => validate(changes), Error, JSON.stringify(changes));
  }
  for (const status of ['pending', 'notPlayed']) assert.doesNotThrow(() => validate({ status, homeScore: null, awayScore: null }));
  assert.throws(() => validate({ id: 'other', homeId: 'b', awayId: 'c' }, [match]), /rodada/i);
  assert.doesNotThrow(() => validate({ id: 'other', round: 2 }, [match]));
  assert.throws(() => validate({ id: 'other', groupId: 'g2' }, [match]), /rodada/i);
});

test('salvar mescla partidas independentes, adota alterações externas e bloqueia alteração concorrente do mesmo jogo', () => {
  const base = { matches: [match], tableMode: 'manual' };
  const extra = { ...match, id: 'segundo', round: 2 };
  const changed = { ...match, homeScore: 3 };
  const server = { matches: [match, extra], tableMode: 'matches' };
  assert.deepEqual(mergeMatchDraft(base, base, server), server);
  assert.deepEqual(mergeMatchDraft(base, { ...base, matches: [changed] }, server), { ...server, matches: [changed, extra] });
  assert.deepEqual(mergeMatchDraft(base, { ...base, matches: [] }, server), { ...server, matches: [extra] });
  assert.throws(() => mergeMatchDraft(base, { ...base, matches: [changed] }, { ...base, matches: [] }), /outro painel/i);
  assert.throws(() => mergeMatchDraft(base, { ...base, matches: [] }, { ...base, matches: [changed] }), /outro painel/i);
  assert.equal(base.matches[0].homeScore, 0);
});

test('gerador de turno e returno cobre pares uma vez por turno, inverte o mando e intercala folgas', () => {
  for (const teams of [ids, ids.slice(1)]) {
    let counter = 0;
    const games = generateSchedule(teams, 'g2', true, () => String(++counter), []);
    const half = games.length / 2;
    assert.equal(half, teams.length * (teams.length - 1) / 2);
    assert.equal(new Set(games.slice(0, half).map(game => [game.homeId, game.awayId].sort().join('|'))).size, half);
    games.forEach(game => validateMatch(game, games, teams, ['g2']));
    assert.equal(new Set(games.map(game => game.id)).size, games.length);
    for (let i = 0; i < half; i++) {
      assert.equal(games[i + half].homeId, games[i].awayId);
      assert.equal(games[i + half].awayId, games[i].homeId);
      assert.ok(games[i + half].round > games[i].round);
    }
    assert.equal(generateSchedule(teams, 'g2', false, () => String(++counter), [{ ...match, homeId: 'x', awayId: 'y' }]).length, half);
    assert.throws(() => generateSchedule(teams, 'main', false, () => 'id', [match]), /já tem/i);
    assert.deepEqual(match.homeScore, 0);
  }
  assert.throws(() => generateSchedule(['a'], 'main', false, () => 'id', []), /dois/i);
  assert.throws(() => generateSchedule(Array.from({ length: 50 }, (_, i) => String(i)), 'main', false, () => 'id', []), /1.000/);
});
