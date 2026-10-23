'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  newGame,
  defaultFeedSources,
  shouldFeedModule,
  applyFlashscore,
  applySofaScore,
  restoreGameStats
} = require('../server');

test('modular routing: defaultFeedSources possui os 7 módulos configurados', () => {
  const sources = defaultFeedSources();
  assert.equal(sources.score, 'flashscore');
  assert.equal(sources.clock, 'flashscore');
  assert.equal(sources.incidents, 'flashscore');
  assert.equal(sources.lineup, 'sofascore');
  assert.equal(sources.presentation, 'sofascore');
  assert.equal(sources.teamColors, 'sofascore');
  assert.equal(sources.stats, 'flashscore');
});

test('modular routing: shouldFeedModule respeita seleções manuais, catálogo e provedor ativo', () => {
  const game = newGame('game_modular_1', 'Jogo Modular 1');
  game.flashscore.url = 'https://www.flashscore.com.br/jogo/exemplo1/#/resumo-de-jogo';
  game.sofascore.url = 'https://www.sofascore.com/pt/football/match/time-a-time-b/abc#id:12345';

  // Padrão híbrido
  assert.equal(shouldFeedModule(game, 'flashscore', 'score'), true);
  assert.equal(shouldFeedModule(game, 'sofascore', 'score'), false); // Flashscore é prioritário

  assert.equal(shouldFeedModule(game, 'sofascore', 'presentation'), true);
  assert.equal(shouldFeedModule(game, 'flashscore', 'presentation'), false); // SofaScore é prioritário

  assert.equal(shouldFeedModule(game, 'sofascore', 'teamColors'), true);
  assert.equal(shouldFeedModule(game, 'flashscore', 'teamColors'), false);

  // Modo manual desativa para ambos
  game.feedSources.score = 'manual';
  assert.equal(shouldFeedModule(game, 'flashscore', 'score'), false);
  assert.equal(shouldFeedModule(game, 'sofascore', 'score'), false);

  // Modo catalog desativa para ambos
  game.feedSources.teamColors = 'catalog';
  assert.equal(shouldFeedModule(game, 'flashscore', 'teamColors'), false);
  assert.equal(shouldFeedModule(game, 'sofascore', 'teamColors'), false);

  // Se a fonte preferida NÃO tiver URL configurada, permite o outro como fallback
  game.feedSources.presentation = 'sofascore';
  game.sofascore.url = ''; // Sem link do SofaScore
  assert.equal(shouldFeedModule(game, 'flashscore', 'presentation'), true);
});

test('modular routing: aplica placar do Flashscore e apresentação/cores do SofaScore em modo híbrido', () => {
  const game = newGame('game_hybrid', 'Jogo Híbrido');
  const fsUrl = 'https://www.flashscore.com.br/jogo/abc12345/#/resumo-de-jogo';
  const ssUrl = 'https://www.sofascore.com/pt/football/match/time-a-time-b/xyz#id:998877';
  game.flashscore.url = fsUrl;
  game.sofascore.url = ssUrl;

  game.feedSources = {
    score: 'flashscore',
    clock: 'flashscore',
    incidents: 'flashscore',
    lineup: 'sofascore',
    presentation: 'sofascore',
    teamColors: 'sofascore',
    stats: 'flashscore'
  };

  // 1. SofaScore envia payload com placar 1x0, estádio oficial e cores
  const ssPayload = {
    provider: 'sofascore',
    url: ssUrl,
    scoreHome: 1,
    scoreAway: 0,
    stadium: 'Estádio Nacional de Tóquio',
    city: 'Tóquio',
    round: '15',
    referee: 'Árbitro Internacional',
    homeColors: { primary: '#e60012', secondary: '#000000', text: '#ffffff' },
    awayColors: { primary: '#ffcc00', secondary: '#003399', text: '#000000' }
  };
  applySofaScore(ssPayload, game);

  // Placar NÃO deve ter sido alterado pelo SofaScore (módulo score está no Flashscore)
  assert.equal(game.match.scoreHome, 0);
  assert.equal(game.match.scoreAway, 0);

  // Apresentação e Cores DEVEM ter sido aplicadas do SofaScore
  assert.equal(game.match.stadium, 'Estádio Nacional de Tóquio');
  assert.equal(game.match.city, 'Tóquio');
  assert.equal(game.match.round, '15ª rodada');
  assert.equal(game.match.referee, 'Árbitro Internacional');
  assert.equal(game.teams.home.primary, '#e60012');
  assert.equal(game.teams.away.primary, '#ffcc00');

  // 2. Flashscore envia placar 3x2 e tenta sobrescrever estádio
  const fsPayload = {
    provider: 'flashscore',
    url: fsUrl,
    scoreHome: 3,
    scoreAway: 2,
    stadium: 'Outro Estádio Não Oficial',
    city: 'Outra Cidade'
  };
  applyFlashscore(fsPayload, game);

  // Placar DEVE ter sido aplicado pelo Flashscore
  assert.equal(game.match.scoreHome, 3);
  assert.equal(game.match.scoreAway, 2);

  // Apresentação NÃO deve ter sido sobrescrita pelo Flashscore
  assert.equal(game.match.stadium, 'Estádio Nacional de Tóquio');
  assert.equal(game.match.city, 'Tóquio');
});

test('modular routing: roteamento seletivo de estatísticas com travas manuais e restauração', () => {
  const game = newGame('game_stats_routing', 'Jogo Stats Routing');
  const fsUrl = 'https://www.flashscore.com.br/jogo/stats123/#/resumo-de-jogo';
  const ssUrl = 'https://www.sofascore.com/pt/football/match/time-a-time-b/xyz#id:554433';
  game.flashscore.url = fsUrl;
  game.sofascore.url = ssUrl;

  // Estatísticas definidas para o SofaScore
  game.feedSources = {
    ...defaultFeedSources(),
    stats: 'sofascore'
  };

  // Flashscore envia estatísticas (devem ser ignoradas para o placar no ar, mas guardadas em lastStats)
  applyFlashscore({
    provider: 'flashscore',
    url: fsUrl,
    stats: {
      corners: { home: 10, away: 2 },
      shots: { home: 15, away: 5 }
    }
  }, game);

  assert.equal(game.stats.corners.home, 0);
  assert.equal(game.stats.corners.away, 0);
  assert.equal(game.flashscore.lastStats.corners.home, 10);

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
