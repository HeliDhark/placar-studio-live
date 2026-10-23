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

test('rodada: jogos reconhecidos, desconhecidos sem repetição, IDs aprendidos e sem o jogo da transmissão', () => {
  const catalog = { teams: [
    { id: 'ala', name: 'Alavés', externalIds: {} },
    { id: 'mal', name: 'Málaga', externalIds: {} },
    { id: 'bar', name: 'Barcelona', externalIds: { sofascore: idOf('FC Barcelona') } },
    { id: 'rma', name: 'Real Madrid', externalIds: {} }
  ] };
  const competition = { id: 'laliga', format: { groups: [] }, standings: { main: [{ teamId: 'bar' }, { teamId: 'rma' }] } };
  const result = plain(buildRoundFeed(catalog, competition, feed(), '16421077'));
  assert.equal(result.games.length, 9, 'Alavés x Málaga é o jogo da transmissão');
  const classico = result.games.find(game => game.homeAbbr === 'BAR');
  assert.deepEqual([classico.homeId, classico.awayId, classico.unknown, classico.groupId, classico.status, classico.id], ['bar', 'rma', false, 'main', 'pending', 'sofa_16421080']);
  const unknown = result.games.find(game => game.homeAbbr === 'SEV');
  assert.equal(unknown.unknown, true);
  assert.equal(result.unknownTeams.length, 16, '8 jogos com os dois times fora do Banco');
  assert.ok(result.unknownTeams.every(team => team.externalId && team.name && team.abbr));
  assert.deepEqual(result.learnedIds, [{ teamId: 'rma', sofascore: idOf('Real Madrid') }]);
});

test('rodada com grupos: cada jogo vai para o grupo dos seus times', () => {
  const catalog = { teams: [{ id: 'bar', name: 'Barcelona', externalIds: {} }, { id: 'rma', name: 'Real Madrid', externalIds: {} }] };
  const competition = { id: 'copa', format: { groups: [{ id: 'g1', name: 'Grupo A' }, { id: 'g2', name: 'Grupo B' }] }, standings: { g1: [], g2: [{ teamId: 'bar' }, { teamId: 'rma' }] } };
  const classico = plain(buildRoundFeed(catalog, competition, feed(), '')).games.find(game => game.homeAbbr === 'BAR');
  assert.equal(classico.groupId, 'g2');
});
