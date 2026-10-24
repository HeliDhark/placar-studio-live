'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');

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

test('displayClockSeconds respeita modo period e continuous no término (tempo real) e intervalos', () => {
  const { common } = loadEnvironment();

  // Modo período (0-45 min por tempo): fim aos 96:30 mostra o tempo real do 2º tempo (51:30)
  const clockPeriodMode = { seconds: 5790, running: false, startedAt: null, mode: 'manual', displayMode: 'period' };
  assert.equal(common.displayClockSeconds('FINISHED', clockPeriodMode), 5790 - 45 * 60);
  assert.equal(common.formatClock(common.displayClockSeconds('FINISHED', clockPeriodMode), clockPeriodMode), '51:30');
  // Mínimo de 45:00 no modo período
  assert.equal(common.displayClockSeconds('FINISHED', { ...clockPeriodMode, seconds: 85 * 60 }), 45 * 60);

  // Modo período no intervalo
  const clockHalfTime = { seconds: 2850, running: false, startedAt: null, mode: 'manual', displayMode: 'period' };
  assert.equal(common.displayClockSeconds('HALF_TIME', clockHalfTime), 45 * 60);
  assert.equal(common.formatClock(common.displayClockSeconds('HALF_TIME', clockHalfTime), clockHalfTime), '45:00');

  // Modo contínuo (0-90 min): tempo real, mínimo 90:00
  const clockContinuousMode = { seconds: 5790, running: false, startedAt: null, mode: 'manual', displayMode: 'continuous' };
  assert.equal(common.displayClockSeconds('FINISHED', clockContinuousMode), 5790);
  assert.equal(common.formatClock(common.displayClockSeconds('FINISHED', clockContinuousMode), clockContinuousMode), '96:30');
  assert.equal(common.displayClockSeconds('FINISHED', { ...clockContinuousMode, seconds: 85 * 60 }), 90 * 60);

  // Prorrogação no modo período (0-15 min no 2P): tempo real do 2º tempo da prorrogação
  const clockExtraPeriod = { seconds: 7300, running: false, startedAt: null, mode: 'manual', displayMode: 'period' };
  assert.equal(common.displayClockSeconds('FINISHED', clockExtraPeriod), 7300 - 105 * 60);
  assert.equal(common.formatClock(common.displayClockSeconds('FINISHED', clockExtraPeriod), clockExtraPeriod), '16:40');

  // Prorrogação no modo contínuo: tempo real, mínimo 120:00
  const clockExtraContinuous = { seconds: 7300, running: false, startedAt: null, mode: 'manual', displayMode: 'continuous' };
  assert.equal(common.displayClockSeconds('FINISHED', clockExtraContinuous), 7300);
  assert.equal(common.formatClock(common.displayClockSeconds('FINISHED', clockExtraContinuous), clockExtraContinuous), '121:40');
});

test('rótulo de período para FINISHED é FINAL em todas as definições', () => {
  const { common } = loadEnvironment();
  assert.equal(common.periods.FINISHED, 'FINAL');
  assert.equal(common.model3PeriodLabel('FINISHED'), 'FINAL');
});

test('periodStepPatch pausa e comita relógio ao avançar para FINISHED e HALF_TIME', () => {
  const { rules } = loadEnvironment();
  const now = 100000;

  // 2º tempo rolando aos 89:50 (5390s base) + 20s decorridos (total 5410s)
  const match2T = {
    period: 'SECOND_HALF',
    additionalTime: 4,
    clock: {
      seconds: 5390,
      running: true,
      startedAt: now - 20000,
      mode: 'countup',
      displayMode: 'period'
    }
  };

  const patchFinished = rules.periodStepPatch(match2T, 'FINISHED', now);
  assert.equal(patchFinished.period, 'FINISHED');
  assert.equal(patchFinished.additionalTime, 0);
  assert.ok(patchFinished.clock);
  assert.equal(patchFinished.clock.running, false);
  assert.equal(patchFinished.clock.startedAt, null);
  assert.equal(patchFinished.clock.seconds, 5410);

  // 1º tempo rolando aos 44:40 (2680s base) + 10s decorridos: deve assegurar no mínimo 45:00 (2700s)
  const match1T = {
    period: 'FIRST_HALF',
    additionalTime: 2,
    clock: {
      seconds: 2680,
      running: true,
      startedAt: now - 10000,
      mode: 'countup',
      displayMode: 'period'
    }
  };

  const patchHalfTime = rules.periodStepPatch(match1T, 1, now);
  assert.equal(patchHalfTime.period, 'HALF_TIME');
  assert.equal(patchHalfTime.additionalTime, 0);
  assert.ok(patchHalfTime.clock);
  assert.equal(patchHalfTime.clock.running, false);
  assert.equal(patchHalfTime.clock.startedAt, null);
  assert.equal(patchHalfTime.clock.seconds, 2700);
});

test('overlay.js: FINISHED tem rótulo FINAL e é contextOnly, exibindo somente FINAL sem relógio', () => {
  const overlayCode = fs.readFileSync(path.join(projectRoot, 'public/js/overlay.js'), 'utf8');
  assert.match(overlayCode, /FINISHED:\s*'FINAL'/);
  assert.match(overlayCode, /const\s+contextOnly\s*=\s*\[['"]PRE_GAME['"],\s*['"]WARMUP['"],\s*['"]HALF_TIME['"],\s*['"]EXTRA_INTERVAL['"],\s*['"]PENALTY_WAIT['"],\s*['"]PENALTIES['"],\s*['"]FINISHED['"]\]\.includes\(match\.period\);/);
});

test('Modelo 3: HALF_TIME e FINISHED exibem somente rótulo centralizado na barra sem relógio numérico e sem emendas', () => {
  const { common } = loadEnvironment();
  assert.equal(common.model3PeriodLabel('HALF_TIME'), 'INTERVALO');
  assert.equal(common.model3PeriodLabel('EXTRA_INTERVAL'), 'INT PRORROGAÇÃO');
  assert.equal(common.model3PeriodLabel('FINISHED'), 'FINAL');

  const snapHT = common.model3Snapshot({
    match: { period: 'HALF_TIME', scoreHome: 0, scoreAway: 0, clock: { seconds: 2700, running: false, mode: 'countup', displayMode: 'period' } }
  });
  assert.equal(snapHT.period, 'INTERVALO');
  assert.equal(snapHT.clock, '');
  assert.equal(snapHT.added, 0);

  const snapFinished = common.model3Snapshot({
    match: { period: 'FINISHED', scoreHome: 0, scoreAway: 0, clock: { seconds: 5400, running: false, mode: 'countup', displayMode: 'period' } }
  });
  assert.equal(snapFinished.period, 'FINAL');
  assert.equal(snapFinished.clock, '');
  assert.equal(snapFinished.added, 0);

  const model3Code = fs.readFileSync(path.join(projectRoot, 'public/js/overlay-model3.js'), 'utf8');
  // Verifica se no INTERVALO e FINAL a caixa de tempo é escondida e a caixa do período se expande cobrindo a barra inteira
  assert.match(model3Code, /isSingleBar\(data\.period\)[\s\S]*?\/\s*retângulo 3\$\/i\.test/);
  assert.match(model3Code, /isSingleBar\(data\.period\)[\s\S]*?return\s*\[localLeft,\s*localRight\]/);
  // Verifica se o texto é centralizado entre os blocos (319 px)
  assert.match(model3Code, /isSingleBar\(content\)[\s\S]*?\(centers\.home\s*\+\s*centers\.away\)\s*\/\s*2/);
});

test('normalizePeriod mapeia todas as variações de término de jogo para FINISHED', () => {
  const { normalizePeriod } = require('../server.js');
  const finishedTerms = [
    'Fim', 'FIM', 'fim', 'Fim de jogo',
    'FT', 'ft', 'Ended', 'ended',
    'Finished', 'finished',
    'Encerrado', 'encerrado', 'ENCERRADO',
    'Finalizado', 'finalizado',
    'Terminado', 'terminado',
    'Término', 'termino',
    'Final', 'final',
    'Full time', 'Full-time',
    'AET', 'AP',
    'Após pênaltis',
    'Concluído', 'concluido'
  ];

  for (const term of finishedTerms) {
    assert.equal(normalizePeriod(term), 'FINISHED', `O termo "${term}" deve mapear para FINISHED`);
  }

  // Não deve mapear estados ativos para FINISHED
  assert.equal(normalizePeriod('1º tempo'), 'FIRST_HALF');
  assert.equal(normalizePeriod('2º tempo'), 'SECOND_HALF');
  assert.equal(normalizePeriod('Intervalo'), 'HALF_TIME');
  assert.equal(normalizePeriod('Prorrogação'), 'EXTRA_FIRST');
  assert.equal(normalizePeriod('Pênaltis'), 'PENALTIES');
  assert.equal(normalizePeriod('Pré-jogo'), 'PRE_GAME');
});

test('applySofaScore encerra jogo com status FIM, para o relógio no tempo real (95:00, mínimo 90:00) e zera acréscimos', () => {
  const { applySofaScore, newGame } = require('../server.js');
  const game = newGame('test_game_1', 'Teste');
  game.sofascore = {
    enabled: true,
    url: 'https://www.sofascore.com/pt/football/match/bayern-arsenal/eflJgE56#id:222',
    lastUpdate: 0,
    sync: { clock: true, period: true, additionalTime: true }
  };
  // Simula 2º tempo aos 90:00 + acréscimo correndo
  game.match.period = 'SECOND_HALF';
  game.match.additionalTime = 5;
  game.match.clock = {
    seconds: 5400,
    running: true,
    startedAt: Date.now() - 300000,
    mode: 'countup',
    precision: 'seconds',
    displayMode: 'continuous'
  };

  const payload = {
    provider: 'sofascore',
    url: 'https://www.sofascore.com/pt/football/match/bayern-arsenal/eflJgE56#id:222',
    period: 'FIM',
    periodLabel: 'FIM',
    status: 'FIM',
    clock: '90:00',
    additionalTime: 0
  };

  const result = applySofaScore(payload, game);
  assert.equal(result.accepted, true);
  assert.equal(result.applied, true);
  assert.equal(game.match.period, 'FINISHED');
  assert.equal(game.match.clock.running, false);
  assert.equal(game.match.clock.startedAt, null);
  assert.equal(game.match.clock.seconds, 95 * 60, 'tempo real: 90:00 + 5 min de acréscimo');
  assert.equal(game.match.additionalTime, 0);
});

test('applySofaScore encerra jogo com status Ended/Encerrado, para o relógio no tempo real (93:20, mínimo 90:00) e zera acréscimos', () => {
  const { applySofaScore, newGame } = require('../server.js');
  const game = newGame('test_game_2', 'Teste Sofa');
  game.sofascore = {
    enabled: true,
    url: 'https://www.sofascore.com/football/match/bayern-munchen-arsenal/rdbbsdb',
    lastUpdate: 0,
    sync: { clock: true, period: true, additionalTime: true }
  };
  game.feedSources = { clock: 'sofascore', score: 'sofascore' };
  game.match.period = 'SECOND_HALF';
  game.match.additionalTime = 4;
  game.match.clock = {
    seconds: 5400,
    running: true,
    startedAt: Date.now() - 200000,
    mode: 'countup',
    precision: 'seconds',
    displayMode: 'period'
  };

  const payload = {
    provider: 'sofascore',
    url: 'https://www.sofascore.com/football/match/bayern-munchen-arsenal/rdbbsdb',
    period: 'Encerrado',
    periodLabel: 'Encerrado',
    status: 'Ended',
    clock: '90:00',
    additionalTime: 0
  };

  const result = applySofaScore(payload, game);
  assert.equal(result.accepted, true);
  assert.equal(result.applied, true);
  assert.equal(game.match.period, 'FINISHED');
  assert.equal(game.match.clock.running, false);
  assert.equal(game.match.clock.startedAt, null);
  assert.equal(game.match.clock.seconds, 90 * 60 + 200, 'tempo real: 90:00 + 3 min 20 s de acréscimo');
  assert.equal(game.match.additionalTime, 0);
});



