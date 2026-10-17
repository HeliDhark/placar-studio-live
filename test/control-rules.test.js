'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');

function loadRules() {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map });
  for (const file of ['public/js/common.js', 'public/js/control-rules.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
  }
  return window.PlacarRules;
}

const rules = loadRules();
const url = 'https://www.flashscore.com.br/jogo/futebol/a/b/?mid=x';
const plain = value => JSON.parse(JSON.stringify(value));

function game(overrides = {}) {
  return {
    id: 'game_1',
    flashscore: { enabled: true, url, feederMode: 'auto', sync: { score: true }, ...overrides }
  };
}

test('stepPeriod anda uma posição e para nas pontas', () => {
  assert.equal(rules.stepPeriod('SECOND_HALF', 1), 'EXTRA_FIRST');
  assert.equal(rules.stepPeriod('PRE_GAME', -1), 'PRE_GAME');
  assert.equal(rules.stepPeriod('FINISHED', 1), 'FINISHED');
  assert.equal(rules.stepPeriod('???', 1), 'WARMUP');
});

test('manualOverride desliga só o grupo e marca a fonte manual', () => {
  assert.deepEqual(plain(rules.manualOverride('score')), { flashscore: { sync: { score: false } } });
  assert.equal(rules.manualOverride('homeTeam').teams.home.source, 'manual');
  assert.equal(rules.manualOverride('competition').match.competitionSource, 'manual');
  assert.throws(() => rules.manualOverride('xpto'));
  assert.equal(rules.restoreAuto('awayTeam').teams.away.source, 'flashscore');
  assert.equal(rules.restoreAuto('clock').flashscore.sync.clock, true);
});

test('syncBadge mostra auto, manual ou nada', () => {
  assert.equal(rules.syncBadge(game({ url: '' }), 'score'), 'none');
  assert.equal(rules.syncBadge(game(), 'score'), 'auto');
  assert.equal(rules.syncBadge(game({ sync: { score: false } }), 'score'), 'manual');
  assert.equal(rules.syncBadge(game({ feederMode: 'off' }), 'score'), 'none');
  assert.equal(rules.syncBadge(game({ enabled: false }), 'score'), 'none');
});

test('mainVisual cai para a primeira cena quando a principal não existe', () => {
  const state = { visuals: { mainId: 'sumiu', items: [{ id: 'visual_1', modules: {} }, { id: 'visual_2', modules: {} }] } };
  assert.equal(rules.mainVisual(state).id, 'visual_1');
  state.visuals.mainId = 'visual_2';
  assert.equal(rules.mainVisual(state).id, 'visual_2');
});

test('onAirScenes ignora cenas com o placar desligado', () => {
  const state = { visuals: { items: [
    { id: 'visual_1', modules: { scoreboard: { enabled: true, gameId: 'game_1' } } },
    { id: 'visual_2', modules: { scoreboard: { enabled: false, gameId: 'game_1' } } },
    { id: 'visual_3', modules: { scoreboard: { enabled: true, gameId: 'game_2' } } }
  ] } };
  assert.deepEqual(rules.onAirScenes(state, 'game_1').map(visual => visual.id), ['visual_1']);
});

test('clockStartPatch sai do modo manual e conta a partir do tempo atual', () => {
  const clock = rules.clockStartPatch({ seconds: 4050, running: false, startedAt: null, mode: 'manual', displayMode: 'period' }, 1000);
  assert.equal(clock.mode, 'countup');
  assert.equal(clock.seconds, 4050);
  assert.equal(clock.running, true);
  assert.equal(clock.startedAt, 1000);
  assert.equal(clock.displayMode, 'period');
});

test('clockAdjustPatch para o relógio sem ficar negativo', () => {
  const clock = rules.clockAdjustPatch({ seconds: 30, running: false, startedAt: null, mode: 'countup' }, -60, 1000);
  assert.equal(clock.seconds, 0);
  assert.equal(clock.running, false);
  assert.equal(clock.startedAt, null);
});

test('normalizeName ignora acentos, caixa e espaços extras', () => {
  assert.equal(rules.normalizeName('  São   Paulo '), 'sao paulo');
});

test('trocar de período zera o acréscimo; ficar no mesmo período mantém', () => {
  const rules = loadRules();
  assert.deepEqual({ ...rules.periodStepPatch({ period: 'FIRST_HALF', additionalTime: 3 }, 1) }, { period: 'HALF_TIME', additionalTime: 0 });
  assert.deepEqual({ ...rules.periodStepPatch({ period: 'PRE_GAME', additionalTime: 2 }, -1) }, { period: 'PRE_GAME' });
});

test('acréscimo livre: inteiro de 0 a 99', () => {
  const rules = loadRules();
  assert.equal(rules.addedTimeValue(12), 12);
  assert.equal(rules.addedTimeValue('15'), 15);
  assert.equal(rules.addedTimeValue(150), 99);
  assert.equal(rules.addedTimeValue(-3), 0);
  assert.equal(rules.addedTimeValue('x'), 0);
  assert.equal(rules.addedTimeValue(7.6), 7);
});

test('cartão: amarelo não mexe no vermelho do placar; vermelho e segundo amarelo somam 1 (máx. 9)', () => {
  const rules = loadRules();
  assert.equal(rules.cardRedCards({ redCards: 0 }, 'yellow'), null);
  assert.equal(rules.cardRedCards({ redCards: 1 }, 'red'), 2);
  assert.equal(rules.cardRedCards({}, 'secondYellow'), 1);
  assert.equal(rules.cardRedCards({ redCards: 9 }, 'secondYellow'), 9);
});
