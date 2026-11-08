'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/tv-lineup-bar.js'), 'utf8'), vm.createContext({ window, Math, JSON, Number, String, Object, Array }));
  return window.PlacarTvLineupBarRules;
}
const plain = value => JSON.parse(JSON.stringify(value));
const player = (number, name) => ({ number, name });
const snap = (name, lines, extra = {}) => ({ name, crest: '/c.png', formation: lines.slice(1).map(line => line.length).join('-'), lines, colors: { light: '#aa0000' }, ...extra });

test('faixa de escalação: plano por time (linhas, número, nome em maiúsculas, cor), times sem jogador ficam de fora', () => {
  const { barPlan } = load();
  const plan = plain(barPlan([
    snap('FLUMINENSE', [[player(1, 'Fábio')], [player(6, 'Renê'), player(21, 'Igor Rabello')], []], { primary: '#7a0026' }),
    snap('VAZIO', [[]]),
    snap('SANTOS', [[player('', 'Diógenes')]])
  ]));
  assert.equal(plan.length, 2);
  assert.deepEqual(plan[0], { name: 'FLUMINENSE', crest: '/c.png', color: '#7a0026', secondary: '', formation: '2-0', lines: [[{ number: '1', name: 'FÁBIO' }], [{ number: '6', name: 'RENÊ' }, { number: '21', name: 'IGOR RABELLO' }]] });
  assert.equal(plan[1].color, '#aa0000', 'sem cor principal: a cor do retrato');
  assert.deepEqual(plan[1].lines, [[{ number: '', name: 'DIÓGENES' }]]);
});

test('faixa de escalação: linha do tempo (entrada, 3,2 s por linha, varredura entre linhas e entre times, saída)', () => {
  const { barPlan, timeline, IN_MS, LINE_MS, WIPE_MS, OUT_MS } = load();
  const plan = barPlan([snap('A', [[player(1, 'a')], [player(2, 'b')]]), snap('B', [[player(1, 'c')]])]);
  const { steps, end } = plain(timeline(plan));
  assert.equal(LINE_MS, 3200);
  assert.deepEqual(steps.map(step => [step.team, step.line, step.from]), [[0, 0, IN_MS], [0, 1, IN_MS + LINE_MS + WIPE_MS], [1, 0, IN_MS + 2 * (LINE_MS + WIPE_MS)]]);
  assert.equal(end, IN_MS + 3 * LINE_MS + 2 * WIPE_MS + OUT_MS);
});

test('faixa de escalação nos três modelos: o overlay liga no TV, no Geométrico e no Linha, cada um no seu desenho', () => {
  const overlay = fs.readFileSync(path.join(__dirname, '../public/js/overlay.js'), 'utf8');
  assert.match(overlay, /const lineupBarStyle = \{ tv: 'tv', geometrico: 'geo', linha: 'linha', soma: 'soma' \}\[scoreboardModule\.template\]/);
  const css = fs.readFileSync(path.join(__dirname, '../public/css/overlay.css'), 'utf8');
  for (const rule of ['.tvlb-box.is-geo .tvlb-name', '.tvlb-box.is-linha .tvlb-bar', '.tvlb-label', '.tvlb-strip']) assert.ok(css.includes(rule), rule);
});
