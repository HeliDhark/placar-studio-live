'use strict';

// Tabela oficial pelo SofaScore: leitura da classificação (Entrega 2 dos alimentadores).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { extractStandingsFeed } = require('../windows-feeder/sofascore-reader');
const standings = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sofascore-standings-brasileirao.json'), 'utf8'));
const event = { tournament: { uniqueTournament: { id: 325 } }, season: { id: 87678 } };

test('classificação: linhas com posição, ID, sigla, cores e números', () => {
  const feed = extractStandingsFeed(event, standings);
  assert.deepEqual([feed.tournamentId, feed.seasonId, feed.tables, feed.rows.length], ['325', '87678', 1, 20]);
  assert.deepEqual(feed.rows[0], {
    position: 1, externalId: '5981', name: 'Flamengo', abbr: 'FLA', colors: { primary: '#ff0000', secondary: '#000000', text: '#000000' },
    matches: 31, wins: 20, draws: 7, losses: 4, scoresFor: 61, scoresAgainst: 25
  });
  assert.equal(feed.rows[19].name, 'Chapecoense');
});

test('classificação: sem torneio, sem temporada ou sem tabela não lê', () => {
  assert.equal(extractStandingsFeed({}, standings), null);
  assert.equal(extractStandingsFeed(event, { standings: [] }), null);
  assert.equal(extractStandingsFeed(event, null), null);
});
