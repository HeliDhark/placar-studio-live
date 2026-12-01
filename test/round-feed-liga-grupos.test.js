'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { applyRoundFeed } = require('../server');
const fs = require('node:fs');
const vm = require('node:vm');
const window = {};
vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/standings'), 'utf8'), { window });
const standings = window.PlacarStandings;

const fixture = (groupId, round, homeId, awayId, eventId = '') =>
  ({ id: [groupId, round, homeId].join('-'), groupId, round, homeId, awayId, eventId, status: 'pending' });

function read(matches, round = 2) {
  const competition = { id: 'liga', tableMode: 'matches', externalIds: { sofascore: '100' }, standings: {},
    format: { groups: [{ id: 'a' }, { id: 'b' }] }, matches };
  const catalog = { competitions: [competition], teams: ['red', 'blue', 'green', 'white'].map(id => ({ id, name: id })) };
  const state = { catalog, visual: { liveRounds: {} } };
  const feed = { tournamentId: '100', round, games: [{ eventId: '701', homeName: 'red', awayName: 'blue', homeScore: 3, awayScore: 1, status: 'finished' }] };
  assert.equal(applyRoundFeed({ match: { catalogCompetitionId: 'liga' } }, { roundFeed: feed }, state), true);
  const saved = state.visual.liveRounds.liga.feed;
  const live = standings.liveRound(competition, [], null, '', saved);
  return { game: saved.games[0], live, competition };
}

test('ligação por evento ou por rodada e mando tem prioridade sobre a participação em dois grupos', () => {
  const matches = [fixture('a', 1, 'red', 'blue'), fixture('b', 2, 'red', 'blue')];
  assert.equal(read(matches).game.groupId, 'b');
  assert.equal(read([{ ...matches[0], eventId: '701' }, matches[1]]).game.groupId, 'a');
  assert.equal(read([fixture('a', 1, 'blue', 'red'), matches[1]]).game.groupId, 'b');
});

test('time conhecido somente por outras partidas do grupo entra na projeção e no fechamento do grupo correto', () => {
  const { game, live, competition } = read([fixture('b', 1, 'red', 'green'), fixture('b', 1, 'blue', 'white')]);
  assert.equal(game.groupId, 'b');
  assert.equal(game.unknown, false);
  assert.equal(live.games.length, 1);
  const closed = standings.closeRound({ ...competition, round: live }, 'b');
  assert.equal(closed.matches.find(item => item.eventId === '701')?.groupId, 'b');
});

test('grupo indefinido mantém jogo disponível no feed sem lançá-lo na classificação', () => {
  for (const matches of [[], [fixture('a', 1, 'red', 'blue'), fixture('b', 3, 'red', 'blue')]]) {
    const { game, live } = read(matches);
    assert.deepEqual([game.homeId, game.awayId], ['red', 'blue']);
    assert.equal(game.unknown, true);
    assert.equal(live.games.length, 0);
  }
});
