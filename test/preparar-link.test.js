'use strict';

// Parte 3: o link do SofaScore liga o jogo ao Banco sozinho (competição e times pelo ID do SofaScore), sem tirar o
// automático; escolhas à mão ficam; trocar o link desfaz só as ligações automáticas.
const test = require('node:test');
const assert = require('node:assert/strict');

const { newGame, linkGameToCatalog, resetSofaScoreMatch } = require('../server');
const { readSofaScoreData: readerData } = require('../windows-feeder/sofascore-reader');

const catalog = {
  places: [{ id: 'br', kind: 'country', name: 'Brasil', parentId: 'continent_america_sul' }],
  competitions: [{ id: 'brasileirao', name: 'Campeonato Brasileiro', logo: '/br.png', placeId: 'br', externalIds: { sofascore: '325' } }],
  teams: [
    { id: 'cru', name: 'Cruzeiro', placeId: 'br', externalIds: { sofascore: '1954' } },
    { id: 'fla', name: 'Flamengo', placeId: 'br', externalIds: { sofascore: '5981' } }
  ]
};
const payload = { tournamentId: '325', homeExternalId: '1954', awayExternalId: '2012', competition: 'Brasileirão Betano' };

test('liga competição e times pelo ID do SofaScore; time que não está no Banco fica sem ligação', () => {
  const game = newGame('g1', 'Jogo 1');
  assert.equal(linkGameToCatalog(game, payload, catalog), true);
  assert.deepEqual([game.match.catalogCompetitionId, game.match.competition, game.match.competitionLogo], ['brasileirao', 'Campeonato Brasileiro', '/br.png']);
  assert.deepEqual([game.teams.home.catalogTeamId, game.teams.away.catalogTeamId], ['cru', '']);
  assert.deepEqual([game.teams.home.source, game.match.competitionSource], ['sofascore', 'sofascore'], 'continua automático');
});

test('escolha à mão (Banco ou Manual) não é trocada; trocar o link desfaz só as ligações automáticas', () => {
  const game = newGame('g2', 'Jogo 2');
  game.teams.home.source = 'catalog';
  game.teams.home.catalogTeamId = 'fla';
  game.match.competitionSource = 'manual';
  linkGameToCatalog(game, payload, catalog);
  assert.equal(game.teams.home.catalogTeamId, 'fla', 'casa escolhida no Banco fica');
  assert.equal(game.match.catalogCompetitionId, '', 'competição manual não é ligada');

  const auto = newGame('g3', 'Jogo 3');
  linkGameToCatalog(auto, payload, catalog);
  auto.teams.away.source = 'catalog';
  auto.teams.away.catalogTeamId = 'fla';
  resetSofaScoreMatch(auto);
  assert.deepEqual([auto.teams.home.catalogTeamId, auto.match.catalogCompetitionId], ['', ''], 'ligações automáticas saem com o link novo');
  assert.equal(auto.teams.away.catalogTeamId, 'fla', 'escolha do Banco fica');
});

test('leitura completa: competição ligada ao Banco fica com o nome do Banco nas leituras seguintes', () => {
  const { applySofaScore } = require('../server');
  const game = newGame('g4', 'Jogo 4');
  game.sofascore.url = 'https://www.sofascore.com/pt/football/match/remo-cruzeiro/eOsmP#id:15238208';
  game.match.competitionSource = 'sofascore';
  const reading = { ...payload, url: game.sofascore.url, eventId: '15238208', homeName: 'Cruzeiro', awayName: 'Remo' };
  linkGameToCatalog(game, reading, catalog);
  applySofaScore(reading, game);
  applySofaScore(reading, game);
  assert.equal(game.match.competition, 'Campeonato Brasileiro');
});

test('leitura do SofaScore leva o ID do torneio', () => {
  const event = { id: 1, tournament: { name: 'Brasileirão', uniqueTournament: { id: 325, name: 'Brasileirão Betano' } }, season: { id: 87678 }, homeTeam: { id: 1954, name: 'Cruzeiro' }, awayTeam: { id: 2012, name: 'Remo' }, status: { type: 'notstarted' } };
  const data = readerData(null, { location: { href: 'https://www.sofascore.com/pt/football/match/a-b/x#id:1' } }, { props: { pageProps: { event, incidents: [] } } });
  assert.equal(data.tournamentId, '325');
});
