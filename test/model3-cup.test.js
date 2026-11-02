'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const plain = value => JSON.parse(JSON.stringify(value));

// Telas da copa num ambiente simulado: canvas falso que guarda os textos, tempo acelerado 100×.
function loadCup(extraFiles = [], win = {}) {
  const texts = [];
  const context2d = new Proxy({}, { get: (target, name) => name in target ? target[name]
    : name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
      : name === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 7 })
        : name === 'createLinearGradient' ? () => ({ addColorStop() {} })
          : name === 'fillText' ? text => texts.push(String(text)) : () => {},
  set: (target, name, value) => { target[name] = value; return true; } });
  const element = { width: 1920, height: 1080, style: {}, getContext: () => context2d };
  Object.assign(win, { PlacarModel3: { fontHooks: { font: () => 'Arial', weight: () => '' }, ...(win.PlacarModel3 || {}) } });
  const box = { window: win, document: { createElement: () => element }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 4), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, WeakMap, Promise, JSON, Date };
  vm.createContext(box);
  for (const file of ['public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/overlay-model3-cup.js', ...extraFiles]) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), box, { filename: file });
  }
  const cup = win.PlacarModel3Cup;
  cup.mount({ appendChild() {}, style: {} });
  cup.setTimeScale(0.01);
  return { cup, texts, win };
}

const slot = (abbr, score, extra = {}) => ({ teamId: abbr.toLowerCase(), abbr, crest: '', primary: '#c8102e', score, aggregate: '', penalties: '', ...extra });
const pair = (id, home, away) => ({ id, home, away });
const bracket = () => ({ kind: 'bracket', title: 'COPA DO BRASIL', phaseTitle: 'SEMIFINAL',
  ties: { qf: [pair('qf_1', slot('FLA', '2', { aggregate: '3' }), slot('GRE', '1', { aggregate: '1' })), pair('qf_2', null, null), pair('qf_3', null, null), pair('qf_4', null, null)],
    sf: [pair('sf_1', slot('FLA', ''), null), pair('sf_2', null, null)], final: [pair('final_1', null, null)] } });
const list = count => ({ kind: 'phase', title: 'COPA', phaseTitle: 'OITAVAS DE FINAL', pages: [Array.from({ length: count }, (_, i) => pair('r16_' + (i + 1), slot('AAA', '1'), slot('BBB', '0')))] });

test('chave: título, fase, siglas e números do confronto; blocos vazios sem texto', () => {
  const { cup, texts } = loadCup();
  cup.drawAt(bracket(), cup.timing(bracket()).inEnd);
  ['COPA DO BRASIL', 'SEMIFINAL', 'FLA', 'GRE', '2', '3', '1'].forEach(text => assert.ok(texts.includes(text), text));
  assert.ok(!texts.includes('CAS') && !texts.includes('FOR'), 'sem sigla de exemplo');
  assert.ok(!texts.includes('QUARTAS DE FINAL'));
});

test('chave: ordem de entrada e tempo final', () => {
  const { cup } = loadCup();
  const elements = plain(cup.layoutFor(bracket()).elements);
  assert.deepEqual(elements.map(item => item.key), ['background', 'qf_1', 'qf_2', 'qf_3', 'qf_4', 'sf_1', 'sf_2', 'final_1']);
  assert.deepEqual(elements.map(item => item.start), [0, 300, 390, 480, 570, 660, 750, 840]);
  assert.equal(cup.timing(bracket()).inEnd, 1290);
  assert.equal(elements[1].rects[0].dir, 'ltr');
  assert.equal(elements[3].rects[0].dir, 'rtl', 'quartas 3 do lado direito');
});

test('lista: uma coluna centrada até 8; duas colunas acima disso', () => {
  const { cup } = loadCup();
  const centers = count => plain(cup.layoutFor(list(count)).elements).slice(1).map(item => Math.round((Math.min(...item.rects.map(r => r.x0)) + Math.max(...item.rects.map(r => r.x1))) / 2));
  assert.ok(centers(4).every(x => Math.abs(x - 960) <= 2), String(centers(4)));
  const ten = centers(10);
  assert.ok(ten.slice(0, 8).every(x => Math.abs(x - 520) <= 2) && ten.slice(8).every(x => Math.abs(x - 1400) <= 2), String(ten));
  const elements = plain(cup.layoutFor(list(2)).elements);
  assert.deepEqual(elements[1].rects.map(r => r.dir), ['ltr', 'rtl'], 'mandante cresce para a direita, visitante para a esquerda');
});

test('lista: textos dos confrontos e da fase', () => {
  const { cup, texts } = loadCup();
  cup.drawAt(list(3), cup.timing(list(3)).inEnd);
  ['COPA', 'OITAVAS DE FINAL', 'AAA', 'BBB'].forEach(text => assert.ok(texts.includes(text), text));
  assert.equal(texts.filter(text => text === 'AAA').length, 4, '3 siglas + 1 sigla de reserva no lugar do escudo (desenhada uma vez)');
  assert.ok(!texts.includes('QUARTAS') && !texts.includes('SEMIFINAL'), 'sem rótulos de coluna da chave');
});

test('ciclo: entra, para, esmaece e chama onDone; Fixa fica parada', async () => {
  const { cup } = loadCup();
  let done = false;
  cup.start(bracket(), { seconds: 4 }, () => { done = true; });
  assert.equal(cup.debug().phase, 'in');
  const started = Date.now();
  while (!done && Date.now() - started < 3000) await wait(5);
  assert.equal(done, true);
  cup.start(bracket(), { seconds: 4, fixed: true }, () => {});
  while (cup.debug().phase !== 'hold' && Date.now() - started < 6000) await wait(5);
  await wait(80);
  assert.equal(cup.debug().phase, 'hold');
  cup.stop(false);
  assert.equal(cup.active(), false);
});

function loadCupLink() {
  const calls = [];
  const win = { PlacarModel3: { hide: done => { calls.push('hide'); done(); }, suspend: value => calls.push('suspend:' + value), playGoal: side => calls.push('goal:' + side) } };
  const { cup } = loadCup(['public/js/knockout.js', 'public/js/model3-cup-link.js'], win);
  cup.start = (snapshot, options, onDone) => { calls.push(`start:${snapshot.kind}:${Boolean(options.instant)}`); win.cupDone = onDone; };
  cup.stop = () => calls.push('stop');
  const catalog = { teams: [], competitions: [{ id: 'copa', name: 'Copa', knockout: { enabled: true, startPhase: 'qf', legs: {}, thirdPlace: false, ties: {} } }] };
  return { link: win.PlacarModel3CupLink.create({}), calls, catalog, game: { id: 'g1' }, win };
}

test('ligação: primeira leitura só anota; Fixa volta parada; bloqueio e gol guardado', () => {
  const { link, calls, catalog, game, win } = loadCupLink();
  const req = extra => ({ id: 7, action: 'show', competitionId: 'copa', kind: 'bracket', phase: '', tieIds: [], seconds: 8, fixed: false, ...extra });
  link.update(req(), game, 'tv', { catalog });
  assert.deepEqual(plain(calls), [], 'primeira leitura');
  link.update(req({ id: 8 }), game, 'tv', { catalog, blocked: true });
  assert.deepEqual(plain(calls), [], 'bloqueada');
  link.update(req({ id: 9 }), game, 'tv', { catalog });
  assert.deepEqual(plain(calls), ['hide', 'suspend:true', 'start:bracket:false']);
  assert.equal(link.busy(), true);
  assert.equal(link.goal('home', 0, 1), true, 'gol guardado com a copa no ar');
  win.cupDone();
  assert.deepEqual(plain(calls).slice(3), ['suspend:false', 'goal:home'], 'placar volta e o gol toca');
  assert.equal(link.busy(), false);
  const fresh = loadCupLink();
  fresh.link.update(req({ id: 3, fixed: true }), fresh.game, 'tv', { catalog: fresh.catalog });
  assert.deepEqual(plain(fresh.calls), ['suspend:true', 'start:bracket:true'], 'Fixa volta parada, sem tocar a saída do placar');
});

test('ligação: placar ao vivo entra no confronto da chave', () => {
  const { link, catalog, win } = loadCupLink();
  const shots = [];
  win.PlacarModel3Cup.start = (snapshot, options, onDone) => { shots.push(snapshot); };
  catalog.teams = [{ id: 'a', abbr: 'AAA' }, { id: 'b', abbr: 'BBB' }];
  catalog.competitions[0].knockout.ties = { qf: [{ id: 'qf_1', homeId: 'a', awayId: 'b', leg1: null, leg2: null, penalties: null, winnerId: '' }] };
  const game = { id: 'g1', match: { catalogCompetitionId: 'copa', period: 'FIRST_HALF', scoreHome: 2, scoreAway: 1 }, teams: { home: { catalogTeamId: 'a' }, away: { catalogTeamId: 'b' } }, penalties: { rounds: [] } };
  const req = id => ({ id, action: 'show', competitionId: 'copa', kind: 'bracket', phase: '', tieIds: [], seconds: 8, fixed: false });
  link.update(req(1), game, 'tv', { catalog });
  link.update(req(2), game, 'tv', { catalog });
  assert.equal(shots.length, 1);
  assert.equal(shots[0].ties.qf[0].home.score, '2');
  assert.equal(shots[0].ties.qf[0].away.score, '1');
});

test('ligação: chave completa vai para a tela nova do Modelo TV (e é ela que sai)', () => {
  const { link, calls, catalog, game, win } = loadCupLink();
  const full = [];
  win.PlacarTvBracket = { start: (snapshot, options, onDone) => { full.push(snapshot.kind); win.fullDone = onDone; }, stop: animated => full.push('stop:' + animated) };
  catalog.competitions[0].knockout.startPhase = 'r16';
  const req = (id, extra) => ({ id, action: 'show', competitionId: 'copa', kind: 'full', phase: '', tieIds: [], seconds: 8, fixed: false, ...extra });
  link.update(req(1), game, 'tv', { catalog });
  link.update(req(2), game, 'tv', { catalog });
  assert.deepEqual(plain(full), ['full']);
  assert.equal(calls.some(call => String(call).startsWith('start:')), false, 'a chave do pacote não entra');
  link.update(req(3, { action: 'hide' }), game, 'tv', { catalog });
  assert.deepEqual(plain(full), ['full', 'stop:true'], 'Retirar tira a tela nova');
  win.fullDone();
  assert.equal(link.busy(), false);
});
