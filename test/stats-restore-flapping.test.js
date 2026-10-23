'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { newGame, applyAutomaticStats } = require('../server');

test('applyAutomaticStats: preserva categorias de lastStats ao receber atualização parcial de estatísticas', () => {
  const game = newGame('test_flapping', 'Jogo Flapping');

  // Leitura completa da aba de estatísticas (8 categorias)
  const fullStats = {
    possession: { home: 61, away: 39 },
    shots: { home: 12, away: 7 },
    shotsOnTarget: { home: 2, away: 3 },
    corners: { home: 5, away: 3 },
    fouls: { home: 14, away: 8 },
    offsides: { home: 0, away: 2 },
    yellowCards: { home: 1, away: 2 },
    saves: { home: 0, away: 1 }
  };

  applyAutomaticStats(game, fullStats, false);
  assert.equal(Object.keys(game.flashscore.lastStats).length, 8, 'lastStats inicial deve ter 8 categorias');

  // Trava todas as estatísticas para simular botões de restaurar ativos
  game.statsLocks = {
    possession: true,
    shots: true,
    shotsOnTarget: true,
    corners: true,
    fouls: true,
    offsides: true,
    yellowCards: true,
    saves: true
  };

  // Chega leitura parcial da aba Resumo (apenas posse de bola e finalizações)
  const partialStats = {
    possession: { home: 63, away: 37 },
    shots: { home: 14, away: 8 }
  };

  applyAutomaticStats(game, partialStats, false);

  // lastStats NÃO pode ter descartado corners, fouls, offsides, yellowCards e saves
  assert.equal(
    Object.keys(game.flashscore.lastStats).length,
    8,
    'lastStats deve continuar contendo todas as 8 categorias após leitura parcial'
  );
  assert.deepEqual(game.flashscore.lastStats.corners, { home: 5, away: 3 }, 'Escanteios em lastStats devem ser preservados');
  assert.deepEqual(game.flashscore.lastStats.fouls, { home: 14, away: 8 }, 'Faltas em lastStats devem ser preservadas');
  assert.deepEqual(game.flashscore.lastStats.possession, { home: 63, away: 37 }, 'Posse de bola atualizada deve refletir em lastStats');
});
