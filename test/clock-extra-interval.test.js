'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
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

test('período EXTRA_INTERVAL possui rótulo INT PRORROGAÇÃO e relógio vazio no Modelo 3', () => {
  const { common } = loadEnvironment();
  assert.equal(common.model3PeriodLabel('EXTRA_INTERVAL'), 'INT PRORROGAÇÃO');

  const snap = common.model3Snapshot({
    match: { period: 'EXTRA_INTERVAL', scoreHome: 1, scoreAway: 1, clock: { seconds: 105 * 60, running: false, mode: 'countup', displayMode: 'period' } }
  });
  assert.equal(snap.period, 'INT PRORROGAÇÃO');
  assert.equal(snap.clock, '');
  assert.equal(snap.added, 0);
});

test('overlay.js: EXTRA_INTERVAL tem rótulo INT PRORROGAÇÃO e é contextOnly', () => {
  const overlayCode = fs.readFileSync(path.join(projectRoot, 'public/js/overlay.js'), 'utf8');
  assert.match(overlayCode, /EXTRA_INTERVAL:\s*'INT PRORROGAÇÃO'/);
  assert.match(overlayCode, /const\s+contextOnly\s*=\s*\[[\s\S]*?'EXTRA_INTERVAL'[\s\S]*?\]\.includes\(match\.period\);/);
});

test('overlay-model3.js: trata INT PRORROGAÇÃO como barra unificada e centralizada (isSingleBar)', () => {
  const model3Code = fs.readFileSync(path.join(projectRoot, 'public/js/overlay-model3.js'), 'utf8');
  assert.match(model3Code, /isSingleBar\s*=\s*p\s*=>\s*\[['"]INTERVALO['"],\s*['"]FINAL['"],\s*['"]INT PRORROGAÇÃO['"]\]/);
  assert.match(model3Code, /isExtraInt\s*=\s*p\s*=>\s*p\s*===\s*['"]INT PRORROGAÇÃO['"]/);
  assert.match(model3Code, /singleBarHalfWidth\s*=\s*p\s*=>\s*isExtraInt\(p\)\s*\?\s*123\s*:\s*73\.4/);
  assert.match(model3Code, /FALLBACK_FONT\s*=\s*['"]"Segoe UI", Arial, sans-serif['"]/);
});
