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

test('Zerar: para o relógio e volta ao começo do tempo atual', () => {
  const { rules } = load();
  const now = Date.now();
  const clock = { seconds: 5400, running: true, startedAt: now - 30000, mode: 'countup', precision: 'seconds', displayMode: 'continuous' };
  // 1º tempo que correu até 90 minutos: volta para 00:00, parado.
  assert.deepEqual(plain(rules.clockResetPatch({ period: 'FIRST_HALF', clock }, now)), { ...plain(clock), seconds: 0, running: false, startedAt: null });
  // 2º tempo: começo do 2º tempo (45:00 no padrão, 20:00 num jogo de 20 minutos).
  assert.equal(rules.clockResetPatch({ period: 'SECOND_HALF', clock }, now).seconds, 2700);
  assert.equal(rules.clockResetPatch({ period: 'SECOND_HALF', halfMinutes: 20, clock }, now).seconds, 1200);
  assert.equal(rules.clockResetPatch({ period: 'EXTRA_SECOND', clock }, now).seconds, 105 * 60);
  // Fora dos tempos (pré-jogo, intervalo, fim): zero.
  assert.equal(rules.clockResetPatch({ period: 'PRE_GAME', clock }, now).seconds, 0);
  assert.equal(rules.clockResetPatch({ period: 'HALF_TIME', clock }, now).seconds, 0);
});

test('Definir aceita só os minutos e outros separadores', () => {
  const { P } = load();
  assert.equal(P.parseClock('00:00'), 0);
  assert.equal(P.parseClock('0'), 0);
  assert.equal(P.parseClock('20'), 1200);
  assert.equal(P.parseClock(' 20 '), 1200);
  assert.equal(P.parseClock('20:30'), 1230);
  assert.equal(P.parseClock('20 30'), 1230);
  assert.equal(P.parseClock('20.30'), 1230);
  assert.equal(P.parseClock('5:07'), 307);
  assert.equal(P.parseClock('105:00'), 6300);
  for (const bad of ['', 'abc', '20:75', '20:', ':30', '1234']) assert.equal(P.parseClock(bad), null, bad);
});

test('painel tem o botão Zerar ligado à regra', () => {
  const html = fs.readFileSync(path.join(projectRoot, 'public/control.html'), 'utf8');
  assert.match(html, /<button id="clockReset"[^>]*>[^<]*Zerar<\/button>/);
  const live = fs.readFileSync(path.join(projectRoot, 'public/js/live.js'), 'utf8');
  assert.match(live, /\$\('#clockReset'\)\.addEventListener\('click'/);
  assert.match(live, /rules\.clockResetPatch\(game\(\)\.match/);
});
