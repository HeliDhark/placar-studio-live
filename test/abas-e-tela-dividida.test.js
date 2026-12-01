'use strict';

// Ao vivo em 7 abas e tela dividida pelo OBS.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const window = {};
['arts.js', 'live-tabs.js', 'split-obs.js'].forEach(file => vm.runInNewContext(read(`public/js/${file}`), { window }));
const T = window.PlacarLiveTabsRules;
const S = window.PlacarSplitRules;
const plain = value => JSON.parse(JSON.stringify(value));
const html = read('public/control.html');

test('7 abas; toda arte tem um cartão, e todo cartão está numa aba', () => {
  assert.equal(T.TABS.length, 7);
  const ids = plain(T.all().map(art => art.id));
  assert.equal(new Set(ids).size, ids.length);
  const cards = [...html.matchAll(/<article class="card [^"]*" data-live-art="([a-z0-9]+)"/g)].map(match => match[1]);
  assert.deepEqual([...cards].sort(), [...ids].sort());
  assert.doesNotMatch(html, /data-live-section/);
});

test('busca: começo do nome primeiro, sem acento, e pelo nome da aba', () => {
  assert.equal(T.search('enq')[0].id, 'poll');
  assert.equal(T.search('escalacao')[0].id, 'lineup');
  assert.equal(T.search('canto')[0].id, 'next');
  assert.ok(T.search('transm').some(art => art.id === 'split'));
  assert.equal(T.search('zzz').length, 0);
  assert.equal(T.search(' ').length, 0);
});

test('memória: a aba e a última arte de cada uma; lixo volta ao começo', () => {
  assert.deepEqual(plain(T.cleanMemory({ tab: 'jogos', last: { jogos: 'result', textos: 'nada' } })).last.jogos, 'result');
  assert.equal(T.cleanMemory({ tab: 'jogos', last: { textos: 'nada' } }).last.textos, 'name');
  assert.equal(T.cleanMemory(null).tab, 'times');
  assert.equal(T.cleanMemory({ tab: 'x' }).last.times, 'lineup');
});

test('tela dividida: só fontes com imagem, e as cenas menos a própria', () => {
  const inputs = [{ inputName: 'Cam', inputKind: 'dshow_input' }, { inputName: 'Mic', inputKind: 'wasapi_input_capture' }, { inputName: 'Texto', inputKind: 'text_gdiplus_v3' }, { inputName: 'Site', unversionedInputKind: 'browser_source' }];
  assert.deepEqual(plain(S.pictureSources(inputs, [{ sceneName: 'Jogo' }, { sceneName: 'Tela dividida' }])).map(item => item.name), ['Cam', 'Site', 'Jogo']);
  assert.match(S.problem('', 'a'), /duas câmeras/);
  assert.match(S.problem('a', 'a'), /mesma fonte/);
  assert.equal(S.problem('a', 'b'), '');
});

test('tela dividida: põe as novas, mostra as escondidas e só esconde as que o painel pôs', () => {
  const items = [{ sourceName: 'Cam 1' }, { sourceName: 'Logo do usuário' }, { sourceName: 'Cam 2', sceneItemEnabled: false }, { sourceName: 'Moldura' }];
  assert.deepEqual(plain(S.plan(items, { left: 'Cam 2', right: 'Cam 3' }, ['Cam 1', 'Cam 2', 'Moldura'], 'Moldura')), { create: ['Cam 3'], show: ['Cam 2'], hide: ['Cam 1'] });
});

test('tela dividida: as janelas são as da moldura, e ela tem grupo próprio nas cenas', () => {
  const frame = read('public/js/sportv-screens.js');
  assert.match(frame, /\['left', 46\], \['right', 976\]/);
  assert.match(frame, /\[0, 288, 46, 504\]/);
  assert.deepEqual(plain(S.WINDOWS), { left: { x: 46, y: 288, w: 900, h: 504 }, right: { x: 976, y: 288, w: 900, h: 504 } });
  assert.equal(window.PlacarArts.groupOf('splitShow'), 'dividida');
});

test('tela dividida: a moldura por link não avisa que falta cena do SporTV', () => {
  const box = { window: { PlacarArts: window.PlacarArts, Placar: { visualItems: state => state.visuals.items, resolveVisual: state => state.visuals.items[0] } } };
  vm.runInNewContext(read('public/js/control-rules.js'), box);
  const state = { visuals: { mainId: 'a', items: [{ id: 'a', arts: { off: ['dividida'] }, modules: { scoreboard: { template: 'tv' } } }] }, artLinks: [{ id: 'tela-dividida', so: ['dividida'], theme: 'sportv', base: '' }] };
  const ask = { visual: { splitShow: { id: 1, action: 'show' } } };
  assert.equal(box.window.PlacarRules.missingOutput(state, ask), '');
  assert.notEqual(box.window.PlacarRules.missingOutput({ ...state, artLinks: [] }, ask), '');
});
