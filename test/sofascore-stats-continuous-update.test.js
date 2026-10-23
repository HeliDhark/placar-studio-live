'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');

const {
  newGame,
  applySofaScore,
  applyAutomaticStats,
  restoreGameStats
} = require('../server');

const {
  readSofaScoreData
} = require('../windows-feeder/sofascore-reader');

test('Estatísticas SofaScore: atualizam continuamente ao longo do jogo, e NÃO apenas na primeira vez', () => {
  const game = newGame('stats_continuous_game', 'Jogo Teste Contínuo');
  game.sofascore.url = 'https://www.sofascore.com/pt/football/match/teste-ao-vivo/abc#id:999999';
  game.sofascore.enabled = true;
  game.sofascore.sync = { stats: true };

  // 1ª Leitura (início do jogo / configuração inicial):
  const payload1 = {
    url: game.sofascore.url,
    targetGameId: game.id,
    provider: 'sofascore',
    stats: {
      possession: { home: 50, away: 50 },
      shots: { home: 1, away: 0 },
      shotsOnTarget: { home: 0, away: 0 },
      corners: { home: 1, away: 0 },
      fouls: { home: 2, away: 3 },
      offsides: { home: 0, away: 0 },
      yellowCards: { home: 0, away: 0 },
      saves: { home: 0, away: 1 }
    }
  };

  applySofaScore(payload1, game);

  assert.equal(game.stats.shots.home, 1);
  assert.equal(game.stats.corners.home, 1);
  assert.equal(game.stats.possession.home, 50);

  // 2ª Leitura (15 minutos de jogo - novos lances aconteceram):
  const payload2 = {
    url: game.sofascore.url,
    targetGameId: game.id,
    provider: 'sofascore',
    stats: {
      possession: { home: 58, away: 42 },
      shots: { home: 5, away: 2 },
      shotsOnTarget: { home: 2, away: 1 },
      corners: { home: 3, away: 1 },
      fouls: { home: 4, away: 6 },
      offsides: { home: 1, away: 0 },
      yellowCards: { home: 1, away: 1 },
      saves: { home: 1, away: 2 }
    }
  };

  applySofaScore(payload2, game);

  // PROVA: Os valores mudaram em tempo real!
  assert.equal(game.stats.shots.home, 5, 'Finalizações do mandante devem ter atualizado de 1 para 5');
  assert.equal(game.stats.shots.away, 2, 'Finalizações do visitante devem ter atualizado de 0 para 2');
  assert.equal(game.stats.corners.home, 3, 'Escanteios devem ter atualizado de 1 para 3');
  assert.equal(game.stats.possession.home, 58, 'Posse de bola deve ter atualizado de 50 para 58');
  assert.equal(game.stats.fouls.away, 6, 'Faltas do visitante devem ter atualizado de 3 para 6');

  // 3ª Leitura (35 minutos de jogo - mais atualizações):
  const payload3 = {
    url: game.sofascore.url,
    targetGameId: game.id,
    provider: 'sofascore',
    stats: {
      possession: { home: 62, away: 38 },
      shots: { home: 9, away: 4 },
      shotsOnTarget: { home: 4, away: 2 },
      corners: { home: 6, away: 2 },
      fouls: { home: 7, away: 9 },
      offsides: { home: 2, away: 1 },
      yellowCards: { home: 1, away: 2 },
      saves: { home: 2, away: 4 }
    }
  };

  applySofaScore(payload3, game);

  // PROVA: Continua atualizando normalmente na 3ª leitura e subsequentes
  assert.equal(game.stats.shots.home, 9);
  assert.equal(game.stats.corners.home, 6);
  assert.equal(game.stats.possession.home, 62);
  assert.equal(game.stats.saves.away, 4);
});

test('Estatísticas SofaScore: travas manuais preservam apenas a categoria editada enquanto as outras continuam atualizando ao vivo', () => {
  const game = newGame('stats_locks_game', 'Jogo Teste Travas');
  game.sofascore.url = 'https://www.sofascore.com/pt/football/match/teste-trava/abc#id:888888';
  game.sofascore.enabled = true;
  game.sofascore.sync = { stats: true };

  const baseStats = {
    possession: { home: 50, away: 50 },
    shots: { home: 3, away: 3 },
    shotsOnTarget: { home: 1, away: 1 },
    corners: { home: 2, away: 2 },
    fouls: { home: 5, away: 5 },
    offsides: { home: 0, away: 0 },
    yellowCards: { home: 0, away: 0 },
    saves: { home: 1, away: 1 }
  };

  applySofaScore({ url: game.sofascore.url, targetGameId: game.id, provider: 'sofascore', stats: baseStats }, game);

  // O operador no painel altera manualmente os escanteios para 4 x 2 e ativa a trava
  game.stats.corners = { home: 4, away: 2 };
  game.statsLocks = { corners: true };

  // O SofaScore envia novos dados durante o jogo:
  const newSofaStats = {
    possession: { home: 57, away: 43 },
    shots: { home: 7, away: 4 }, // finalizações aumentaram
    shotsOnTarget: { home: 3, away: 2 },
    corners: { home: 3, away: 5 }, // no SofaScore escanteio foi para 3 x 5
    fouls: { home: 8, away: 7 }, // faltas aumentaram
    offsides: { home: 1, away: 1 },
    yellowCards: { home: 2, away: 1 },
    saves: { home: 2, away: 3 }
  };

  applySofaScore({ url: game.sofascore.url, targetGameId: game.id, provider: 'sofascore', stats: newSofaStats }, game);

  // Escanteios travados permanecem 4 x 2 (valor manual do operador)
  assert.deepEqual(game.stats.corners, { home: 4, away: 2 });

  // Todas as OUTRAS estatísticas continuaram atualizando automaticamente:
  assert.equal(game.stats.shots.home, 7);
  assert.equal(game.stats.possession.home, 57);
  assert.equal(game.stats.fouls.home, 8);
  assert.equal(game.stats.yellowCards.home, 2);

  // Se o operador restaura a trava de escanteios:
  restoreGameStats(game, 'corners');
  assert.equal(game.statsLocks.corners, undefined);
  // Escanteios voltam a acompanhar o valor real do SofaScore (3 x 5)
  assert.deepEqual(game.stats.corners, { home: 3, away: 5 });
});
