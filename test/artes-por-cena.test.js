'use strict';

// Artes por cena e link de uma arte só: a regra (arts.js), o servidor e os avisos do painel.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const plain = value => JSON.parse(JSON.stringify(value));
function load(...files) {
  const window = {};
  files.forEach(file => vm.runInNewContext(fs.readFileSync(path.join(root, 'public/js', file), 'utf8'), { window, URLSearchParams }));
  return window;
}
const { PlacarArts: A } = load('arts.js');
const scene = (id, off = [], template = 'sportv') => ({ id, name: id, playTracks: true, arts: { off }, modules: { scoreboard: { enabled: true, template, gameId: 'game_1', x: 40, y: 10, scale: 1.2 }, lineup: { enabled: true, gameId: 'game_1', playId: 7 }, fixedLineup: { enabled: true }, liveScene: { layout: 'C', qr: { enabled: true } }, background: { enabled: true } } });
const build = (off, template) => ({
  visuals: { mainId: 'b', items: [scene('a', off, template), scene('b', [], template)] },
  visual: { scoreboardVisible: true, lowScoreAuto: true, tableAuto: { enabled: true }, tableShow: { id: 5, action: 'show' }, introShow: { id: 6, action: 'show' }, nameShow: { id: 8, action: 'show' }, statShow: { id: 9, active: true }, tickerShow: { enabled: true }, varShow: { id: 4, phase: 'check' }, vinhetaShow: { id: 3, action: 'show' } },
  events: { seq: 4, items: [{ id: 1, type: 'goal', data: { side: 'home', scorer: { name: 'A' } } }, { id: 2, type: 'card', data: {} }, { id: 3, type: 'sub', data: {} }, { id: 4, type: 'goalCancel', data: {} }, { id: 5, type: 'scorer', data: {} }, { id: 6, type: 'var', data: {} }] }
});

test('os grupos do painel e do servidor são os mesmos, sem pedido em dois grupos', () => {
  const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8').match(/ART_GROUPS = \[([^\]]+)\]/)[1];
  assert.deepEqual(plain(A.IDS), server.match(/'([^']+)'/g).map(id => id.slice(1, -1)));
  const keys = A.GROUPS.flatMap(group => [...group.keys]);
  assert.equal(new Set(keys).size, keys.length);
});

test('todo pedido que a tela lê tem grupo', () => {
  const source = fs.readFileSync(path.join(root, 'public/js/overlay.js'), 'utf8');
  const asked = [...new Set([...source.matchAll(/visual\.(\w+Show)\b/g)].map(match => match[1]))];
  // varShow vai pelos lances; donationShow é da cena live.
  assert.deepEqual(asked.filter(key => !A.groupOf(key, 'sportv') && !['varShow', 'donationShow'].includes(key)), []);
});

test('cena sem nada desligado: o estado passa intocado', () => {
  const state = build([]);
  const out = A.view(state, { visualId: 'a' });
  assert.equal(out.state, state);
  assert.equal(out.partial, false);
});

test('grupo desligado: o pedido é retirado com o mesmo id, cada um no seu formato; as outras cenas não mudam', () => {
  const state = build(['tabelas', 'letreiro', 'estatisticas', 'escalacao']);
  const before = plain(state);
  const out = A.view(state, { visualId: 'a' });
  assert.deepEqual(plain(out.state.visual.tableShow), { id: 5, action: 'hide' });
  assert.deepEqual(plain(out.state.visual.statShow), { id: 9, active: false });
  assert.equal(out.state.visual.tickerShow.enabled, false);
  assert.equal(out.state.visual.tableAuto.enabled, false);
  assert.equal(out.state.visual.introShow.action, 'show');
  assert.equal(out.state.visual.scoreboardVisible, true);
  assert.equal(out.state.visuals.items[0].modules.lineup.enabled, false);
  assert.deepEqual(plain(state), before, 'o estado recebido não é alterado');
  assert.equal(A.view(state, { visualId: 'b' }).partial, false);
});

test('estatística presa ao placar (fora do SporTV) segue o placar', () => {
  assert.equal(A.view(build(['estatisticas'], 'geometrico'), { visualId: 'a' }).state.visual.statShow.active, true);
  assert.equal(A.view(build(['placar'], 'geometrico'), { visualId: 'a' }).state.visual.statShow.active, false);
});

test('lances desligados: cartão, troca, VAR e autor saem; o gol continua sem o autor', () => {
  const out = A.view(build(['lances']), { visualId: 'a' });
  assert.deepEqual(plain(out.state.events.items.map(event => event.type)), ['goal', 'goalCancel']);
  assert.equal(out.state.events.items[0].data.scorer, undefined);
  assert.equal(out.state.events.items[0].data.side, 'home');
  assert.deepEqual(plain(out.state.visual.varShow), {});
});

test('placar desligado: sai o placar e o placar embaixo automático', () => {
  const out = A.view(build(['placar']), { visualId: 'a' });
  assert.equal(out.state.visual.scoreboardVisible, false);
  assert.equal(out.state.visual.lowScoreAuto, false);
  assert.equal(out.boardOff, true);
});

test('religar o grupo não solta o pedido velho; o próximo pedido aparece', () => {
  const memory = new Map();
  A.view(build(['tabelas', 'escalacao']), { visualId: 'a', memory });
  const back = build(['letreiro']);
  const out = A.view(back, { visualId: 'a', memory });
  assert.equal(out.state.visual.tableShow.action, 'hide');
  assert.equal(out.state.visuals.items[0].modules.lineup.enabled, false);
  back.visual.tableShow = { id: 20, action: 'show' };
  back.visuals.items[0].modules.lineup.playId = 21;
  const next = A.view(back, { visualId: 'a', memory });
  assert.equal(next.state.visual.tableShow.action, 'show');
  assert.equal(next.state.visuals.items[0].modules.lineup.enabled, true);
});

test('link: só o que foi marcado, com tema, jogo e som próprios; sem base usa a cena principal', () => {
  const link = { id: 'x', so: ['escalacao'], theme: 'tv', base: '', game: 'game_2', sound: false };
  const out = A.view(build([]), { link });
  const base = out.state.visuals.items[1];
  assert.equal(out.visualId, 'b');
  assert.deepEqual(plain(base.modules.scoreboard), { enabled: true, template: 'tv', gameId: 'game_2', x: 0, y: 0, scale: 1, open: false, stripX: 0, stripY: 0, textFont: '', numberFont: '', clockFont: '' });
  assert.equal(base.modules.lineup.enabled, true);
  assert.equal(base.modules.lineup.gameId, 'game_2');
  assert.equal(base.modules.fixedLineup.enabled, false);
  assert.equal(base.modules.background.enabled, false);
  assert.equal(base.modules.liveScene.layout, '');
  assert.equal(base.playTracks, false);
  assert.equal(out.state.visual.scoreboardVisible, false);
  assert.equal(out.state.visual.introShow.action, 'hide');
  assert.equal(A.view(build([]), { link: { ...link, sound: true } }).state.visuals.items[1].playTracks, true);
});

test('tela cheia noutra fonte: placar e letreiro saem; cena inteira não é afetada', () => {
  const out = A.view(build(['escalacao']), { visualId: 'a', covered: true });
  assert.equal(out.state.visual.scoreboardVisible, false);
  assert.equal(out.state.visual.tickerShow.enabled, false);
  assert.equal(A.view(build([]), { visualId: 'a', covered: true }).state.visual.scoreboardVisible, true);
});

test('lugar, nome e endereço do link', () => {
  assert.deepEqual(plain(A.placement({ pos: 'br', scale: 50 })), { x: 960, y: 540, scale: 0.5 });
  assert.deepEqual(plain(A.placement({ pos: 'full', scale: 50 })), { x: 0, y: 0, scale: 1 });
  assert.equal(A.slug('Escalação · SporTV', ['escalacao-sportv']), 'escalacao-sportv-2');
  assert.equal(A.nameFor({ so: ['escalacao'], theme: 'tv' }, build([])), 'Escalação · TV');
  assert.equal(A.url('http://127.0.0.1:1', 'a-b'), 'http://127.0.0.1:1/overlay.html?link=a-b');
});

test('avisos do painel: arte desligada em todas as cenas e placar noutra fonte', () => {
  const window = load('arts.js');
  window.Placar = { visualItems: state => state.visuals.items, resolveVisual: state => state.visuals.items[0] };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'public/js/control-rules.js'), 'utf8'), { window });
  const R = window.PlacarRules;
  const state = build(['tabelas', 'placar']);
  state.visuals.items[1].arts.off = ['tabelas', 'placar'];
  const ask = { visual: { tableShow: { id: 30, action: 'show' } } };
  assert.match(R.missingOutput(state, ask), /desligada em todas as cenas/);
  assert.equal(R.onAirScenes(state, 'game_1').length, 0);
  state.artLinks = [{ id: 'l', so: ['tabelas', 'placar'], base: 'a', theme: '' }];
  assert.equal(R.missingOutput(state, ask), '');
  assert.deepEqual(plain(R.onAirScenes(state, 'game_1').map(visual => visual.id)), ['a']);
});

test('página OBS: link de arte não é confundido com a cena inteira', () => {
  const window = load('arts.js');
  vm.runInNewContext(fs.readFileSync(path.join(root, 'public/js/obs-scene.js'), 'utf8'), { window });
  const S = window.PlacarObsSceneRules;
  assert.equal(S.boardAddress('http://127.0.0.1:4567/overlay.html?link=abc'), null);
  assert.deepEqual(plain(S.linkAddress('http://localhost:4567/overlay.html?x=1&link=abc-2')), { place: '127.0.0.1:4567', link: 'abc-2' });
  assert.equal(S.linkAddress('http://127.0.0.1:4567/overlay.html?visual=a'), null);
});

test('servidor: guarda as artes da cena e os links conferidos', () => {
  const source = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const part = source.slice(source.indexOf('const ART_GROUPS'), source.indexOf('// Só nomes-base de arquivos de fonte;'));
  const box = { safeObject: value => Boolean(value) && typeof value === 'object' && !Array.isArray(value), cleanText: (value, max) => String(value || '').slice(0, max), cleanId: value => String(value || '').toLowerCase().replace(/[^a-z0-9_-]/g, '_'), SCOREBOARD_TEMPLATES: ['tv', 'sportv'], out: {} };
  vm.runInNewContext(`${part};out.scene=normalizeSceneArts;out.links=normalizeArtLinks;`, box);
  assert.deepEqual(plain(box.out.scene({ off: ['tabelas', 'nada'], cover: false })), { off: ['tabelas'], cover: false });
  assert.deepEqual(plain(box.out.scene(null)), { off: [], cover: true });
  const links = plain(box.out.links([{ id: 'a', name: 'N', so: ['placar', 'x', 'cenario'], theme: 'zzz', base: 'nao', game: 'game_1', background: 'url(x)', pos: 'meio', scale: 999, sound: 1 }, { id: 'a', so: ['placar'] }, { id: 'b', so: [] }], [{ id: 'v' }], [{ id: 'game_1' }]));
  assert.deepEqual(links, [{ id: 'a', name: 'N', so: ['placar', 'cenario'], theme: '', base: '', game: 'game_1', background: '', pos: 'full', scale: 100, sound: false }]);
});
