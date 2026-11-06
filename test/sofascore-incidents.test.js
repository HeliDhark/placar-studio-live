'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  newGame,
  applySofaScore,
  resetSofaScoreMatch
} = require('../server');

const fixturePath = path.join(__dirname, 'fixtures', 'sofascore-urawa-jef.json');
const fixtureNextData = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const { readSofaScoreData } = require('../windows-feeder/sofascore-reader');

test('sofascore-incidents: aplica gols, placar, apresentação e cores da fixture real Urawa x JEF United Chiba', () => {
  const game = newGame('game_test_sofa', 'Jogo Teste SofaScore');
  const url = 'https://www.sofascore.com/pt/football/match/urawa-red-diamonds-jef-united-chiba/UmbsVmb#id:16348620';
  game.sofascore.url = url;

  // Extrai payload a partir da fixture real
  const payload = readSofaScoreData(null, { location: { href: url } }, fixtureNextData);
  assert.ok(payload);

  // Primeira leitura (inicialização / sincronia inicial)
  const result1 = applySofaScore(payload, game);
  assert.equal(result1.accepted, true);
  assert.equal(result1.applied, true);

  // Placar e Período
  assert.equal(game.match.scoreHome, 2);
  assert.equal(game.match.scoreAway, 1);
  assert.equal(game.match.period, 'SECOND_HALF');

  // Cores oficiais do SofaScore
  assert.equal(game.teams.home.primary, '#cc0033');
  assert.equal(game.teams.away.primary, '#eeff55');
  assert.equal(game.teams.away.secondary, '#01b452');

  // Apresentação do Jogo: estádio, cidade, rodada e árbitro
  assert.equal(game.match.stadium, 'Saitama Stadium 2002');
  assert.equal(game.match.city, 'Saitama');
  assert.equal(game.match.round, '11ª rodada');
  assert.equal(game.match.officials.referee, 'Koji Takasaki');

  // Nomes e Siglas
  assert.equal(game.teams.home.name, 'Urawa Red Diamonds');
  assert.equal(game.teams.away.name, 'JEF United Chiba');
  assert.equal(game.teams.home.abbr, 'URD');
  assert.equal(game.teams.away.abbr, 'JEF');

  // Deduplicação: chaves registradas
  assert.ok(game.sofascore.seenGoalKeys.length >= 3);
  assert.ok(game.sofascore.seenCardKeys.length >= 3);
  assert.ok(game.sofascore.seenSubKeys.length >= 3);
  assert.equal(game.sofascore.initialGoalsSynced, true);
  assert.equal(game.sofascore.initialCardsSynced, true);
  assert.equal(game.sofascore.initialSubsSynced, true);
});

test('sofascore-incidents: deduplica gols e dispara novo gol dinamicamente', () => {
  const game = newGame('game_test_dedup', 'Jogo Teste Deduplicação');
  const url = 'https://www.sofascore.com/pt/football/match/time-a-time-b/abc#id:99999';
  game.sofascore.url = url;

  // 1. Início de jogo 0 x 0
  const basePayload = {
    source: 'windows-background-feeder',
    provider: 'sofascore',
    url,
    scoreHome: 0,
    scoreAway: 0,
    period: '1º tempo',
    clock: '10:00',
    clockPrecision: 'seconds',
    homeName: 'Time A',
    awayName: 'Time B',
    homeAbbr: 'TMA',
    awayAbbr: 'TMB',
    goals: [],
    cards: [],
    substitutions: []
  };

  applySofaScore(basePayload, game);
  assert.equal(game.match.scoreHome, 0);
  assert.equal(game.match.scoreAway, 0);

  // 2. Gol do Time A aos 15 minutos
  const goal1 = {
    id: 'goal_101',
    key: 'sofa_goal_101_home_15',
    side: 'home',
    minute: 15,
    playerName: 'Atacante Estrela',
    name: 'Atacante Estrela',
    number: '9'
  };

  const payloadWithGoal = {
    ...basePayload,
    scoreHome: 1,
    clock: '15:30',
    goals: [goal1]
  };

  applySofaScore(payloadWithGoal, game);
  assert.equal(game.match.scoreHome, 1);
  assert.ok(game.sofascore.seenGoalKeys.includes('sofa_goal_101_home_15'));
  assert.equal(game.sofascore.lastScorer.name, 'Atacante Estrela');

  // 3. Mesma leitura recebida novamente (polling): placar mantido e não duplica
  const countBefore = game.sofascore.seenGoalKeys.length;
  applySofaScore(payloadWithGoal, game);
  assert.equal(game.match.scoreHome, 1);
  assert.equal(game.sofascore.seenGoalKeys.length, countBefore);
});

test('sofascore-incidents: registra cartões amarelos e vermelhos com atualização de contadores', () => {
  const game = newGame('game_test_cards', 'Jogo Teste Cartões');
  const url = 'https://www.sofascore.com/pt/football/match/time-c-time-d/def#id:88888';
  game.sofascore.url = url;

  const payloadWithRed = {
    source: 'windows-background-feeder',
    provider: 'sofascore',
    url,
    scoreHome: 0,
    scoreAway: 0,
    redCardsHome: 1,
    redCardsAway: 0,
    cards: [
      {
        id: 'card_501',
        key: 'sofa_card_501_home_40',
        side: 'home',
        minute: 40,
        playerName: 'Zagueiro Duro',
        name: 'Zagueiro Duro',
        number: '3',
        cardType: 'red'
      }
    ]
  };

  applySofaScore(payloadWithRed, game);
  assert.equal(game.teams.home.redCards, 1);
  assert.equal(game.teams.away.redCards, 0);
  assert.ok(game.sofascore.seenCardKeys.includes('sofa_card_id_card_501_home:red'), 'cartão guardado pelo número do lance (sem o minuto)');
});

test('sofascore-incidents: resetSofaScoreMatch limpa o estado de alimentação mantendo configurações', () => {
  const game = newGame('game_test_reset', 'Jogo Teste Reset');
  game.sofascore.url = 'https://www.sofascore.com/pt/football/match/x-y/123#id:77777';
  game.sofascore.seenGoalKeys = ['goal_1', 'goal_2'];
  game.match.scoreHome = 2;
  game.match.stadium = 'Estádio Antigo';

  resetSofaScoreMatch(game, 'Aguardando novo jogo');
  assert.equal(game.match.scoreHome, 0);
  assert.equal(game.match.scoreAway, 0);
  assert.equal(game.sofascore.seenGoalKeys.length, 0);
  assert.equal(game.sofascore.lastStatus, 'Aguardando novo jogo');
});
