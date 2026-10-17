'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Apresentação dos times num ambiente simulado: canvas falso que guarda os textos, tempo acelerado 100×.
function loadIntro() {
  const texts = [];
  const context2d = new Proxy({}, { get: (target, name) => name in target ? target[name]
    : name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
      : name === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 7 })
        : name === 'createLinearGradient' ? () => ({ addColorStop() {} })
          : name === 'fillText' ? text => texts.push(String(text)) : () => {},
  set: (target, name, value) => { target[name] = value; return true; } });
  const canvas = () => ({ width: 1920, height: 1080, getContext: () => context2d });
  const win = { PlacarModel3: { canvas: () => canvas(), fontHooks: { font: () => 'Arial', weight: () => '' } } };
  const box = { window: win, document: { createElement: canvas }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 4), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise, JSON, Date };
  vm.createContext(box);
  for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/overlay-model3-intro.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), box, { filename: file });
  }
  win.PlacarModel3Intro.setTimeScale(0.01);
  return { win, intro: win.PlacarModel3Intro, texts };
}

function snapshotFor(win, match = { competitionLogo: '', round: 'Rodada 12', stadium: 'Maracanã', city: 'Rio de Janeiro' }) {
  return win.Placar.model3IntroSnapshot({ match, teams: { home: { name: 'Flamengo', abbr: 'FLA', primary: '#ff1e1e' }, away: { name: 'Corinthians', abbr: 'COR', primary: '#3e3c40' } } });
}

test('apresentação pelo tempo: entra, para e sai e chama onDone', async () => {
  const { win, intro } = loadIntro();
  let done = false;
  intro.start(snapshotFor(win), { seconds: 8, fixed: false }, () => { done = true; });
  assert.equal(intro.debug().phase, 'in');
  await wait(45);
  assert.equal(intro.debug().phase, 'hold');
  await wait(120);
  assert.equal(done, true);
  assert.equal(intro.active(), false);
});

test('apresentação fixa: fica parada até Retirar, então sai', async () => {
  const { win, intro } = loadIntro();
  let done = false;
  intro.start(snapshotFor(win), { seconds: 8, fixed: true }, () => { done = true; });
  await wait(250);
  assert.equal(intro.debug().phase, 'hold');
  intro.stop(true);
  assert.equal(intro.debug().phase, 'out');
  await wait(60);
  assert.equal(done, true);
});

test('apresentação instantânea (overlay recarregado com Fixa): começa parada', () => {
  const { win, intro } = loadIntro();
  intro.start(snapshotFor(win), { seconds: 8, fixed: true, instant: true }, () => {});
  assert.equal(intro.debug().phase, 'hold');
});

test('Retirar durante a entrada: sai logo depois dela, sem parar', async () => {
  const { win, intro } = loadIntro();
  let done = false;
  intro.start(snapshotFor(win), { seconds: 60, fixed: false }, () => { done = true; });
  intro.stop(true);
  assert.equal(intro.debug().phase, 'in');
  await wait(90);
  assert.equal(done, true);
});

test('stop(false) some na hora e chama onDone', () => {
  const { win, intro } = loadIntro();
  let done = false;
  intro.start(snapshotFor(win), { seconds: 8 }, () => { done = true; });
  intro.stop(false);
  assert.equal(done, true);
  assert.equal(intro.active(), false);
});

test('textos da apresentação (linhas do tempo reais); campos vazios somem', () => {
  const { win, intro, texts } = loadIntro();
  intro.drawAt(snapshotFor(win), 4000);
  for (const text of ['FLAMENGO', 'CORINTHIANS', 'X', 'MARACANÃ', 'RIO DE JANEIRO', 'RODADA 12']) assert.ok(texts.includes(text), `${text}: ${texts.join('|')}`);
  for (const original of ['CASA', 'FORA', 'ESTÁDIO', 'CIDADE', 'RODADA/FASE ELIMINAR']) assert.equal(texts.includes(original), false, original);
  texts.length = 0;
  intro.drawAt(snapshotFor(win, {}), 4000);
  assert.ok(texts.includes('FLAMENGO'));
  for (const original of ['ESTÁDIO', 'CIDADE', 'RODADA/FASE ELIMINAR', 'MARACANÃ']) assert.equal(texts.includes(original), false, original);
});

test('faixas atrás dos escudos nas cores dos times (casa à esquerda, visitante à direita)', () => {
  const { win, intro } = loadIntro();
  const stops = [];
  const element = win.PlacarModel3.canvas();
  const base = element.getContext('2d');
  const recording = new Proxy(base, { get: (target, name) => name === 'createLinearGradient' ? () => { const list = []; stops.push(list); return { addColorStop: (offset, color) => list.push(color) }; } : target[name] });
  win.PlacarModel3.canvas = () => ({ width: 1920, height: 1080, getContext: () => recording });
  const snapshot = snapshotFor(win);
  intro.drawAt(snapshot, 1300);
  const css = value => win.PlacarModel3Render.argbToCss(`#ff${value.slice(1)}`);
  const home = snapshot.home.colors;
  const away = snapshot.away.colors;
  assert.ok(stops.some(list => list[0] === css(home.dark) && list[1] === css(home.light)), JSON.stringify(stops));
  assert.ok(stops.some(list => list[0] === css(away.light) && list[1] === css(away.dark)), JSON.stringify(stops));
});
