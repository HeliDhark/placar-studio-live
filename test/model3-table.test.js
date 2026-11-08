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
  table.start(snapshot('mini', [[line(1, 'FLA', 'Flamengo')], [line(11, 'BAH', 'Bahia')]]), { seconds: 6 }, () => {});
  assert.equal(table.debug().page, 0);
  // Espera a troca (sem depender do tempo exato da máquina): a 2ª página entra depois da saída da 1ª.
  const started = Date.now();
  while (table.debug().page !== 1 && Date.now() - started < 2000) await wait(5);
  assert.equal(table.debug().page, 1);
  assert.equal(table.debug().active, true);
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

test('textos da mini (linhas do tempo reais): sigla, P e posição (sem J, como na Globo); linhas a mais somem', () => {
  const { table, texts } = loadTable();
  table.drawAt(snapshot('mini', [[line(1, 'FLA', 'Flamengo'), line(2, 'PAL', 'Palmeiras'), line(14, 'BOT', 'Botafogo', { guaranteed: true, color: '#0c70b3' })]]), 6000);
  for (const text of ['FLA', 'PAL', 'BOT', 'BRASILEIRÃO', '1', '2', '29', '28', '16']) assert.ok(texts.includes(text), `${text}: ${texts.join('|')}`);
  assert.ok(texts.includes('14'), 'número da vaga garantida sozinho (centralizado)');
  assert.ok(texts.includes('•'), 'bolinha desenhada à direita do número');
  assert.equal(texts.includes('14•'), false);
  assert.equal(texts.includes('CLU'), false);
  assert.equal(texts.includes('00'), false);
  assert.equal(texts.includes('4'), false, 'a linha 4 do pacote não aparece');
  assert.equal(texts.includes('10'), false, 'coluna J escondida');
  assert.equal(texts.includes('J'), false, 'cabeçalho J escondido');
});

test('título curto da mini: sem CAMPEONATO e sem AO VIVO (grupo continua)', () => {
  const { table, texts } = loadTable();
  table.drawAt({ kind: 'mini', title: 'CAMPEONATO BRASILEIRO · AO VIVO', pages: [[line(1, 'FLA', 'Flamengo')]] }, 6000);
  assert.ok(texts.includes('BRASILEIRÃO'), texts.join('|'));
  const other = loadTable();
  other.table.drawAt({ kind: 'mini', title: 'LIBERTADORES · GRUPO A · AO VIVO', pages: [[line(1, 'FLA', 'Flamengo')]] }, 6000);
  assert.ok(other.texts.includes('LIBERTADORES · GRUPO A'), other.texts.join('|'));
});

test('textos da completa (linhas do tempo reais): nome, P, J, V, SG e GP', () => {
  const { table, texts } = loadTable();
  table.drawAt(snapshot('full', [[line(1, 'FLA', 'Flamengo'), line(2, 'PAL', 'Palmeiras')]]), 1900);
  for (const text of ['FLAMENGO', 'PALMEIRAS', 'BRASILEIRÃO', '29', '10', '8', '11', '21']) assert.ok(texts.includes(text), `${text}: ${texts.join('|')}`);
  assert.equal(texts.includes('NOME DO TIME'), false);
  assert.equal(texts.includes('3'), false, 'linhas a mais escondidas');
});

// Ligação: placar e tabela falsos, só registrando as chamadas.
function loadTableLink() {
  const calls = [];
  let end = null;
  const model3 = {
    hide(done) { calls.push('hide'); if (done) done(); },
    suspend(on) { calls.push(`suspend:${on}`); },
    playGoal(side, before, after) { calls.push(`goal:${side}:${before}-${after}`); },
    debug: () => ({ visible: true })
  };
  const table = {
    start(snapshot, options, onDone) { calls.push(`start:${snapshot.kind}:${snapshot.pages[0].length}:${options.seconds}:${options.fixed}:${Boolean(options.instant)}`); end = onDone; },
    stop(animated) { calls.push(`stop:${animated}`); const done = end; end = null; if (done) done(); },
    finish() { const done = end; end = null; if (done) done(); }
  };
  const box = { window: {}, Math, Number, String, Object, Array, Map, Set, JSON };
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(projectRoot, 'public/js/standings.js'), 'utf8'), box);
  box.window.PlacarModel3 = model3;
  box.window.PlacarModel3Table = table;
  vm.runInContext(fs.readFileSync(path.join(projectRoot, 'public/js/model3-table-link.js'), 'utf8'), box);
  const link = box.window.PlacarModel3TableLink.create({ onDone: () => calls.push('done') });
  const catalog = { teams: [{ id: 'a', name: 'A', abbr: 'AAA' }, { id: 'b', name: 'B', abbr: 'BBB' }], competitions: [{ id: 'liga', name: 'Liga', format: { points: { win: 3, draw: 1 }, tiebreakers: [], zones: [], groups: [] }, standings: { main: [{ teamId: 'a', w: 1, d: 0, l: 0, gf: 1, ga: 0 }, { teamId: 'b', w: 0, d: 0, l: 1, gf: 0, ga: 1 }] }, manualOrder: {} }] };
  const game = { id: 'game_1', match: { catalogCompetitionId: 'liga' }, teams: { home: {}, away: {} } };
  return { link, calls, table, catalog, game };
}
const request = extra => ({ id: 0, action: 'hide', competitionId: '', groupId: '', kind: 'mini', mode: 'page', page: 1, top: 4, teamIds: [], seconds: 8, fixed: false, ...extra });

test('ligação: mini entra com o placar no ar (não tira o placar)', () => {
  const { link, calls, table, catalog, game } = loadTableLink();
  link.update(request(), game, 'tv', { catalog });
  link.update(request({ id: 5, action: 'show' }), game, 'tv', { catalog });
  assert.deepEqual(calls, ['start:mini:2:8:false:false']);
  assert.equal(link.busy(), false, 'placar continua livre');
  assert.equal(link.goal('home', 0, 1), false);
  table.finish();
  assert.deepEqual(calls.slice(-1), ['done']);
});

test('ligação: completa tira o placar, guarda o gol e devolve no fim', () => {
  const { link, calls, table, catalog, game } = loadTableLink();
  link.update(request(), game, 'tv', { catalog });
  link.update(request({ id: 6, action: 'show', kind: 'full', fixed: true }), game, 'tv', { catalog });
  assert.deepEqual(calls, ['hide', 'suspend:true', 'start:full:2:8:true:false']);
  assert.equal(link.busy(), true);
  assert.equal(link.goal('away', 0, 1), true);
  link.update(request({ id: 7, action: 'hide' }), game, 'tv', { catalog });
  assert.deepEqual(calls.slice(-4), ['stop:true', 'suspend:false', 'done', 'goal:away:0-1']);
});

test('ligação: abrir o overlay com tabela fixa no ar volta parada; sem tabela avisa e nada entra', () => {
  const fixed = loadTableLink();
  fixed.link.update(request({ id: 9, action: 'show', kind: 'mini', fixed: true }), fixed.game, 'tv', { catalog: fixed.catalog });
  assert.deepEqual(fixed.calls, ['start:mini:2:8:true:true']);
  const empty = loadTableLink();
  empty.link.update(request(), empty.game, 'tv', { catalog: empty.catalog });
  empty.link.update(request({ id: 3, action: 'show', competitionId: 'nada' }), empty.game, 'tv', { catalog: empty.catalog });
  assert.deepEqual(empty.calls, []);
});

test('classificação ao vivo: ▲ e ▼ com quantas posições ao lado da posição; sem mudança, nada', () => {
  const { table, texts } = loadTable();
  table.drawAt(snapshot('mini', [[line(1, 'FLA', 'Flamengo', { delta: 2 }), line(2, 'PAL', 'Palmeiras', { delta: -1 }), line(3, 'COR', 'Corinthians', { delta: 0 })]]), 6000);
  assert.ok(texts.includes('▲2'), texts.join('|'));
  assert.ok(texts.includes('▼1'));
  assert.equal(texts.filter(text => /[▲▼]/.test(text)).length, 2);
  texts.length = 0;
  table.drawAt(snapshot('full', [[line(1, 'FLA', 'Flamengo', { delta: 3 })]]), 1900);
  assert.ok(texts.includes('▲3'), texts.join('|'));
});

test('ligação: aviso automático mostra a mini sem mexer no pedido do painel', () => {
  const { link, calls, catalog, game } = loadTableLink();
  link.update(request({ id: 4, action: 'show' }), game, 'tv', { catalog });
  link.update(request({ id: 4, action: 'show' }), game, 'tv', { catalog });
  assert.deepEqual(calls, [], 'primeira leitura só anota');
  link.show(request({ id: 0, action: 'show', mode: 'top', top: 1, seconds: 6 }), game, { catalog });
  assert.deepEqual(calls, ['start:mini:1:6:false:false']);
  link.update(request({ id: 4, action: 'show' }), game, 'tv', { catalog });
  assert.deepEqual(calls, ['start:mini:1:6:false:false'], 'o pedido antigo do painel não volta');
});

test('completa parada: todas as linhas aparecem no tempo de parada (camadas do pacote acabam em 2048 ms)', () => {
  const { table, texts } = loadTable();
  const snap = snapshot('full', [[line(1, 'FLA', 'Flamengo'), line(2, 'PAL', 'Palmeiras')]]);
  table.drawAt(snap, table.timing(snap).inEnd);
  for (const text of ['BRASILEIRÃO', 'FLAMENGO', 'PALMEIRAS', '29']) assert.ok(texts.includes(text), `${text}: ${texts.join('|')}`);
});

test('completa: entrada com o título primeiro e as linhas uma a uma', () => {
  const { table, texts } = loadTable();
  const snap = snapshot('full', [[line(1, 'FLA', 'Flamengo'), line(2, 'PAL', 'Palmeiras')]]);
  table.drawAt(snap, 100);
  assert.ok(texts.includes('BRASILEIRÃO') && !texts.includes('FLAMENGO'), texts.join('|'));
  texts.length = 0;
  table.drawAt(snap, 330);
  assert.ok(texts.includes('FLAMENGO') && !texts.includes('PALMEIRAS'), texts.join('|'));
});
