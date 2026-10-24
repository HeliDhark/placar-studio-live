'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  newGame,
  defaultFeedSources,
  shouldFeedModule,
  applySofaScore,
  restoreGameStats
} = require('../server');

test('modular routing: defaultFeedSources possui os 7 módulos configurados', () => {
  const sources = defaultFeedSources();
  assert.equal(sources.score, 'sofascore');
  assert.equal(sources.clock, 'sofascore');
  assert.equal(sources.incidents, 'sofascore');
  assert.equal(sources.lineup, 'sofascore');
  assert.equal(sources.presentation, 'sofascore');
  assert.equal(sources.teamColors, 'sofascore');
  assert.equal(sources.stats, 'sofascore');
});

test('modular routing: shouldFeedModule respeita seleções manuais e do Banco', () => {
  const game = newGame('game_modular_1', 'Jogo Modular 1');
  game.sofascore.url = 'https://www.sofascore.com/pt/football/match/time-a-time-b/abc#id:12345';
  assert.equal(shouldFeedModule(game, 'sofascore', 'score'), true);
  assert.equal(shouldFeedModule(game, 'sofascore', 'presentation'), true);
  game.feedSources.score = 'manual';
  assert.equal(shouldFeedModule(game, 'sofascore', 'score'), false, 'manual: o alimentador não mexe');
  game.feedSources.teamColors = 'catalog';
  assert.equal(shouldFeedModule(game, 'sofascore', 'teamColors'), false, 'Banco: o alimentador não mexe');
});

test('modular routing: estatísticas do SofaScore com travas manuais e restauração', () => {
  const game = newGame('game_stats_routing', 'Jogo Stats Routing');
  const ssUrl = 'https://www.sofascore.com/pt/football/match/time-a-time-b/xyz#id:554433';
  game.sofascore.url = ssUrl;
  game.feedSources = { ...defaultFeedSources(), stats: 'sofascore' };

  // SofaScore envia estatísticas (devem ser aplicadas)
  applySofaScore({
    provider: 'sofascore',
    url: ssUrl,
    stats: {
      corners: { home: 7, away: 4 },
      shots: { home: 12, away: 8 }
    }
  }, game);

  assert.equal(game.stats.corners.home, 7);
  assert.equal(game.stats.corners.away, 4);
  assert.equal(game.stats.shots.home, 12);
  assert.equal(game.stats.shots.away, 8);

  // Operador altera manualmente os escanteios (cria trava)
  game.stats.corners.home = 8;
  game.statsLocks.corners = true;

  // SofaScore envia nova leitura
  applySofaScore({
    provider: 'sofascore',
    url: ssUrl,
    stats: {
      corners: { home: 9, away: 4 },
      shots: { home: 14, away: 8 }
    }
  }, game);

  // Escanteio travado em 8, chutes atualizados para 14
  assert.equal(game.stats.corners.home, 8);
  assert.equal(game.stats.shots.home, 14);

  // Restaura estatística para a fonte ativa (SofaScore)
  restoreGameStats(game, 'corners');
  assert.equal(game.stats.corners.home, 9);
  assert.ok(!game.statsLocks.corners);
});
