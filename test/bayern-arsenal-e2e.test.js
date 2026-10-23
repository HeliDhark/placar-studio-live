'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const {
  applyFlashscore,
  applySofaScore,
  newGame,
  normalizePeriod,
  sameFlashscoreMatch,
  flashscoreIdentity
} = require('../server.js');

function loadEnvironment() {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map });
  for (const file of ['public/js/common.js', 'public/js/control-rules.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
  }
  return {
    common: window.Placar,
    rules: window.PlacarRules
  };
}

test('Bayern x Arsenal: Ciclo de vida completo ao vivo (75 min -> acréscimos -> encerramento FIM)', () => {
  const { common } = loadEnvironment();
  const game = newGame('game_bayern_arsenal', 'Bayern x Arsenal');
  const matchUrl = 'https://www.flashscore.com.br/jogo/futebol/arsenal-hA1Zm19f/bayern-nVp0wiqd/';

  game.flashscore = {
    enabled: true,
    url: matchUrl,
    lastUpdate: 0,
    sync: { teams: true, abbreviations: true, score: true, clock: true, period: true, additionalTime: true, stats: true }
  };
  game.feedSources = {
    score: 'flashscore',
    clock: 'flashscore',
    incidents: 'flashscore',
    lineup: 'flashscore',
    presentation: 'flashscore',
    teamColors: 'catalog',
    stats: 'flashscore'
  };

  // 1. Entrada de dados do jogo em andamento (75:00, 2T, Bayern 2 x 1 Arsenal)
  const payload75Min = {
    provider: 'flashscore',
    url: 'https://www.flashscore.com.br/jogo/futebol/arsenal-hA1Zm19f/bayern-nVp0wiqd/resumo/equipes/',
    homeName: 'Bayern',
    awayName: 'Arsenal',
    homeAbbr: 'BAY',
    awayAbbr: 'ARS',
    scoreHome: 2,
    scoreAway: 1,
    period: '2º tempo',
    periodLabel: '2º tempo',
    status: '2º tempo',
    clock: '75:00',
    clockPrecision: 'seconds',
    additionalTime: 0,
    stats: {
      possession: { home: 45, away: 55 },
      shots: { home: 12, away: 9 }
    }
  };

  const res1 = applyFlashscore(payload75Min, game);
  assert.equal(res1.accepted, true);
  assert.equal(res1.applied, true);
  assert.equal(game.teams.home.name, 'Bayern');
  assert.equal(game.teams.away.name, 'Arsenal');
  assert.equal(game.match.scoreHome, 2);
  assert.equal(game.match.scoreAway, 1);
  assert.equal(game.match.period, 'SECOND_HALF');
  assert.equal(game.match.clock.running, true);
  assert.equal(game.match.clock.seconds, 75 * 60);

  // Snapshot do Modelo 3 aos 75 min
  const snap75 = common.model3Snapshot(game);
  assert.equal(snap75.period, '2T');
  assert.equal(snap75.clock, '75:00');
  assert.equal(snap75.stoppage.active, false);

  // 2. Transição para tempo de acréscimo anunciado (+4 min aos 90:00)
  const payloadStoppage = {
    provider: 'flashscore',
    url: 'https://www.flashscore.com.br/jogo/futebol/arsenal-hA1Zm19f/bayern-nVp0wiqd/resumo/estatisticas/',
    homeName: 'Bayern',
    awayName: 'Arsenal',
    scoreHome: 2,
    scoreAway: 1,
    period: '2º tempo',
    periodLabel: '2º tempo',
    status: '2º tempo',
    clock: '90:00+4',
    clockPrecision: 'seconds',
    additionalTime: 4
  };

  const res2 = applyFlashscore(payloadStoppage, game);
  assert.equal(res2.accepted, true);
  assert.equal(game.match.additionalTime, 4);

  // 3. Jogo Encerrado: Flashscore envia "FIM"
  const payloadFinished = {
    provider: 'flashscore',
    url: 'https://www.flashscore.com.br/jogo/futebol/arsenal-hA1Zm19f/bayern-nVp0wiqd/resumo/',
    homeName: 'Bayern',
    awayName: 'Arsenal',
    scoreHome: 2,
    scoreAway: 1,
    period: 'FIM',
    periodLabel: 'FIM',
    status: 'FIM',
    clock: '90:00',
    additionalTime: 0
  };

  const res3 = applyFlashscore(payloadFinished, game);
  assert.equal(res3.accepted, true);
  assert.equal(res3.applied, true);

  // O jogo deve estar em FINISHED, relógio pausado e fixado em 90:00
  assert.equal(game.match.period, 'FINISHED');
  assert.equal(game.match.clock.running, false);
  assert.equal(game.match.clock.startedAt, null);
  assert.equal(game.match.clock.seconds, 90 * 60);
  assert.equal(game.match.additionalTime, 0);

  // 4. Verificação no Modelo 3 (TV): Período FINAL, relógio numérico oculto, sem acréscimo fantasma
  const snapFinished = common.model3Snapshot(game);
  assert.equal(snapFinished.period, 'FINAL');
  assert.equal(snapFinished.clock, '');
  assert.equal(snapFinished.added, 0);
  assert.equal(snapFinished.stoppage.active, false);
  assert.equal(snapFinished.stoppage.elapsed, '00:00');
});

test('Bayern x Arsenal: Suporte a URLs de abas variadas no Flashscore (subtabs resumo, estatisticas, equipes)', () => {
  const base = 'https://www.flashscore.com.br/jogo/futebol/arsenal-hA1Zm19f/bayern-nVp0wiqd/';
  const subtabs = [
    'https://www.flashscore.com.br/jogo/futebol/arsenal-hA1Zm19f/bayern-nVp0wiqd/resumo/',
    'https://www.flashscore.com.br/jogo/futebol/arsenal-hA1Zm19f/bayern-nVp0wiqd/resumo/equipes/',
    'https://www.flashscore.com.br/jogo/futebol/arsenal-hA1Zm19f/bayern-nVp0wiqd/estatisticas/',
    'https://www.flashscore.com.br/jogo/futebol/arsenal-hA1Zm19f/bayern-nVp0wiqd/escalacoes/',
    'https://www.flashscore.com.br/jogo/futebol/arsenal-hA1Zm19f/bayern-nVp0wiqd/h2h/'
  ];

  for (const sub of subtabs) {
    assert.equal(sameFlashscoreMatch(base, sub), true, `A aba ${sub} deve ser reconhecida como o mesmo jogo que a base`);
  }
});
