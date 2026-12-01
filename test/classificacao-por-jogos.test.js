'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/js/standings.js'), 'utf8'), { window });
const S = window.PlacarStandings;
const catalog = { teams: ['a', 'b', 'c', 'd'].map(id => ({ id, name: id.toUpperCase() })) };
const game = (id, homeId, awayId, round, status = 'finished', extra = {}) => ({
  id, homeId, awayId, round, status, groupId: 'main', source: 'manual', startAt: 0,
  eventId: '', homeScore: status === 'finished' ? 2 : null, awayScore: status === 'finished' ? 1 : null, ...extra
});
const league = (matches, extra = {}) => ({
  id: 'liga', name: 'Liga', tableMode: 'matches', participantIds: ['a', 'b', 'c', 'd'],
  format: { groups: [], points: { win: 2, draw: 1 } },
  standings: { main: [{ teamId: 'a', w: 10, d: 0, l: 0, gf: 30, ga: 0 }] }, matches, ...extra
});
const row = (competition, id, round, groupId = 'main') => S.standingsTable(competition, catalog, groupId, round).find(item => item.teamId === id);
const close = (competition, games, groupId = 'main') => S.closeRound({ ...competition, round: { games } }, groupId);
const plain = value => JSON.parse(JSON.stringify(value));

test('somente encerrados alimentam a base e os pontos configurados; manual retém seus números', () => {
  const competition = league([game('ida', 'a', 'b', 1), game('volta', 'b', 'a', 2, 'pending'), game('adiado', 'c', 'd', 1, 'notPlayed')]);
  assert.deepEqual(['p', 'j', 'w', 'gf', 'ga', 'sg'].map(key => row(competition, 'a')[key]), [2, 1, 1, 2, 1, 1]);
  assert.equal(row(competition, 'd').j, 0);
  assert.equal(row({ ...competition, tableMode: undefined }, 'a').p, 20);
  const projected = S.liveRound(competition, [game('digitado', 'a', 'b', 1), game('outro', 'b', 'a', 2)], null, '', null, [], { enabled: true });
  assert.deepEqual(plain(projected.games.map(item => item.id)), ['outro']);
  assert.equal(row(competition, 'a', projected).j, 2);
  assert.equal(row(competition, 'a', { games: competition.matches }).j, 1);
  assert.equal(row(competition, 'a').j, 1);
});

test('pendente passa a encerrado com o mesmo ID; o fechamento repetido preserva o resultado já lançado', () => {
  const competition = league([game('volta', 'b', 'a', 12, 'pending')]);
  const live = game('digitado', 'b', 'a', 12);
  const ended = close(competition, [live]);
  assert.equal(ended.matches.length, 1);
  assert.deepEqual([ended.matches[0].id, ended.matches[0].status, ended.matches[0].homeScore], ['volta', 'finished', 2]);
  assert.equal(ended.round.games.length, 0);
  assert.deepEqual(plain(ended.standings), competition.standings);
  assert.deepEqual(plain(close(ended, [{ ...live, homeScore: 5 }]).matches), plain(ended.matches));
  assert.equal(competition.matches[0].status, 'pending');
});

test('mesmo mando em duas rodadas exige rodada, data ou evento; jogos de volta são distintos', () => {
  const competition = league([game('primeiro', 'a', 'b', 1), game('segundo', 'a', 'b', 8, 'pending', { startAt: 1725120000 }), game('terceiro', 'b', 'a', 4, 'pending')]);
  const unknown = game('dig', 'a', 'b', 0);
  assert.equal(S.liveRound(competition, [unknown], null).games.length, 0);
  assert.equal(close(competition, [unknown]).round.games.length, 1);
  const exactRound = { ...unknown, round: 8, homeScore: 4 };
  assert.equal(close(competition, [exactRound]).matches[1].homeScore, 4);
  const dated = { ...unknown, startAt: 1725123600 };
  const knownDates = league([{ ...competition.matches[0], startAt: 1724000000 }, ...competition.matches.slice(1)]);
  assert.equal(close(knownDates, [dated]).matches[1].status, 'finished');
  assert.equal(close(competition, [{ ...unknown, homeId: 'b', awayId: 'a' }]).matches[2].status, 'finished');
});

test('rodada automática acomoda jogos novos e conflitos explícitos ou limite mantêm a rodada aberta', () => {
  const competition = league([game('fora', 'a', 'b', 1, 'finished', { groupId: 'g2' })]);
  assert.equal(close(competition, [game('j1', 'a', 'c', 1)]).round.games.length, 1);
  const closed = close(competition, [game('j1', 'a', 'c', 0), game('j2', 'a', 'd', 0)]);
  assert.deepEqual(plain(closed.matches.map(item => item.round)), [1, 2, 3]);
  assert.equal(closed.round.games.length, 0);
  const full = league(Array.from({ length: 1000 }, (_, i) => game('g' + i, 'a', 'b', i + 1)));
  const rejected = close(full, [game('extra', 'c', 'd', 1)]);
  assert.equal(rejected.matches.length, 1000);
  assert.equal(rejected.round.games.length, 1);
});

test('transmissão identifica o evento do feed e une as três fontes mesmo com várias rodadas de mesmo mando', () => {
  const competition = league([game('anterior', 'a', 'b', 2), game('atual', 'a', 'b', 8, 'pending')]);
  const broadcast = { id: 'transmissao', match: { catalogCompetitionId: 'liga', period: 'FINISHED', scoreHome: 3, scoreAway: 0 },
    teams: { home: { catalogTeamId: 'a' }, away: { catalogTeamId: 'b' } }, sofascore: { url: 'https://www.sofascore.com/teste/44#id:12345' } };
  const fed = game('sofa_12345', 'a', 'b', 8, 'finished', { eventId: '12345' });
  const feed = { round: 8, games: [fed] };
  const typed = [game('digitado', 'a', 'b', 8), game('proximo', 'c', 'd', 8, 'pending')];
  const round = S.liveRound(competition, typed, broadcast, '', feed, [], { enabled: true }, true);
  assert.deepEqual(plain(round.closedTypedIds), ['digitado']);
  assert.equal(round.ambiguous, false);
  const ended = close(competition, round.games);
  assert.deepEqual(plain(ended.matches.map(item => [item.id, item.homeScore, item.eventId])), [['anterior', 2, ''], ['atual', 3, '12345']]);
  assert.deepEqual(plain(ended.round.games.map(item => item.id)), ['proximo']);
  assert.equal(S.liveRound(ended, [], broadcast, '', feed).games.length, 0);
});

test('grupos usam seus times e resultados, inclusive com a tabela manual vazia', () => {
  const competition = league([game('g1', 'a', 'b', 1, 'finished', { groupId: 'ga' }), game('g2', 'c', 'd', 1, 'pending', { groupId: 'gb' })],
    { format: { groups: [{ id: 'ga' }, { id: 'gb' }] }, standings: {} });
  assert.deepEqual(plain(S.rowsFromMatches(competition, 'ga').map(item => item.teamId)), ['a', 'b']);
  assert.equal(row(competition, 'a', null, 'ga').p, 3);
  assert.equal(row(competition, 'd', null, 'gb').j, 0);
  assert.equal(row(competition, 'a', null, 'gb'), undefined);
});

test('Fechar rodada aceita duas partidas na mesma vaga, por evento, rodada ou data, com marcador antigo ou novo', () => {
  const broadcast = (eventId, round, startAt) => ({
    id: 'game_1', match: { catalogCompetitionId: 'liga', period: 'FINISHED', round, startAt, scoreHome: 1, scoreAway: 0 },
    teams: { home: { catalogTeamId: 'a' }, away: { catalogTeamId: 'b' } }, sofascore: { url: eventId ? 'https://www.sofascore.com/teste#id:' + eventId : '' }
  });
  const closing = (competition, active, marker = '') => S.liveRound(competition, [], active, marker, null, [], null, true).games;
  for (const [first, second] of [
    [broadcast('1111', '', 0), broadcast('2222', '', 0)],
    [broadcast('', 'Rodada 1', 0), broadcast('', '2ª rodada', 0)],
    [broadcast('', '', 1725120000), broadcast('', '', 1725380000)]
  ]) {
    const competition = league([]);
    const initial = closing(competition, first);
    const saved = close(competition, initial);
    const firstId = saved.matches[0].id;
    assert.match(firstId, /^[a-z0-9_-]{1,80}$/);
    assert.notEqual(firstId, 'game_1');
    for (const legacy of [false, true]) {
      const history = legacy ? { ...saved, matches: [{ ...saved.matches[0], id: 'game_1' }] } : saved;
      const marker = legacy ? 'game_1' : firstId;
      assert.equal(closing(history, first, marker).length, 0);
      const next = closing(history, second, marker);
      assert.equal(next.length, 1, 'o marcador da vaga deve deixar entrar o segundo jogo');
      const ended = close(history, next);
      assert.equal(ended.round.games.length, 0);
      assert.equal(ended.matches.length, 2);
      const secondId = ended.matches[1].id;
      assert.notEqual(firstId, secondId);
      assert.equal(closing(ended, second, secondId).length, 0);
      assert.equal(row(ended, 'a').j, 2);
    }
  }
});
