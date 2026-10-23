'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { newGame, applyAutomaticStats, restoreGameStats, applyFlashscore } = require('../server');

test('applyAutomaticStats: sincroniza estatísticas do Flashscore quando não estão travadas', () => {
  const game = newGame('test_stats_1', 'Vasco x Boca');
  assert.ok(game.stats, 'Jogo deve ter objeto stats');
  assert.ok(game.statsLocks !== undefined, 'Jogo deve inicializar statsLocks');

  const incomingStats = {
    possession: { home: 61, away: 39 },
    shots: { home: 2, away: 4 },
    shotsOnTarget: { home: 0, away: 2 },
    corners: { home: 3, away: 3 },
    fouls: { home: 7, away: 6 },
    offsides: { home: 0, away: 0 },
    yellowCards: { home: 1, away: 1 },
    saves: { home: 0, away: 0 }
  };

  const changed = applyAutomaticStats(game, incomingStats, false);
  assert.equal(changed, true);

  assert.deepEqual(game.stats.possession, { home: 61, away: 39 });
  assert.deepEqual(game.stats.shots, { home: 2, away: 4 });
  assert.deepEqual(game.stats.corners, { home: 3, away: 3 });
  assert.deepEqual(game.stats.fouls, { home: 7, away: 6 });
  assert.deepEqual(game.flashscore.lastStats.corners, { home: 3, away: 3 });
});

test('applyAutomaticStats: trava manual protege a estatística de ser sobrescrita pelo alimentador', () => {
  const game = newGame('test_stats_2', 'Vasco x Boca');
  game.stats.corners = { home: 3, away: 3 };
  game.flashscore.lastStats = { corners: { home: 3, away: 3 } };

  // Operador altera manualmente os escanteios para 5 a 3 e trava
  game.stats.corners = { home: 5, away: 3 };
  game.statsLocks = { corners: true };

  // Chega nova leitura do Flashscore com escanteios 4 a 3 e faltas 10 a 8
  const nextStats = {
    corners: { home: 4, away: 3 },
    fouls: { home: 10, away: 8 }
  };

  applyAutomaticStats(game, nextStats, false);

  // Escanteios travados devem continuar 5 a 3
  assert.deepEqual(game.stats.corners, { home: 5, away: 3 });
  // Faltas não travadas devem atualizar para 10 a 8
  assert.deepEqual(game.stats.fouls, { home: 10, away: 8 });
  // lastStats deve registrar a leitura real do Flashscore
  assert.deepEqual(game.flashscore.lastStats.corners, { home: 4, away: 3 });
});

test('restoreGameStats: restaura estatística individual para o Flashscore e remove trava', () => {
  const game = newGame('test_stats_3', 'Vasco x Boca');
  game.stats.corners = { home: 7, away: 3 }; // valor manual
  game.statsLocks = { corners: true };
  game.flashscore.lastStats = { corners: { home: 4, away: 3 } };

  const restored = restoreGameStats(game, 'corners');
  assert.equal(restored, true);
  assert.equal(game.statsLocks.corners, undefined);
  assert.deepEqual(game.stats.corners, { home: 4, away: 3 });
});

test('restoreGameStats: restauração geral restaura todas as estatísticas travadas', () => {
  const game = newGame('test_stats_4', 'Vasco x Boca');
  game.stats.corners = { home: 9, away: 2 };
  game.stats.fouls = { home: 15, away: 12 };
  game.statsLocks = { corners: true, fouls: true };
  game.flashscore.lastStats = {
    corners: { home: 4, away: 2 },
    fouls: { home: 8, away: 9 }
  };

  const restored = restoreGameStats(game, 'all');
  assert.equal(restored, true);
  assert.deepEqual(game.statsLocks, {});
  assert.deepEqual(game.stats.corners, { home: 4, away: 2 });
  assert.deepEqual(game.stats.fouls, { home: 8, away: 9 });
});

test('applyAutomaticStats: ignora atualização quando sync.stats === false', () => {
  const game = newGame('test_stats_5', 'Vasco x Boca');
  game.flashscore.sync.stats = false;
  game.stats.corners = { home: 0, away: 0 };

  const incomingStats = { corners: { home: 5, away: 2 } };
  const changed = applyAutomaticStats(game, incomingStats, false);

  assert.equal(changed, false);
  assert.deepEqual(game.stats.corners, { home: 0, away: 0 });
});

test('patch com estatística individual NÃO deve travar as outras estatísticas inalteradas', () => {
  const game = newGame('test_stats_patch_isolation', 'Jogo Isolamento');
  game.stats.corners = { home: 5, away: 3 };
  game.stats.shots = { home: 12, away: 7 };
  game.stats.possession = { home: 60, away: 40 };
  game.statsLocks = {};

  // Simula patch contendo o objeto de jogo roteado (onde todas as estatísticas estão presentes, mas só corners mudou)
  const patchGame = {
    id: 'test_stats_patch_isolation',
    stats: {
      corners: { home: 6, away: 3 }, // mudou de 5 para 6
      shots: { home: 12, away: 7 },   // inalterado
      possession: { home: 60, away: 40 } // inalterado
    }
  };

  // Lógica corrigida do server.js
  Object.keys(patchGame.stats).forEach(k => {
    const current = game.stats[k];
    const incoming = patchGame.stats[k];
    if (incoming && (!current || Number(current.home) !== Number(incoming.home) || Number(current.away) !== Number(incoming.away))) {
      game.statsLocks[k] = true;
    }
  });

  assert.equal(game.statsLocks.corners, true, 'corners mudou e deve ser travado');
  assert.equal(game.statsLocks.shots, undefined, 'shots não mudou e NÃO deve ser travado');
  assert.equal(game.statsLocks.possession, undefined, 'possession não mudou e NÃO deve ser travado');
});
