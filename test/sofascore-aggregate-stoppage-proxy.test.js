const test = require('node:test');
const assert = require('node:assert/strict');
const { extractAggregate } = require('../windows-feeder/sofascore-reader.js');
const { newGame, applySofaScore } = require('../server.js');

test('extractAggregate: extrai placar agregado de dados estruturados do SofaScore', () => {
  // Simulação do jogo da volta: Torque 0 x 0 Atlético-MG, agregado 0 x 3 (ida 0 x 3 para Atlético)
  const event = {
    id: 17127428,
    previousLegEventId: 17127427,
    homeScore: { current: 0, display: 0, aggregated: 0 },
    awayScore: { current: 0, display: 0, aggregated: 3 }
  };
  const agg = extractAggregate(event);
  assert.equal(agg.aggregateEnabled, true);
  assert.equal(agg.aggregateHomeBase, 0); // 0 - 0 = 0
  assert.equal(agg.aggregateAwayBase, 3); // 3 - 0 = 3
  assert.equal(agg.aggregateSourceText, 'Agregado: 0 - 3');
});

test('extractAggregate: extrai agregado quando há gols no jogo de volta', () => {
  // Se no 2T o Torque fizer 1 gol: currentHome = 1, aggregated = 1 (1 + 0 da ida); Atlético aggregated = 3 (0 + 3 da ida)
  const event = {
    id: 17127428,
    homeScore: { current: 1, display: 1, aggregated: 1 },
    awayScore: { current: 0, display: 0, aggregated: 3 }
  };
  const agg = extractAggregate(event);
  assert.equal(agg.aggregateEnabled, true);
  // As bases do 1º jogo devem continuar 0 e 3:
  assert.equal(agg.aggregateHomeBase, 0); // 1 - 1 = 0
  assert.equal(agg.aggregateAwayBase, 3); // 3 - 0 = 3
});

test('applySofaScore: reseta acréscimo fantasma (+3) quando 2T entra sem acréscimo anunciado', () => {
  const game = newGame('test-agg-game');
  game.sofascore = {
    url: 'https://www.sofascore.com/pt/football/match/montevideo-city-torque-atletico-mineiro/COsxZub#id:17127428',
    enabled: true,
    sync: { clock: true, additionalTime: true, score: true, period: true }
  };

  // 1. Fim do 1º tempo com 3 minutos de acréscimo
  applySofaScore({
    url: game.sofascore.url,
    targetGameId: game.id,
    period: '1º tempo',
    clock: '47:12',
    clockPrecision: 'seconds',
    additionalTime: 3
  }, game);

  assert.equal(game.match.period, 'FIRST_HALF');
  assert.equal(game.match.additionalTime, 3);

  // 2. 2º tempo aos 82 minutos, sem acréscimos ainda anunciados (additionalTime: 0)
  applySofaScore({
    url: game.sofascore.url,
    targetGameId: game.id,
    period: '2º tempo',
    clock: '82:04',
    clockPrecision: 'seconds',
    additionalTime: 0
  }, game);

  assert.equal(game.match.period, 'SECOND_HALF');
  // O acréscimo DEVE ter sido zerado, eliminando o "+3" fantasma aos 82'
  assert.equal(game.match.additionalTime, 0);
});

test('applySofaScore: aplica agregado automaticamente ao jogo', () => {
  const game = newGame('test-agg-score-game');
  game.sofascore = {
    url: 'https://www.sofascore.com/pt/football/match/montevideo-city-torque-atletico-mineiro/COsxZub#id:17127428',
    enabled: true,
    sync: { score: true }
  };

  applySofaScore({
    url: game.sofascore.url,
    targetGameId: game.id,
    scoreHome: 0,
    scoreAway: 0,
    aggregateEnabled: true,
    aggregateHomeBase: 0,
    aggregateAwayBase: 3
  }, game);

  assert.equal(game.match.aggregateEnabled, true);
  assert.equal(game.match.aggregateHomeBase, 0);
  assert.equal(game.match.aggregateAwayBase, 3);
});
