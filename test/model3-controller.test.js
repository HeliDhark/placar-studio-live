'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Controlador do modelo 3 num ambiente simulado: canvas falso e projetos curtos (poucos ms).
function loadController() {
  const context2d = new Proxy({}, { get: (target, name) => name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : name === 'measureText' ? () => ({ width: 10 }) : () => {} , set: () => true });
  const scene = duration => ({ width: 1920, height: 1080, duration, layers: [] });
  const window = {
    PlacarModel3Timelines: {
      placar: scene(5), entrando: scene(15), fechando: scene(10), aberto: scene(10020),
      golCasa: scene(200), golFora: scene(200), golJogadorCasa: scene(5000), golJogadorFora: scene(5000)
    }
  };
  const document = {
    createElement: () => ({ width: 0, height: 0, className: '', getContext: () => context2d }),
    fonts: { add() {} }
  };
  const sandbox = { window, document, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 1), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise };
  vm.createContext(sandbox);
  for (const file of ['public/js/model3-render.js', 'public/js/overlay-model3.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
  }
  const model3 = window.PlacarModel3;
  model3.mount({ appendChild() {}, style: {}, hidden: true });
  const team = { abbr: 'CAS', name: 'CASA', crest: '', score: 1, redCards: 0, colors: { light: '#ffffff', dark: '#000000', strip: '#888888', shine: '#999999' } };
  model3.render({ home: { ...team }, away: { ...team, abbr: 'FOR' }, period: '1T', clock: '00:00', added: 0, competition: '', penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 } }, {});
  return model3;
}

test('gol durante a entrada espera e depois toca o projeto do lado', async () => {
  const model3 = loadController();
  model3.show();
  model3.playGoal('away', 0, 1);
  assert.equal(model3.debug().playing, 'entrando');
  assert.equal(model3.debug().goals, 1);
  await wait(60);
  assert.equal(model3.debug().playing, 'golFora');
  assert.equal(model3.debug().goals, 0);
  await wait(260);
  assert.equal(model3.debug().playing, null);
  assert.equal(model3.debug().steady, 'placar');
});

test('dois gols seguidos tocam em sequência', async () => {
  const model3 = loadController();
  model3.show();
  await wait(60);
  model3.playGoal('home', 0, 1);
  model3.playGoal('home', 1, 2);
  assert.equal(model3.debug().playing, 'golCasa');
  assert.equal(model3.debug().goals, 1);
  await wait(230);
  assert.equal(model3.debug().playing, 'golCasa');
  assert.equal(model3.debug().goals, 0);
});

test('cancelGoals limpa a fila e interrompe o gol', async () => {
  const model3 = loadController();
  model3.show();
  await wait(60);
  model3.playGoal('home', 0, 1);
  model3.playGoal('away', 0, 1);
  model3.cancelGoals();
  assert.equal(model3.debug().playing, null);
  assert.equal(model3.debug().goals, 0);
  assert.equal(model3.debug().steady, 'placar');
});

test('testar gol toca sem trocar o número e não toca com o placar retirado', async () => {
  const model3 = loadController();
  model3.testGoal('home');
  assert.equal(model3.debug().goals, 0);
  model3.show();
  await wait(60);
  model3.testGoal('home');
  assert.equal(model3.debug().playing, 'golCasa');
  assert.deepEqual(JSON.parse(JSON.stringify(model3.debug().goal)), { side: 'home', before: 1, after: 1 });
});

test('autor do gol: ignorado com o placar retirado e tocado em trechos depois da entrada', async () => {
  const model3 = loadController();
  model3.playScorer('home', { number: '10', name: 'Arrascaeta', photo: '' });
  assert.equal(model3.debug().goals, 0);
  assert.equal(model3.debug().playing, null);
  model3.show();
  await wait(60);
  model3.playScorer('home', { number: '10', name: 'Arrascaeta', photo: '' });
  assert.equal(model3.debug().playing, 'golJogadorCasa');
  assert.deepEqual(JSON.parse(JSON.stringify(model3.debug().goal)), { side: 'home', before: 1, after: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(model3.debug().segments)), [[0, 1550], [3800, 5000]]);
});

test('autor do gol espera o gol que está tocando', async () => {
  const model3 = loadController();
  model3.show();
  await wait(60);
  model3.playGoal('away', 0, 1);
  model3.playScorer('away', { number: '9', name: 'Flaco', photo: '' });
  assert.equal(model3.debug().playing, 'golFora');
  assert.equal(model3.debug().goals, 1);
  await wait(260);
  assert.equal(model3.debug().playing, 'golJogadorFora');
});
