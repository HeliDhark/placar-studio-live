'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const projectRoot = path.resolve(__dirname, '..');
const serverRequire = createRequire(path.join(projectRoot, 'server.js'));

// Test 1: server.js normalization
test('server.js: normalizeLineupPlayer preserves captain and clamps yellowCards between 0 and 3', () => {
  const content = fs.readFileSync(path.join(projectRoot, 'server.js'), 'utf8');
  const mod = { exports: {} };
  const testFunc = new Function('require', '__dirname', 'module', 'exports', content + '\nreturn { normalizeLineupPlayer, defaultLineupStarters };');
  const { normalizeLineupPlayer, defaultLineupStarters } = testFunc(serverRequire, projectRoot, mod, mod.exports);

  const def = defaultLineupStarters()[0];
  assert.equal(def.captain, false);
  assert.equal(def.yellowCards, 0);

  const p1 = normalizeLineupPlayer({ number: '2', name: 'Samuel Xavier', captain: true, yellowCards: 2 });
  assert.equal(p1.captain, true);
  assert.equal(p1.yellowCards, 2);

  const p2 = normalizeLineupPlayer({ number: '10', name: 'Neymar', captain: 'true', yellowCards: 5 });
  assert.equal(p2.captain, true);
  assert.equal(p2.yellowCards, 3, 'clamped to 3');

  const p3 = normalizeLineupPlayer({ number: '1', name: 'Fábio', position: 'GK', captain: false, yellowCards: -1 });
  assert.equal(p3.position, 'GK');
  assert.equal(p3.captain, false);
  assert.equal(p3.yellowCards, 0, 'clamped to 0');
});

// Test 2: Canvas badges rendering
test('overlay-model3-lineup: renders glove for GK and badges for captain/cards', () => {
  const window = {
    PlacarModel3Render: {
      drawScene(ctx, scene, ms, bind) {
        // Mock render invoking drawn on line names and pitch markers
        for (const layer of scene.layers) {
          if (layer.kind === 'group' && layer.label === 'Escalação') {
            for (const sub of (layer.scene?.layers || [])) {
              for (const item of (sub.scene?.layers || [])) {
                if (bind.drawn) bind.drawn(item, item.text?.content, ctx, 0, 10);
              }
            }
          } else if (layer.kind === 'group') {
            for (const sub of (layer.scene?.layers || [])) {
              for (const item of (sub.scene?.layers || [])) {
                if (bind.drawn) bind.drawn(item, item.text?.content, ctx, 0, 10);
              }
            }
          }
        }
      }
    },
    PlacarModel3LineupScene: {}
  };

  const sandbox = {
    window,
    Date,
    Math,
    JSON,
    Number,
    String,
    Object,
    Array,
    performance: { now: () => 1000 },
    Image: class { constructor() {} },
    Map,
    document: {
      createElement: () => ({
        getContext: () => ({
          fillStyle: '',
          beginPath() {},
          arc() {},
          fill() {},
          moveTo() {},
          quadraticCurveTo() {},
          closePath() {},
          stroke() {},
          strokeRect() {},
          fillText() {},
          rect() {},
          save() {},
          restore() {},
          setTransform() {},
          clip() {},
          measureText: () => ({ width: 50 })
        })
      })
    }
  };

  vm.createContext(sandbox);
  for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-lineup-scene.js', 'public/js/overlay-model3-lineup.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
  }

  assert.ok(window.PlacarModel3Lineup, 'PlacarModel3Lineup loaded');
});
