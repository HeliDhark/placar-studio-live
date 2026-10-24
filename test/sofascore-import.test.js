'use strict';

// Importar pelo link (Parte 4): os dados crus do SofaScore viram time (com elenco e técnico) e competição (temporada,
// times e classificação).
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeTeam, normalizeCompetition, teamIdFromLink, tournamentIdFromLink } = require('../windows-feeder/sofascore-import');
const plain = value => JSON.parse(JSON.stringify(value));

const teamJson = { team: { id: 1954, name: 'Cruzeiro', nameCode: 'CRU', national: false, gender: 'M', teamColors: { primary: '#0033CC', secondary: '#0033cc', text: '#ffffff' }, country: { alpha2: 'BR', name: 'Brazil' }, manager: { id: 794590, name: 'Artur Jorge' } } };
const playersJson = { players: [
  { player: { id: 954888, name: 'Kaio Jorge', jerseyNumber: '19', shirtNumber: 19, position: 'F' } },
  { player: { id: 1, name: 'Cássio', shirtNumber: 1, position: 'G' } },
  { player: { id: 2, name: 'Sem Número', position: 'D' } }
] };

test('time: identidade, país pelo código, técnico e elenco com número e posição', () => {
  const team = plain(normalizeTeam(teamJson, playersJson));
  assert.deepEqual(team, {
    externalId: '1954', name: 'Cruzeiro', abbr: 'CRU', national: false, category: 'principal',
    colors: { primary: '#0033cc', secondary: '#0033cc', text: '#ffffff' },
    country: { code: 'BR', name: 'Brasil' },
    coach: { externalId: '794590', name: 'Artur Jorge' },
    players: [
      { externalId: '954888', name: 'Kaio Jorge', number: '19', position: 'FW' },
      { externalId: '1', name: 'Cássio', number: '1', position: 'GK' },
      { externalId: '2', name: 'Sem Número', number: '', position: 'DF' }
    ]
  });
});

test('seleção: feminino pelo gênero e sub-20 pelo nome', () => {
  assert.equal(normalizeTeam({ team: { id: 9, name: 'Brazil', national: true, gender: 'F', country: { alpha2: 'BR' } } }, {}).category, 'feminino');
  assert.equal(normalizeTeam({ team: { id: 8, name: 'Brazil U20', national: true, gender: 'M', country: { alpha2: 'BR' } } }, {}).category, 'sub-20');
  assert.equal(normalizeTeam({ team: { id: 8, name: 'Brazil U20', national: true, gender: 'M', country: { alpha2: 'BR' } } }, {}).national, true);
});

test('competição: temporada atual, times com país e classificação', () => {
  const competition = plain(normalizeCompetition(
    { uniqueTournament: { id: 325, name: 'Brasileirão Betano', category: { alpha2: 'BR', name: 'Brazil' } } },
    { seasons: [{ id: 87678, name: 'Brasileiro Serie A 2026', year: '2026' }, { id: 72034 }] },
    { teams: [{ id: 1963, name: 'Palmeiras', nameCode: 'PAL', country: { alpha2: 'BR' } }, { id: 1954, name: 'Cruzeiro', nameCode: 'CRU', country: { alpha2: 'BR' } }] },
    { standings: [{ rows: [{ position: 1, matches: 31, wins: 19, draws: 9, losses: 3, scoresFor: 54, scoresAgainst: 22, team: { id: 1963, name: 'Palmeiras', nameCode: 'PAL' } }] }] }
  ));
  assert.deepEqual([competition.externalId, competition.name, competition.seasonId, competition.country.name], ['325', 'Brasileirão Betano', '87678', 'Brasil']);
  assert.deepEqual(competition.teams.map(team => [team.externalId, team.name]), [['1963', 'Palmeiras'], ['1954', 'Cruzeiro']]);
  assert.deepEqual(competition.standings[0].externalId, '1963');
  assert.equal(competition.standings[0].wins, 19);
});

test('links: ID do time e do torneio a partir do link ou do número', () => {
  assert.equal(teamIdFromLink('https://www.sofascore.com/pt/team/football/cruzeiro/1954'), '1954');
  assert.equal(teamIdFromLink('1954'), '1954');
  assert.equal(teamIdFromLink('https://www.sofascore.com/pt/football/match/a-b/x#id:123'), '');
  assert.equal(tournamentIdFromLink('https://www.sofascore.com/pt/tournament/football/brazil/brasileirao-serie-a/325'), '325');
  assert.equal(tournamentIdFromLink('https://www.sofascore.com/pt/tournament/football/brazil/brasileirao-serie-a/325#id:87678'), '325');
  assert.equal(tournamentIdFromLink(' 325 '), '325');
  assert.equal(tournamentIdFromLink('qualquer coisa'), '');
});
