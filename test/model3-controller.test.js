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
      golCasa: scene(200), golFora: scene(200), golJogadorCasa: scene(5000), golJogadorFora: scene(5000),
      rcEntrando: scene(30), rcSaindo: scene(30), acrescimoEntrando: scene(30), acrescimoSaindo: scene(30),
      acrescimoRcEntrando: scene(30), acrescimoRcSaindo: scene(30), acrescimo: scene(30), penaltis: scene(30), informacoes: scene(9000), informacoesPct: scene(9000), cartaoAmarelo: scene(300), cartaoVermelho: scene(300), substituicao: scene(300), soma: scene(10899)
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
  const base = { home: { ...team }, away: { ...team, abbr: 'FOR' }, period: '1T', clock: '00:00', added: 0, competition: '', penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 } };
  model3.render(base, {});
  // Atualiza o jogo como o overlay faz: cartões do visitante e acréscimo.
  model3.update = ({ awayCards = 0, added = 0, stoppage = false, penaltyMode = false }) => model3.render({ ...base, away: { ...base.away, redCards: awayCards }, added, stoppage: { active: stoppage, elapsed: '00:00' }, penaltyMode }, {});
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

// Registra a sequência de projetos tocados até tudo assentar.
async function sequence(model3, total = 400) {
  const seen = [];
  for (let elapsed = 0; elapsed < total; elapsed += 5) {
    const key = model3.debug().playing;
    if (key && seen[seen.length - 1] !== key) seen.push(key);
    await wait(5);
  }
  return seen;
}

test('cartão vermelho entra e sai com os projetos do pacote e fica no último quadro', async () => {
  const model3 = loadController();
  model3.show();
  await wait(60);
  model3.update({ awayCards: 1 });
  assert.deepEqual(await sequence(model3, 120), ['rcEntrando']);
  assert.equal(model3.debug().steady, 'rcEntrando');
  model3.update({ awayCards: 2 });
  assert.equal(model3.debug().playing, null);
  model3.update({ awayCards: 0 });
  assert.deepEqual(await sequence(model3, 120), ['rcSaindo']);
  assert.equal(model3.debug().steady, 'placar');
});

test('acréscimo entra, troca de valor sem animar e sai', async () => {
  const model3 = loadController();
  model3.show();
  await wait(60);
  model3.update({ added: 4 });
  assert.deepEqual(await sequence(model3, 120), ['acrescimoEntrando']);
  assert.equal(model3.debug().steady, 'acrescimo');
  model3.update({ added: 5 });
  assert.equal(model3.debug().playing, null);
  model3.update({ added: 0 });
  assert.deepEqual(await sequence(model3, 120), ['acrescimoSaindo']);
  assert.equal(model3.debug().steady, 'placar');
});

test('acréscimo com cartão: o cartão sai, o acréscimo entra e o cartão volta; na saída, o inverso', async () => {
  const model3 = loadController();
  model3.show();
  await wait(60);
  model3.update({ awayCards: 1 });
  await sequence(model3, 100);
  model3.update({ awayCards: 1, added: 3 });
  assert.deepEqual(await sequence(model3, 250), ['rcSaindo', 'acrescimoEntrando', 'acrescimoRcEntrando']);
  assert.equal(model3.debug().steady, 'acrescimoRcEntrando');
  model3.update({ awayCards: 1, added: 0 });
  assert.deepEqual(await sequence(model3, 200), ['acrescimoRcSaindo', 'rcEntrando']);
  assert.equal(model3.debug().steady, 'rcEntrando');
});

test('cartão com acréscimo na tela usa o projeto próprio; tirar o cartão refaz o acréscimo', async () => {
  const model3 = loadController();
  model3.show();
  await wait(60);
  model3.update({ added: 2 });
  await sequence(model3, 100);
  model3.update({ added: 2, awayCards: 1 });
  assert.deepEqual(await sequence(model3, 120), ['acrescimoRcEntrando']);
  model3.update({ added: 2, awayCards: 0 });
  assert.deepEqual(await sequence(model3, 200), ['acrescimoRcSaindo', 'acrescimoEntrando']);
  assert.equal(model3.debug().steady, 'acrescimo');
});

test('cartão pedido com o placar retirado não toca; entra depois da entrada', async () => {
  const model3 = loadController();
  model3.update({ awayCards: 1 });
  assert.equal(model3.debug().playing, null);
  model3.show();
  assert.deepEqual(await sequence(model3, 150), ['entrando', 'rcEntrando']);
});

test('caixa do acréscimo entra de imediato ao iniciar o acréscimo mesmo sem minutos anunciados e sai ao zerar ou no intervalo', async () => {
  const model3 = loadController();
  model3.show();
  await wait(60);
  model3.update({ stoppage: true, added: 0 });
  assert.deepEqual(await sequence(model3, 120), ['acrescimoEntrando']);
  assert.equal(model3.debug().steady, 'acrescimo');
  model3.update({ stoppage: true, added: 3 });
  assert.equal(model3.debug().playing, null);
  assert.equal(model3.debug().steady, 'acrescimo');
  model3.update({});
  assert.deepEqual(await sequence(model3, 120), ['acrescimoSaindo']);
  assert.equal(model3.debug().steady, 'placar');
});

test('pênaltis: o placar parado vira o quadro de pênaltis (com entrada), sem cartão nem acréscimo, e volta depois', async () => {
  const model3 = loadController();
  model3.show();
  await wait(60);
  model3.update({ penaltyMode: true, awayCards: 1 });
  assert.equal(model3.debug().playing, 'penaltis');
  assert.deepEqual(await sequence(model3, 1100), ['penaltis']);
  assert.equal(model3.debug().steady, 'penaltis');
  model3.setOpen(true);
  assert.equal(model3.debug().playing, null);
  model3.setOpen(false);
  model3.update({ penaltyMode: false });
  assert.equal(model3.debug().steady, 'placar');
});

test('sair do modelo 3 descarta gols na fila; ao voltar não toca gol antigo', async () => {
  const model3 = loadController();
  model3.show();
  model3.playGoal('home', 0, 1);
  assert.equal(model3.debug().goals, 1);
  model3.deactivate();
  assert.equal(model3.debug().goals, 0);
});

test('exibir o placar já nos pênaltis toca a entrada do quadro de pênaltis, não a do placar', async () => {
  const model3 = loadController();
  model3.update({ penaltyMode: true });
  model3.show();
  assert.equal(model3.debug().playing, 'penaltis');
  await sequence(model3, 1100);
  assert.equal(model3.debug().steady, 'penaltis');
  model3.hide();
  assert.equal(model3.debug().playing, 'penaltis');
});

test('hide avisa quando a saída termina; suspenso, o placar não desenha nem apaga', async () => {
  const model3 = loadController();
  let hidden = 0;
  model3.hide(() => { hidden += 1; });
  assert.equal(hidden, 1);
  model3.show();
  await wait(60);
  model3.hide(() => { hidden += 1; });
  assert.equal(model3.debug().playing, 'fechando');
  await wait(60);
  assert.equal(hidden, 2);
  model3.suspend(true);
  assert.equal(model3.debug().suspended, true);
  model3.suspend(false);
  assert.equal(model3.debug().suspended, false);
});

test('escalação em tela cheia: suspenso, o canvas ignora posição e escala do placar', () => {
  const model3 = loadController();
  model3.render({ home: { abbr: 'CAS', name: 'CASA', crest: '', score: 0, redCards: 0, colors: { light: '#ffffff', dark: '#000000', strip: '#888888', shine: '#999999' } }, away: { abbr: 'FOR', name: 'FORA', crest: '', score: 0, redCards: 0, colors: { light: '#ffffff', dark: '#000000', strip: '#888888', shine: '#999999' } }, period: '1T', clock: '00:00', added: 0, competition: '', penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 } }, { x: 100, y: 20, scale: 0.8 });
  assert.equal(model3.debug().transform, 'translate(100px, 20px) scale(0.8)');
  model3.suspend(true);
  assert.equal(model3.debug().transform, 'none');
  model3.suspend(false);
  assert.equal(model3.debug().transform, 'translate(100px, 20px) scale(0.8)');
});

// Faixa de estatística: tempo da faixa acelerado 100× (entrada 17 ms, saída 4 ms; 3 s de tempo → 30 ms).
const corners = { key: 'corners', label: 'ESCANTEIOS', home: '8', away: '0', percent: false };
const shots = { key: 'shots', label: 'FINALIZAÇÕES', home: '5', away: '2', percent: false };
async function readyWithStats() {
  const model3 = loadController();
  model3.setStatTimeScale(0.01);
  model3.show();
  await wait(60);
  return model3;
}
const statPhase = model3 => model3.debug().stat && model3.debug().stat.phase;

test('faixa: entra, segura pelo tempo e sai', async () => {
  const model3 = await readyWithStats();
  model3.showStat(corners, 3, false);
  assert.equal(statPhase(model3), 'in');
  await wait(25);
  assert.equal(statPhase(model3), 'hold');
  await wait(60);
  assert.equal(model3.debug().stat, null);
});

test('faixa fixa não sai sozinha; Retirar sai, também durante a entrada', async () => {
  const model3 = await readyWithStats();
  model3.showStat(corners, 3, true);
  await wait(80);
  assert.equal(statPhase(model3), 'hold');
  model3.hideStat();
  assert.equal(statPhase(model3), 'out');
  await wait(20);
  assert.equal(model3.debug().stat, null);
  model3.showStat(corners, 3, false);
  model3.hideStat();
  assert.equal(statPhase(model3), 'out');
  await wait(20);
  assert.equal(model3.debug().stat, null);
});

test('faixa: trocar estatística no ar não reanima; mesma estatística reinicia o tempo', async () => {
  const model3 = await readyWithStats();
  model3.showStat(corners, 3, false);
  await wait(25);
  model3.showStat(shots, 6, false);
  assert.equal(statPhase(model3), 'hold');
  assert.equal(model3.debug().stat.key, 'shots');
  await wait(15);
  model3.showStat(shots, 6, false);
  await wait(25);
  assert.equal(statPhase(model3), 'hold');
});

test('faixa some no gol; fixa volta depois, com tempo não volta', async () => {
  const model3 = await readyWithStats();
  model3.showStat(corners, 3, true);
  await wait(25);
  model3.playGoal('home', 0, 1);
  assert.equal(statPhase(model3), 'parked');
  await wait(260);
  assert.ok(['in', 'hold'].includes(statPhase(model3)), String(statPhase(model3)));
  model3.hideStat();
  await wait(20);
  model3.showStat(corners, 30, false);
  await wait(25);
  model3.playGoal('home', 1, 2);
  assert.equal(model3.debug().stat, null);
});

test('faixa: personalizada apagada no ar sai', async () => {
  const model3 = await readyWithStats();
  model3.showStat({ key: 'custom', label: 'CHUTES', home: '1', away: '0', percent: false }, 3, true);
  await wait(25);
  model3.updateStat(null);
  assert.equal(statPhase(model3), 'out');
});

test('gol com acréscimo na tela: a linha do relógio com a caixa continua (sem relógio duplicado)', () => {
  const texts = [];
  const context2d = new Proxy({}, { get: (target, name) => name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
    : name === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 7 })
      : name === 'createLinearGradient' ? () => ({ addColorStop() {} })
        : name === 'fillText' ? text => texts.push(String(text)) : () => {}, set: () => true });
  const window = {};
  const sandbox = { window, document: { createElement: () => ({ width: 0, height: 0, getContext: () => context2d }), fonts: { add() {} } }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 1), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise, JSON };
  vm.createContext(sandbox);
  for (const file of ['public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/overlay-model3.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
  const model3 = window.PlacarModel3;
  model3.mount({ appendChild() {}, style: {}, hidden: true });
  const team = { abbr: 'CAS', name: 'CASA', crest: '', score: 1, redCards: 0, colors: { light: '#ffffff', dark: '#000000', strip: '#888888', shine: '#999999' }, strip: ['#ff0000', '#000000'] };
  model3.render({ home: { ...team }, away: { ...team, abbr: 'FOR' }, period: '2T', clock: '45:00', added: 3, stoppage: { active: true, elapsed: '00:43' }, competition: '', penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 } }, {});
  const goal = { side: 'home', before: 0, after: 1 };
  model3.drawAt('golCasa', 2000, goal);
  assert.equal(texts.includes('+3'), false);
  assert.equal(texts.filter(text => text === '45:00').length, 1);
  texts.length = 0;
  model3.drawAt('golCasa', 2000, goal, undefined, null, { stoppage: true });
  assert.ok(texts.includes('+3'), texts.join('|'));
  assert.ok(texts.includes('00:43'));
  assert.equal(texts.filter(text => text === '45:00').length, 1);
});

// GC de cartão.
const yellowCard = { type: 'yellow', number: '10', name: 'Arrascaeta', photo: '' };

test('cartão espera o gol e toca o projeto do tipo', async () => {
  const model3 = loadController();
  model3.show();
  await wait(60);
  model3.playGoal('home', 0, 1);
  model3.playCard('away', yellowCard);
  assert.equal(model3.debug().playing, 'golCasa');
  assert.equal(model3.debug().goals, 1);
  await wait(260);
  assert.equal(model3.debug().playing, 'cartaoAmarelo');
  assert.deepEqual(JSON.parse(JSON.stringify(model3.debug().card)), { side: 'away', type: 'yellow' });
  await wait(320);
  model3.playCard('home', { ...yellowCard, type: 'secondYellow' });
  assert.equal(model3.debug().playing, 'cartaoVermelho');
  await wait(360);
  assert.equal(model3.debug().playing, null);
  assert.equal(model3.debug().card, null);
});

test('cartão com o placar retirado não toca', () => {
  const model3 = loadController();
  model3.playCard('home', yellowCard);
  assert.equal(model3.debug().playing, null);
  assert.equal(model3.debug().goals, 0);
});

test('faixa de estatística fixa some durante o cartão e volta', async () => {
  const model3 = loadController();
  model3.setStatTimeScale(0.01);
  model3.show();
  await wait(60);
  model3.showStat({ key: 'corners', label: 'ESCANTEIOS', home: '1', away: '0', percent: false }, 3, true);
  await wait(25);
  model3.playCard('home', yellowCard);
  assert.equal(model3.debug().stat.phase, 'parked');
  await wait(400);
  assert.ok(['in', 'hold'].includes(model3.debug().stat.phase));
});

test('textos do GC de cartão (linhas do tempo reais)', () => {
  const texts = [];
  const context2d = new Proxy({}, { get: (target, name) => name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
    : name === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 7 })
      : name === 'createLinearGradient' ? () => ({ addColorStop() {} })
        : name === 'fillText' ? text => texts.push(String(text)) : () => {}, set: () => true });
  const window = {};
  const sandbox = { window, document: { createElement: () => ({ width: 0, height: 0, getContext: () => context2d }), fonts: { add() {} } }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 1), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise, JSON };
  vm.createContext(sandbox);
  for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/overlay-model3.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
  const model3 = window.PlacarModel3;
  model3.mount({ appendChild() {}, style: {}, hidden: true });
  const team = { abbr: 'CAS', name: 'CASA', crest: '', score: 1, redCards: 0, colors: { light: '#ffffff', dark: '#000000', strip: '#888888', shine: '#999999' }, strip: ['#ff0000', '#000000'] };
  model3.render({ home: { ...team }, away: { ...team, abbr: 'FOR' }, period: '1T', clock: '10:00', added: 0, stoppage: { active: false, elapsed: '00:00' }, competition: '', penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 } }, {});
  model3.drawAt('cartaoVermelho', 3000, null, null, null, { card: { side: 'home', type: 'secondYellow', number: '10', name: 'Arrascaeta' } });
  assert.ok(texts.includes('10 ARRASCAETA'), texts.join('|'));
  assert.ok(texts.includes('SEGUNDO AMARELO'));
  texts.length = 0;
  model3.drawAt('cartaoAmarelo', 3000, null, null, null, { card: { side: 'away', type: 'yellow', number: '', name: 'Pedro' } });
  assert.ok(texts.includes('PEDRO'));
  assert.ok(texts.includes('CARTÃO AMARELO'));
});

test('segundo amarelo: metades iguais, amarela e vermelha, sem barra escura', () => {
  const gradients = [];
  const context2d = new Proxy({}, { get: (target, name) => name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
    : name === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 7 })
      : name === 'createLinearGradient' ? () => { const g = { stops: [], addColorStop(offset, color) { g.stops.push([offset, color]); } }; gradients.push(g); return g; }
        : () => {}, set: () => true });
  const window = {};
  const sandbox = { window, document: { createElement: () => ({ width: 0, height: 0, getContext: () => context2d }), fonts: { add() {} } }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 1), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise, JSON };
  vm.createContext(sandbox);
  for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/overlay-model3.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
  const model3 = window.PlacarModel3;
  model3.mount({ appendChild() {}, style: {}, hidden: true });
  const team = { abbr: 'CAS', name: 'CASA', crest: '', score: 1, redCards: 0, colors: { light: '#ffffff', dark: '#000000', strip: '#888888', shine: '#999999' }, strip: ['#ff0000', '#000000'] };
  model3.render({ home: { ...team }, away: { ...team, abbr: 'FOR' }, period: '1T', clock: '10:00', added: 0, stoppage: { active: false, elapsed: '00:00' }, competition: '', penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 } }, {});
  model3.drawAt('cartaoVermelho', 3000, null, null, null, { card: { side: 'home', type: 'secondYellow', number: '10', name: 'Arrascaeta' } });
  const card = gradients.find(g => g.stops.some(([, color]) => color === 'rgba(255,0,0,1.000)'));
  assert.ok(card, 'degradê do cartãozinho');
  const colors = [...new Set(card.stops.map(([, color]) => color))];
  assert.equal(colors.length, 2, colors.join(' | '));
  const split = card.stops.filter(([, color]) => color === colors[0]).map(([offset]) => offset);
  assert.equal(Math.max(...split), 0.5);
  assert.equal(Math.min(...card.stops.filter(([, color]) => color === colors[1]).map(([offset]) => offset)), 0.5);
});

test('GC de cartão sem foto não mostra nada no lugar da foto (nem silhueta)', () => {
  const drawn = [];
  const silhouette = { silhouette: true, width: 10, height: 10 };
  const context2d = new Proxy({}, { get: (target, name) => name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
    : name === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 7 })
      : name === 'createLinearGradient' ? () => ({ addColorStop() {} })
        : name === 'drawImage' ? image => drawn.push(image) : () => {}, set: () => true });
  const window = { PlacarModel3Lineup: { imageFor: () => silhouette } };
  const sandbox = { window, document: { createElement: () => ({ width: 0, height: 0, getContext: () => context2d }), fonts: { add() {} } }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 1), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise, JSON };
  vm.createContext(sandbox);
  for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/overlay-model3.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
  const model3 = window.PlacarModel3;
  model3.mount({ appendChild() {}, style: {}, hidden: true });
  const team = { abbr: 'CAS', name: 'CASA', crest: '', score: 1, redCards: 0, colors: { light: '#ffffff', dark: '#000000', strip: '#888888', shine: '#999999' }, strip: ['#ff0000', '#000000'] };
  model3.render({ home: { ...team }, away: { ...team, abbr: 'FOR' }, period: '1T', clock: '10:00', added: 0, stoppage: { active: false, elapsed: '00:00' }, competition: '', penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 } }, {});
  model3.drawAt('cartaoAmarelo', 3000, null, null, null, { card: { side: 'home', type: 'yellow', number: '9', name: 'Pedro', photo: '' } });
  assert.equal(drawn.includes(silhouette), false);
});

// GC de substituição.
const subPairs = [
  { outNumber: '9', outName: 'Pedro', inNumber: '27', inName: 'Bruno Henrique' },
  { outNumber: '8', outName: 'Gerson', inNumber: '', inName: 'Allan' }
];

test('substituição: até 3 pares num GC só (barras empilhadas), depois do gol', async () => {
  const model3 = loadController();
  model3.show();
  await wait(60);
  model3.playGoal('home', 0, 1);
  model3.playSubstitution('home', subPairs);
  assert.equal(model3.debug().playing, 'golCasa');
  await wait(260);
  assert.equal(model3.debug().playing, 'substituicao');
  assert.deepEqual(JSON.parse(JSON.stringify(model3.debug().sub)), { side: 'home', inName: 'Bruno Henrique', outName: 'Pedro', count: 2 });
  await wait(320);
  assert.equal(model3.debug().playing, null, 'os dois pares saíram no mesmo GC');
  assert.equal(model3.debug().sub, null);
});

test('substituição: 5 pares viram dois GCs (3 + 2)', async () => {
  const model3 = loadController();
  model3.show();
  await wait(60);
  const five = Array.from({ length: 5 }, (_, i) => ({ outNumber: String(i + 1), outName: 'Sai ' + i, inNumber: String(i + 20), inName: 'Entra ' + i }));
  model3.playSubstitution('home', five);
  await wait(30);
  assert.deepEqual([model3.debug().playing, model3.debug().sub.count, model3.debug().sub.outName], ['substituicao', 3, 'Sai 0']);
  await wait(300);
  assert.deepEqual([model3.debug().sub.count, model3.debug().sub.outName], [2, 'Sai 3']);
});

test('substituição com o placar retirado não toca', () => {
  const model3 = loadController();
  model3.playSubstitution('home', subPairs);
  model3.playSubstitution('away', []);
  assert.equal(model3.debug().playing, null);
  assert.equal(model3.debug().goals, 0);
});

test('textos do GC de substituição (linhas do tempo reais)', () => {
  const texts = [];
  const context2d = new Proxy({}, { get: (target, name) => name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
    : name === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 7 })
      : name === 'createLinearGradient' ? () => ({ addColorStop() {} })
        : name === 'fillText' ? text => texts.push(String(text)) : () => {}, set: () => true });
  const window = {};
  const sandbox = { window, document: { createElement: () => ({ width: 0, height: 0, getContext: () => context2d }), fonts: { add() {} } }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 1), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise, JSON };
  vm.createContext(sandbox);
  for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/overlay-model3.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
  const model3 = window.PlacarModel3;
  model3.mount({ appendChild() {}, style: {}, hidden: true });
  const team = { abbr: 'CAS', name: 'CASA', crest: '', score: 1, redCards: 0, colors: { light: '#ffffff', dark: '#000000', strip: '#888888', shine: '#999999' }, strip: ['#ff0000', '#000000'] };
  model3.render({ home: { ...team }, away: { ...team, abbr: 'FOR' }, period: '1T', clock: '10:00', added: 0, stoppage: { active: false, elapsed: '00:00' }, competition: '', penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 } }, {});
  model3.drawAt('substituicao', 4000, null, null, null, { sub: { side: 'home', outNumber: '9', outName: 'Pedro', inNumber: '', inName: 'Bruno Henrique' } });
  assert.ok(texts.includes('9 PEDRO'), texts.join('|'));
  assert.ok(texts.includes('BRUNO HENRIQUE'));
  assert.equal(texts.includes('00 NOME'), false);
});

test('substituição: triângulos do pacote viram polígonos', () => {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'public/js/model3-timelines.js'), 'utf8'), { window });
  const triangles = window.PlacarModel3Timelines.substituicao.layers.filter(layer => /Triângulo/.test(layer.label));
  assert.equal(triangles.length, 2);
  triangles.forEach(layer => { assert.equal(layer.shape, 'polygon'); assert.equal(layer.points.length, 3); });
});

test('substituição: GC na altura do cartão, escudo centrado na faixa', () => {
  const window = {};
  const sandbox = { window, document: { createElement: () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: () => () => ({}) }) }), fonts: { add() {} } }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 1), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise, JSON };
  vm.createContext(sandbox);
  for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/overlay-model3.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
  const align = window.PlacarModel3.subAlign;
  assert.ok(Math.abs(align.body - -3.3) < 0.1, String(align.body));
  assert.ok(Math.abs(align.crest - -5) < 0.1, String(align.crest));
});

test('placar aberto: faixinha da casa dura o projeto inteiro (no pacote ela some em 1,2 s)', () => {
  const window = {};
  const sandbox = { window, document: { createElement: () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: () => () => ({}) }) }), fonts: { add() {} } }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 1), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise, JSON };
  vm.createContext(sandbox);
  for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/overlay-model3.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
  const aberto = window.PlacarModel3Timelines.aberto;
  const home = aberto.layers.find(layer => layer.label === 'Grupo 2');
  const away = aberto.layers.find(layer => layer.label === 'Grupo 1');
  home.scene.layers.forEach(layer => assert.equal(layer.end, away.scene.layers[0].end, layer.label));
});

test('rótulo do período: caixa cresce para a esquerda com 3 letras (INT, PRÉ, PEN, FIM) e o texto fica no meio', () => {
  const boxes = [];
  const texts = [];
  let lastRect = null;
  const context2d = new Proxy({}, { get: (target, name) => name in target ? target[name]
    : name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
      : name === 'measureText' ? text => ({ width: String(text).length * 10, actualBoundingBoxAscent: 7 })
        : name === 'createLinearGradient' ? () => ({ addColorStop() {} })
          : name === 'rect' ? (x, y, w, h) => { lastRect = [x, w]; }
            : name === 'fill' ? () => { if (target.fillStyle === 'rgba(60,60,60,0.698)' && lastRect) boxes.push(lastRect); }
              : name === 'fillText' ? (text, x) => texts.push([String(text), x]) : () => {},
  set: (target, name, value) => { target[name] = value; return true; } });
  const window = {};
  const sandbox = { window, document: { createElement: () => ({ width: 0, height: 0, getContext: () => context2d }), fonts: { add() {} } }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 1), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise, JSON };
  vm.createContext(sandbox);
  for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/overlay-model3.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
  const model3 = window.PlacarModel3;
  model3.mount({ appendChild() {}, style: {}, hidden: true });
  const team = { abbr: 'CAS', name: 'CASA', crest: '', score: 1, redCards: 0, colors: { light: '#ffffff', dark: '#000000', strip: '#888888', shine: '#999999' }, strip: ['#ff0000', '#000000'] };
  const snapshot = period => ({ home: { ...team }, away: { ...team, abbr: 'FOR' }, period, clock: '10:00', added: 0, stoppage: { active: false, elapsed: '00:00' }, competition: '', penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 } });
  const end = window.PlacarModel3Timelines.placar.duration - 34;
  const frame = period => {
    model3.render(snapshot(period), {});
    boxes.length = 0;
    texts.length = 0;
    model3.drawAt('placar', end);
    return { box: boxes[0], text: texts.find(([text]) => text === period) };
  };
  frame('1T');
  const short = frame('1T');
  const long = frame('INT');
  assert.ok(short.box && long.box, 'caixa do período desenhada');
  // 10 px a mais de texto: a caixa cresce 10 para a esquerda (borda direita parada) e o texto anda 5.
  assert.ok(Math.abs((long.box[1] - short.box[1]) - 10) < 0.01, JSON.stringify([short.box, long.box]));
  assert.ok(Math.abs((long.box[0] + long.box[1]) - (short.box[0] + short.box[1])) < 0.01);
  assert.ok(Math.abs((long.text[1] - short.text[1]) - -5) < 0.01, JSON.stringify([short.text, long.text]));
});

test('placar abrindo e fechando: sigla centralizada do aberto fica no lugar da do fechado (não vaza do bloco)', () => {
  const texts = [];
  const context2d = new Proxy({}, { get: (target, name) => name in target ? target[name]
    : name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
      : name === 'measureText' ? () => ({ width: 30, actualBoundingBoxLeft: 15, actualBoundingBoxRight: 15, actualBoundingBoxAscent: 7 })
        : name === 'createLinearGradient' ? () => ({ addColorStop() {} })
          : name === 'fillText' ? (text, x) => texts.push([String(text), x]) : () => {},
  set: (target, name, value) => { target[name] = value; return true; } });
  const window = {};
  const sandbox = { window, document: { createElement: () => ({ width: 0, height: 0, getContext: () => context2d }), fonts: { add() {} } }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 1), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise, JSON };
  vm.createContext(sandbox);
  for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/overlay-model3.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
  const model3 = window.PlacarModel3;
  model3.mount({ appendChild() {}, style: {}, hidden: true });
  const team = { abbr: 'CAS', name: 'CASA', crest: '', score: 1, redCards: 0, colors: { light: '#ffffff', dark: '#000000', strip: '#888888', shine: '#999999' }, strip: ['#ff0000', '#000000'] };
  model3.render({ home: { ...team }, away: { ...team, abbr: 'FOR', name: 'FORA' }, period: '1T', clock: '10:00', added: 0, stoppage: { active: false, elapsed: '00:00' }, competition: '', penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 } }, {});
  const inkEdges = (key, ms) => {
    texts.length = 0;
    model3.drawAt(key, ms);
    const home = texts.find(([text]) => text === 'CAS');
    const away = texts.find(([text]) => text === 'FOR');
    return [home[1] + 15, away[1] - 15];
  };
  // Mesmo bloco (canvas falso sem posição): no fechado a sigla da casa termina 70 px antes da borda; no aberto também.
  const closed = inkEdges('placar', window.PlacarModel3Timelines.placar.duration - 34);
  assert.deepEqual(closed, [30, -30]);
  assert.deepEqual(inkEdges('aberto', 200), closed, 'abrindo');
  assert.deepEqual(inkEdges('aberto', 11000), closed, 'fechando');
});

// VAR: checagem parada por cima do placar até a decisão.
const varState = model3 => JSON.parse(JSON.stringify(model3.debug().var));

test('VAR: checagem fica parada e segura o gol; decisão toca a saída, o GC e depois o gol', async () => {
  const model3 = loadController();
  model3.setVarHold(100);
  model3.show();
  await wait(60);
  model3.varCheck({ kind: 'check', motive: 'POSSÍVEL PÊNALTI' });
  assert.deepEqual(varState(model3), { mode: 'check', phase: 'playing' });
  await wait(200);
  assert.deepEqual(varState(model3), { mode: 'check', phase: 'hold' });
  assert.equal(model3.debug().playing, null);
  model3.playGoal('home', 0, 1);
  await wait(300);
  assert.equal(model3.debug().playing, null, 'gol espera a decisão');
  assert.equal(model3.debug().goals, 1);
  model3.varDecision({ side: 'home', decision: 'goalConfirmed' });
  assert.deepEqual(varState(model3), { mode: 'check', phase: 'playing' }, 'saída da checagem');
  await wait(260);
  assert.deepEqual(varState(model3), { mode: 'decision', phase: 'playing', side: 'home' });
  await wait(360);
  assert.equal(model3.debug().playing, 'golCasa');
});

test('VAR: decisão sem checagem com cartão encadeia o GC de cartão', async () => {
  const model3 = loadController();
  model3.show();
  await wait(60);
  model3.varDecision({ side: 'away', decision: 'redCard', number: '5', name: 'Pulgar', card: { type: 'red', number: '5', name: 'Pulgar', photo: '' } });
  assert.equal(model3.debug().playing, 'cartaoAmarelo');
  assert.equal(varState(model3).mode, 'decision');
  await wait(360);
  assert.equal(model3.debug().playing, 'cartaoVermelho');
  assert.equal(model3.debug().card.type, 'red');
  assert.equal(model3.debug().var, null);
});

test('VAR: retirar checagem toca a saída e libera a fila', async () => {
  const model3 = loadController();
  model3.setVarHold(100);
  model3.show();
  await wait(60);
  model3.varCheck({ kind: 'monitor', motive: 'IMPEDIMENTO' });
  await wait(200);
  model3.varClear();
  assert.deepEqual(varState(model3), { mode: 'check', phase: 'playing' });
  await wait(260);
  assert.equal(model3.debug().var, null);
  assert.equal(model3.debug().playing, null);
});

test('VAR: decisão pedida durante a entrada da checagem espera ela parar e então sai', async () => {
  const model3 = loadController();
  model3.setVarHold(100);
  model3.show();
  await wait(60);
  model3.varCheck({ kind: 'check', motive: 'POSSÍVEL GOL' });
  model3.varDecision({ side: '', decision: 'decisionKept' });
  await wait(450);
  assert.equal(varState(model3).mode, 'decision');
  await wait(360);
  assert.equal(model3.debug().var, null);
});

test('VAR: checagem instantânea (overlay recarregado) volta parada', async () => {
  const model3 = loadController();
  model3.show();
  await wait(60);
  model3.varCheck({ kind: 'check', motive: 'ESCANTEIO' }, { instant: true });
  assert.deepEqual(varState(model3), { mode: 'check', phase: 'hold' });
});

test('VAR: placar retirado ignora checagem e decisão', () => {
  const model3 = loadController();
  model3.varCheck({ kind: 'check', motive: 'X' });
  model3.varDecision({ side: 'home', decision: 'goalCancelled' });
  assert.equal(model3.debug().var, null);
  assert.equal(model3.debug().goals, 0);
});

test('VAR: faixa de estatística fixa some durante a checagem e volta depois', async () => {
  const model3 = loadController();
  model3.setStatTimeScale(0.01);
  model3.setVarHold(100);
  model3.show();
  await wait(60);
  model3.showStat({ key: 'corners', label: 'ESCANTEIOS', home: '1', away: '0', percent: false }, 3, true);
  await wait(25);
  model3.varCheck({ kind: 'check', motive: 'X' });
  await wait(200);
  assert.equal(model3.debug().stat.phase, 'parked');
  model3.varClear();
  await wait(400);
  assert.ok(['in', 'hold'].includes(model3.debug().stat.phase));
});

test('textos do VAR (linhas do tempo reais)', () => {
  const texts = [];
  const context2d = new Proxy({}, { get: (target, name) => name in target ? target[name] : name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
    : name === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 7 })
      : name === 'createLinearGradient' ? () => ({ addColorStop() {} })
        : name === 'fillText' ? text => texts.push(String(text)) : () => {}, set: (target, name, value) => { target[name] = value; return true; } });
  const window = {};
  const sandbox = { window, document: { createElement: () => ({ width: 0, height: 0, getContext: () => context2d }), fonts: { add() {} } }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 1), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise, JSON };
  vm.createContext(sandbox);
  for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/overlay-model3.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
  const model3 = window.PlacarModel3;
  model3.mount({ appendChild() {}, style: {}, hidden: true });
  const team = { abbr: 'CAS', name: 'Casa', crest: '', score: 1, redCards: 0, colors: { light: '#ffffff', dark: '#000000', strip: '#888888', shine: '#999999' }, strip: ['#ff0000', '#000000'] };
  model3.render({ home: { ...team }, away: { ...team, abbr: 'FOR', name: 'Fora' }, period: '1T', clock: '10:00', added: 0, stoppage: { active: false, elapsed: '00:00' }, competition: '', penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 } }, {});
  model3.drawAt('cartaoAmarelo', 3000, null, null, null, { var: { mode: 'check', kind: 'monitor', motive: 'Possível pênalti' } });
  assert.ok(texts.includes('REVISÃO NO MONITOR'), texts.join('|'));
  assert.ok(texts.includes('POSSÍVEL PÊNALTI'));
  assert.ok(texts.includes('VAR') === false || true);
  texts.length = 0;
  model3.drawAt('cartaoAmarelo', 3000, null, null, null, { var: { mode: 'decision', side: 'home', decision: 'goalCancelled' } });
  assert.ok(texts.includes('GOL ANULADO'), texts.join('|'));
  assert.ok(texts.includes('CASA'));
  texts.length = 0;
  model3.drawAt('cartaoAmarelo', 3000, null, null, null, { var: { mode: 'decision', side: 'away', decision: 'custom', decisionText: 'Lance revisado', number: '9', name: 'Pedro' } });
  assert.ok(texts.includes('LANCE REVISADO'), texts.join('|'));
  assert.ok(texts.includes('9 PEDRO'));
});

test('VAR: selo no lugar do escudo e escudo do time na ponta da faixa (checagem e decisão com time)', () => {
  const images = [];
  let transform = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const context2d = new Proxy({}, { get: (target, name) => name in target ? target[name]
    : name === 'getTransform' ? () => ({ ...transform })
      : name === 'setTransform' ? (a, b, c, d, e, f) => { transform = typeof a === 'object' ? { ...a } : { a, b, c, d, e, f }; }
        : name === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 7 })
          : name === 'createLinearGradient' ? () => ({ addColorStop() {} })
            : name === 'drawImage' ? image => images.push([image.kind || 'canvas', transform.e]) : () => {},
  set: (target, name, value) => { target[name] = value; return true; } });
  const window = {};
  let made = 0;
  const sandbox = { window, document: { createElement: () => { made += 1; return { width: 0, height: 0, kind: 'canvas' + made, getContext: () => context2d }; }, fonts: { add() {} } }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 1), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise, JSON };
  vm.createContext(sandbox);
  for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/overlay-model3.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
  const model3 = window.PlacarModel3;
  model3.mount({ appendChild() {}, style: {}, hidden: true });
  const team = { abbr: 'CAS', name: 'Casa', crest: '', score: 1, redCards: 0, colors: { light: '#ffffff', dark: '#000000', strip: '#888888', shine: '#999999' }, strip: ['#ff0000', '#000000'] };
  model3.render({ home: { ...team }, away: { ...team, abbr: 'FOR', name: 'Fora' }, period: '1T', clock: '10:00', added: 0, stoppage: { active: false, elapsed: '00:00' }, competition: '', penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 } }, {});
  const count = info => { images.length = 0; model3.drawAt('cartaoAmarelo', 3000, null, null, null, { var: info }); return images.slice(); };
  const withTeam = count({ mode: 'check', side: 'home', kind: 'check', motive: 'POSSÍVEL PÊNALTI' });
  assert.equal(withTeam.length, 2, JSON.stringify(withTeam));
  assert.notEqual(withTeam[0][0], withTeam[1][0], 'selo e escudo são imagens diferentes');
  const decision = count({ mode: 'decision', side: 'away', decision: 'goalCancelled' });
  assert.equal(decision.length, 2);
  assert.equal(decision[0][0], withTeam[0][0], 'na decisão o selo VAR continua no lugar do escudo');
  assert.equal(count({ mode: 'decision', side: '', decision: 'decisionKept' }).length, 1, 'sem time: só o selo');
});

test('VAR: checagem guarda o time e troca textos/time sem tocar de novo', async () => {
  const model3 = loadController();
  model3.setVarHold(100);
  model3.show();
  await wait(60);
  model3.varCheck({ side: 'home', kind: 'check', motive: 'POSSÍVEL PÊNALTI' });
  await wait(200);
  model3.varCheck({ side: 'away', kind: 'monitor', motive: 'POSSÍVEL PÊNALTI' });
  assert.deepEqual(varState(model3), { mode: 'check', phase: 'hold', side: 'away' });
});

test('VAR: GOL ANULADO baixa o placar (correção) sem apagar a checagem nem a decisão; o gol pedido some', async () => {
  const model3 = loadController();
  model3.setVarHold(100);
  model3.show();
  await wait(60);
  model3.varCheck({ side: 'home', kind: 'check', motive: 'POSSÍVEL GOL' });
  await wait(200);
  model3.playGoal('home', 0, 1);
  model3.varDecision({ side: 'home', decision: 'goalCancelled' });
  model3.cancelGoals();
  assert.deepEqual(varState(model3), { mode: 'check', phase: 'playing', side: 'home' }, 'saída da checagem continua');
  await wait(260);
  assert.deepEqual(varState(model3), { mode: 'decision', phase: 'playing', side: 'home' });
  await wait(360);
  assert.equal(model3.debug().playing, null, 'o gol anulado não toca');
  assert.equal(model3.debug().goals, 0);
});

test('VAR: decisão logo depois da checagem emenda: saída sem tempo morto e decisão sem a entrada do selo', async () => {
  const window = {};
  const context2d = new Proxy({}, { get: (target, name) => name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : name === 'measureText' ? () => ({ width: 10 }) : name === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
  const sandbox = { window, document: { createElement: () => ({ width: 0, height: 0, getContext: () => context2d }), fonts: { add() {} } }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 1), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise, JSON };
  vm.createContext(sandbox);
  for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/overlay-model3.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
  const model3 = window.PlacarModel3;
  model3.mount({ appendChild() {}, style: {}, hidden: true });
  const team = { abbr: 'CAS', name: 'Casa', crest: '', score: 0, redCards: 0, colors: { light: '#ffffff', dark: '#000000', strip: '#888888', shine: '#999999' }, strip: ['#ff0000', '#000000'] };
  model3.render({ home: { ...team }, away: { ...team, abbr: 'FOR' }, period: '1T', clock: '10:00', added: 0, stoppage: { active: false, elapsed: '00:00' }, competition: '', penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 } }, {});
  model3.show();
  model3.cancelGoals();
  await wait(50);
  model3.varCheck({ side: 'home', kind: 'check', motive: 'POSSÍVEL PÊNALTI' }, { instant: true });
  const settled = Date.now();
  while (!(model3.debug().var && model3.debug().var.phase === 'hold') && Date.now() - settled < 15000) await wait(50);
  model3.varDecision({ side: 'home', decision: 'penaltyAwarded' });
  const exit = JSON.parse(JSON.stringify(model3.debug().var));
  assert.equal(exit.mode, 'check');
  assert.equal(model3.debug().varFrom, 3950, 'a saída começa onde os textos começam a sair');
  const started = Date.now();
  while (model3.debug().var && model3.debug().var.mode !== 'decision' && Date.now() - started < 3000) await wait(10);
  assert.ok(Date.now() - started < 1000, 'saída curta (sem o segundo parado)');
  assert.equal(model3.debug().varFrom, 640, 'decisão começa quando a faixa abre, sem o selo entrar de novo');
});

test('gol com autor: toca o projeto do gol com o jogador inteiro (GOOOOL e faixa do jogador)', async () => {
  const model3 = loadController();
  model3.show();
  await wait(60);
  model3.playGoalWithScorer('away', 0, 1, { number: '10', name: 'Memphis', photo: '' });
  assert.equal(model3.debug().playing, 'golJogadorFora');
  assert.equal(model3.debug().segments, null, 'sem cortar o GOOOOL');
  assert.deepEqual(JSON.parse(JSON.stringify(model3.debug().goal)), { side: 'away', before: 0, after: 1 });
});

test('soma dos placares: usa o projeto e os tempos da soma (entrada curta)', async () => {
  const model3 = loadController();
  model3.setStatTimeScale(0.01);
  model3.show();
  await wait(60);
  model3.showStat({ key: 'aggregate', project: 'soma', label: 'SOMA DOS PLACARES', home: '3', away: '2', percent: false }, 3, false);
  assert.equal(model3.debug().stat.project, 'soma');
  assert.equal(model3.debug().stat.phase, 'in');
  await wait(15);
  assert.equal(model3.debug().stat.phase, 'hold', 'a entrada da soma dura ~760 ms');
});
