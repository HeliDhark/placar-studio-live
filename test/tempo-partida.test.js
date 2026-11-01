'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');

function load() {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map });
  for (const file of ['public/js/common.js', 'public/js/control-rules.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
  }
  return { P: window.Placar, rules: window.PlacarRules };
}

const plain = value => JSON.parse(JSON.stringify(value));
const SHORT = { half: 20 * 60, extra: 5 * 60 };
const manual = (seconds, displayMode) => ({ seconds, running: false, startedAt: null, mode: 'manual', displayMode });

test('duração do jogo: padrão 45/15, 1 a 60 minutos, inválido volta ao padrão', () => {
  const { P } = load();
  assert.deepEqual(plain(P.matchDurations({})), { half: 2700, extra: 900 });
  assert.deepEqual(plain(P.matchDurations(null)), { half: 2700, extra: 900 });
  assert.deepEqual(plain(P.matchDurations({ halfMinutes: 20, extraMinutes: 5 })), SHORT);
  assert.deepEqual(plain(P.matchDurations({ halfMinutes: 0, extraMinutes: 'x' })), { half: 2700, extra: 900 });
  assert.deepEqual(plain(P.matchDurations({ halfMinutes: 99, extraMinutes: 61 })), { half: 3600, extra: 3600 });
});

test('relógio com tempos de 20 e prorrogação de 5: modo por tempo, intervalos e fim de jogo', () => {
  const { P } = load();
  const show = (period, seconds, mode) => P.displayClockSeconds(period, manual(seconds, mode), Date.now(), SHORT);
  // 2º tempo no modo por tempo: conta do zero depois dos 20:00.
  assert.equal(show('SECOND_HALF', 1500, 'period'), 300);
  assert.equal(show('SECOND_HALF', 1500, 'continuous'), 1500);
  assert.equal(show('EXTRA_FIRST', 2500, 'period'), 100);
  assert.equal(show('EXTRA_SECOND', 2750, 'period'), 50);
  // Intervalo: para em 20:00.
  assert.equal(show('HALF_TIME', 1150, 'period'), 1150);
  assert.equal(show('HALF_TIME', 1260, 'period'), 1200);
  // Intervalo da prorrogação: 5:00 no modo por tempo, 45:00 no contínuo.
  assert.equal(show('EXTRA_INTERVAL', 2750, 'period'), 300);
  assert.equal(show('EXTRA_INTERVAL', 2750, 'continuous'), 2700);
  // Fim de jogo: tempo real com o fim do tempo regulamentar como mínimo.
  assert.equal(show('FINISHED', 2520, 'period'), 1320);
  assert.equal(show('FINISHED', 2300, 'period'), 1200);
  assert.equal(show('FINISHED', 2300, 'continuous'), 2400);
  assert.equal(show('FINISHED', 3100, 'period'), 400);
  assert.equal(show('FINISHED', 2950, 'continuous'), 3000);
  // Sem a duração: tudo como antes (45 minutos).
  assert.equal(P.displayClockSeconds('HALF_TIME', manual(2850, 'period')), 2700);
});

test('acréscimo do Modelo TV começa no fim do tempo do jogo', () => {
  const { P } = load();
  const first = plain(P.model3Clock({ period: 'FIRST_HALF', halfMinutes: 20, clock: manual(1290, 'continuous') }, Date.now()));
  assert.deepEqual([first.clock, first.stoppage.active, first.stoppage.elapsed], ['20:00', true, '01:30']);
  const second = plain(P.model3Clock({ period: 'SECOND_HALF', halfMinutes: 20, clock: manual(2430, 'continuous') }, Date.now()));
  assert.deepEqual([second.clock, second.stoppage.active, second.stoppage.elapsed], ['40:00', true, '00:30']);
  const running = plain(P.model3Clock({ period: 'SECOND_HALF', halfMinutes: 20, clock: manual(2000, 'continuous') }, Date.now()));
  assert.deepEqual([running.clock, running.stoppage.active], ['33:20', false]);
  const extra = plain(P.model3Clock({ period: 'EXTRA_FIRST', halfMinutes: 20, extraMinutes: 5, clock: manual(2760, 'continuous') }, Date.now()));
  assert.deepEqual([extra.clock, extra.stoppage.elapsed], ['45:00', '01:00']);
});

test('painel: mínimos do intervalo e do fim de jogo e "Definir" seguem a duração do jogo', () => {
  const { rules } = load();
  const now = Date.now();
  const running = seconds => ({ seconds, running: true, startedAt: now, mode: 'countup', displayMode: 'continuous' });
  const half = rules.periodStepPatch({ period: 'FIRST_HALF', halfMinutes: 20, clock: running(1100) }, 1, now);
  assert.equal(half.period, 'HALF_TIME');
  assert.equal(half.clock.seconds, 1200);
  const finished = rules.periodStepPatch({ period: 'SECOND_HALF', halfMinutes: 20, clock: running(2300) }, 'FINISHED', now);
  assert.equal(finished.period, 'FINISHED');
  assert.equal(finished.clock.seconds, 2400);
  assert.equal(rules.clockInputSeconds('SECOND_HALF', { displayMode: 'period' }, 300, SHORT), 1500);
  assert.equal(rules.clockInputSeconds('EXTRA_SECOND', { displayMode: 'period' }, 60, SHORT), 2760);
  assert.equal(rules.clockInputSeconds('SECOND_HALF', { displayMode: 'period' }, 300), 3000, 'sem a duração: 45 minutos');
});

test('cores: com a regra ligada o texto prefere branco quando o branco é legível', () => {
  const { P } = load();
  // Palmeiras do SofaScore: texto igual à secundária, os dois verdes (sem contraste).
  P.setTeamTextRule(false);
  assert.equal(P.teamContrastColor('#339966', '#336633', '#336633'), '#111111', 'desligada: como antes (o mais contrastado)');
  P.setTeamTextRule(true);
  assert.equal(P.teamContrastColor('#339966', '#336633', '#336633'), '#ffffff');
  assert.equal(P.teamContrastColor('#ffffff', '#000000', '#000000'), '#000000', 'texto legível digitado fica');
  assert.equal(P.teamContrastColor('#f5e663', '#f5e663', ''), '#111111', 'cor clara: preto');
});
