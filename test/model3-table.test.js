'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Tabelas num ambiente simulado: canvas falso que guarda textos e cores, tempo acelerado 100×.
function loadTable() {
  const texts = [];
  const fills = [];
  const context2d = new Proxy({}, { get: (target, name) => name in target ? target[name]
    : name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
      : name === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 7 })
        : name === 'createLinearGradient' ? () => ({ addColorStop() {} })
          : name === 'fillText' ? text => texts.push(String(text))
            : name === 'fill' ? () => fills.push(String(target.fillStyle)) : () => {},
  set: (target, name, value) => { target[name] = value; return true; } });
  const element = { width: 1920, height: 1080, style: {}, getContext: () => context2d };
  const win = { PlacarModel3: { fontHooks: { font: () => 'Arial', weight: () => '' } } };
  const box = { window: win, document: { createElement: () => element }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 4), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, WeakMap, Promise, JSON, Date };
  vm.createContext(box);
  for (const file of ['public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/overlay-model3-table.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), box, { filename: file });
  }
  const table = win.PlacarModel3Table;
  table.mount({ appendChild() {}, style: {} });
  table.setTimeScale(0.01);
  return { table, texts, fills, argb: value => value };
}

const line = (position, abbr, name, extra = {}) => ({ position, abbr, name, p: 30 - position, j: 10, w: 9 - position, sg: 12 - position, gf: 20 + position, color: position <= 4 ? '#17bc4b' : '', guaranteed: false, ...extra });
const snapshot = (kind, pages) => ({ kind, title: 'BRASILEIRÃO', pages });

test('mini pelo tempo: entra, para, sai e chama onDone', async () => {
  const { table } = loadTable();
  let done = false;
  table.start(snapshot('mini', [[line(1, 'FLA', 'Flamengo')]]), { seconds: 8 }, () => { done = true; });
  assert.equal(table.debug().phase, 'in');
  await wait(40);
  assert.equal(table.debug().phase, 'hold');
  await wait(140);
  assert.equal(done, true);
  assert.equal(table.active(), false);
});

test('várias páginas: cada uma fica o tempo pedido e a seguinte entra', async () => {
  const { table } = loadTable();
  table.start(snapshot('mini', [[line(1, 'FLA', 'Flamengo')], [line(11, 'BAH', 'Bahia')]]), { seconds: 3 }, () => {});
  assert.equal(table.debug().page, 0);
  await wait(70);
  assert.equal(table.debug().page, 1);
});

test('completa: entra, fica fixa até Retirar e esmaece', async () => {
  const { table } = loadTable();
  let done = false;
  table.start(snapshot('full', [[line(1, 'FLA', 'Flamengo')]]), { seconds: 8, fixed: true }, () => { done = true; });
  await wait(60);
  assert.equal(table.debug().phase, 'hold');
  table.stop(true);
  assert.equal(table.debug().phase, 'out');
  await wait(30);
  assert.equal(done, true);
});

test('textos da mini (linhas do tempo reais): sigla, P, J e posição; linhas a mais somem', () => {
  const { table, texts } = loadTable();
  table.drawAt(snapshot('mini', [[line(1, 'FLA', 'Flamengo'), line(2, 'PAL', 'Palmeiras'), line(14, 'BOT', 'Botafogo', { guaranteed: true, color: '#0c70b3' })]]), 6000);
  for (const text of ['FLA', 'PAL', 'BOT', 'BRASILEIRÃO', '1', '2', '29', '28', '16', '10']) assert.ok(texts.includes(text), `${text}: ${texts.join('|')}`);
  assert.ok(texts.includes('14•'), 'vaga garantida marcada junto da posição');
  assert.equal(texts.includes('CLU'), false);
  assert.equal(texts.includes('00'), false);
  assert.equal(texts.includes('4'), false, 'a linha 4 do pacote não aparece');
});

test('textos da completa (linhas do tempo reais): nome, P, J, V, SG e GP', () => {
  const { table, texts } = loadTable();
  table.drawAt(snapshot('full', [[line(1, 'FLA', 'Flamengo'), line(2, 'PAL', 'Palmeiras')]]), 1900);
  for (const text of ['FLAMENGO', 'PALMEIRAS', 'BRASILEIRÃO', '29', '10', '8', '11', '21']) assert.ok(texts.includes(text), `${text}: ${texts.join('|')}`);
  assert.equal(texts.includes('NOME DO TIME'), false);
  assert.equal(texts.includes('3'), false, 'linhas a mais escondidas');
});
