'use strict';

// Modelo de placar único (10/12/2026): um modelo para todas as cenas, plano B e tema do painel seguindo o modelo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const B = require('../public/js/board-model');
const plain = value => JSON.parse(JSON.stringify(value));
const scene = (id, template, enabled = true) => ({ id, name: id, modules: { scoreboard: { enabled, template } } });
const state = (visual = {}, items = [scene('v1', 'soma'), scene('v2', 'sportv')]) => ({ visual, visuals: { items } });

test('modelos: os cinco, nomes, temas e limpeza', () => {
  assert.deepEqual(B.MODELS.map(item => item.id), ['tv', 'sportv', 'geometrico', 'soma', 'linha']);
  assert.deepEqual(B.MODELS.map(item => item.label), ['TV Globo', 'SporTV', 'Geométrico', 'Soma', 'Linha']);
  assert.deepEqual(['tv', 'sportv', 'geometrico', 'soma', 'linha'].map(B.themeOf), ['globo', 'sportv', 'padrao', 'padrao', 'padrao']);
  assert.equal(B.cleanModel('soma'), 'soma');
  assert.equal(B.cleanModel('brasileirao'), '');
});

test('estado antigo sem modelo guardado: começa igual à primeira cena com placar ligado (nada muda no ar)', () => {
  assert.equal(B.defaultModel(state()), 'soma');
  assert.equal(B.defaultModel(state({}, [scene('v1', 'linha', false), scene('v2', 'geometrico')])), 'geometrico');
  assert.equal(B.defaultModel(state({}, [])), 'tv');
  assert.equal(B.boardModel(state({ boardModel: 'sportv' })), 'sportv');
  assert.equal(B.boardModel(state({ boardModel: 'xx' })), 'soma');
});

test('plano B limpo: só modelos válidos, sem repetir e sem o modelo no ar', () => {
  assert.deepEqual(plain(B.cleanFallback(['soma', 'sportv', 'soma', 'xx', 'tv'], 'tv')), ['soma', 'sportv']);
  assert.deepEqual(plain(B.cleanFallback('nada', 'tv')), []);
});

test('o que cada modelo tem (até a tabela completa) e de onde vem a arte', () => {
  assert.equal(B.modelHas('soma', 'tableShow'), true);
  assert.equal(B.modelHas('soma', 'rankingShow'), false);
  assert.equal(B.modelHas('sportv', 'rankingShow'), true);
  assert.equal(B.modelHas('geometrico', 'splitShow'), false);
  assert.equal(B.modelHas('tv', 'vinhetaShow', 'globoTwo'), true);
  assert.equal(B.modelHas('sportv', 'vinhetaShow', 'globoOne'), false);
  assert.equal(B.modelHas('sportv', 'vinhetaShow', 'halftime'), true);
  assert.equal(B.modelHas('tv', 'vinhetaShow', 'highlights'), false);
  const soma = state({ boardModel: 'soma', boardFallback: ['geometrico', 'sportv'] });
  assert.deepEqual(plain(B.resolveArt(soma, 'tableShow')), { model: 'soma', via: false });
  assert.deepEqual(plain(B.resolveArt(soma, 'rankingShow')), { model: 'sportv', via: true });
  assert.equal(B.resolveArt(state({ boardModel: 'soma' }), 'rankingShow'), null, 'sem plano B: não aparece');
  assert.equal(B.resolveArt(state({ boardModel: 'soma', boardFallback: ['geometrico'] }), 'rankingShow'), null, 'nenhum da lista tem');
});

test('plano B no ar: cada modelo da lista só recebe o que o modelo no ar não tem e nenhum anterior cobre', () => {
  const plan = plain(B.fallbackPlan(state({ boardModel: 'soma', boardFallback: ['tv', 'sportv'] })));
  assert.deepEqual(plan, [{ model: 'tv', keys: ['vinhetaShow:globoOne', 'vinhetaShow:globoTwo'] }, { model: 'sportv', keys: ['rankingShow', 'splitShow', 'vinhetaShow:highlights', 'vinhetaShow:halftime', 'vinhetaShow:premiere', 'vinhetaShow:institutional', 'vinhetaShow:custom'] }]);
  assert.deepEqual(plain(B.fallbackPlan(state({ boardModel: 'sportv', boardFallback: ['tv'] }))), [{ model: 'tv', keys: ['vinhetaShow:globoOne', 'vinhetaShow:globoTwo'] }]);
  assert.deepEqual(plain(B.fallbackPlan(state({ boardModel: 'soma' }))), []);
});

test('toda cena desenha com o modelo no ar; o modelo antigo fica guardado; links com tema próprio não mudam', () => {
  const raw = state({ boardModel: 'linha' });
  raw.artLinks = [{ id: 'l1', theme: 'sportv', so: ['tabelas'] }];
  const view = B.withBoardModel(raw);
  assert.deepEqual(view.visuals.items.map(item => item.modules.scoreboard.template), ['linha', 'linha']);
  assert.deepEqual(raw.visuals.items.map(item => item.modules.scoreboard.template), ['soma', 'sportv'], 'o original não muda');
  assert.equal(view.artLinks[0].theme, 'sportv');
});

test('servidor guarda o modelo e o plano B limpos', () => {
  const server = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  // Sem escolha na barra, nada é gravado: o modelo acompanha a cena principal (como antes) até o operador escolher.
  assert.match(server, /value\.visual\.boardModel = BoardModel\.cleanModel\(value\.visual\.boardModel\);/);
  assert.equal(B.boardModel(state({ boardModel: '' }, [scene('v1', 'linha')])), 'linha');
  // A lista fica como o operador deixou (pôr no ar um modelo da lista e voltar não apaga nada); o modelo no ar só é pulado na hora de usar.
  assert.match(server, /value\.visual\.boardFallback = BoardModel\.cleanFallback\(value\.visual\.boardFallback, ''\)/);
  assert.deepEqual(plain(B.fallbackPlan(state({ boardModel: 'sportv', boardFallback: ['sportv', 'tv'] }))), [{ model: 'tv', keys: ['vinhetaShow:globoOne', 'vinhetaShow:globoTwo'] }]);
});

const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
function browser(files) {
  const ctx = { window: {}, Date, Math, JSON, Number, String, Object, Array, Set, Map, URLSearchParams };
  vm.createContext(ctx);
  files.forEach(file => vm.runInContext(read(file), ctx, { filename: file }));
  return ctx.window;
}

test('plano B na tela do OBS: a moldura só desenha os pedidos dela, sem placar', () => {
  const w = browser(['public/js/board-model.js', 'public/js/arts.js']);
  const raw = state({ boardModel: 'soma', boardFallback: ['sportv'], rankingShow: { id: 5, action: 'show' }, halfStatsShow: { id: 6, action: 'show' } });
  const link = { id: 'plano-b', base: 'v1', theme: 'sportv', so: ['estatisticas'], sound: false };
  const view = w.PlacarArts.view(w.PlacarBoardModel.withBoardModel(raw), { link, only: ['rankingShow'] });
  assert.equal(view.state.visual.rankingShow.action, 'show');
  assert.equal(view.state.visual.halfStatsShow.action, 'hide', 'o Soma já desenha a tela de estatísticas: o plano B não repete');
  assert.equal(view.state.visual.scoreboardVisible, false);
  const scene = view.state.visuals.items.find(item => item.id === 'v1');
  assert.equal(scene.modules.scoreboard.template, 'sportv');
  const overlay = read('public/js/overlay.js');
  assert.match(overlay, /withBoardModel\(rawState\)/);
  assert.match(overlay, /fallbackPlan\(boarded\)/);
  for (const page of ['public/overlay.html', 'public/control.html']) assert.ok(read(page).indexOf('js/board-model.js') < read(page).indexOf('js/arts.js'), page);
});

test('aviso do painel segue o modelo no ar e o plano B', () => {
  const w = browser(['public/js/common.js', 'public/js/board-model.js', 'public/js/control-rules.js']);
  const rules = w.PlacarRules;
  const ask = (key, extra = {}) => ({ visual: { [key]: { action: 'show', ...extra } } });
  assert.match(rules.missingOutput(state({ boardModel: 'soma' }), ask('rankingShow')), /não existe no placar Soma/);
  assert.equal(rules.missingOutput(state({ boardModel: 'soma', boardFallback: ['sportv'] }), ask('rankingShow')), '');
  assert.equal(rules.missingOutput(state({ boardModel: 'tv' }), ask('vinhetaShow', { kind: 'globoTwo' })), '');
  assert.match(rules.missingOutput(state({ boardModel: 'soma' }), ask('vinhetaShow', { kind: 'globoOne' })), /Soma/);
  assert.deepEqual([...rules.templatesOn(state({ boardModel: 'linha' }))], ['linha', 'linha']);
});

test('barra lateral: bloco PLACAR com os cinco modelos e o plano B; o tema segue o modelo', () => {
  const html = read('public/control.html');
  for (const piece of ['id="boardPicker"', 'id="boardFallback"', 'js/board-picker.js']) assert.ok(html.includes(piece), piece);
  assert.ok(html.indexOf('id="boardPicker"') > html.indexOf('aria-label="Áreas do painel"') && html.indexOf('id="boardPicker"') < html.indexOf('class="sidebar-foot"'), 'logo depois das páginas');
  const picker = read('public/js/board-picker.js');
  assert.match(picker, /queuePatch\(\{ visual: \{ boardModel/);
  assert.match(picker, /queuePatch\(\{ visual: \{ boardFallback/);
  assert.match(picker, /themeOf\(/);
  assert.match(picker, /model !== lastModel && B\.cleanModel\(\(state\.visual \|\| \{\}\)\.boardModel\)/, 'sem escolha na barra o tema não muda');
  assert.match(read('public/js/themes.js'), /window\.PlacarThemes\.pick = pick/);
});

test('Ao vivo: some a arte que o modelo não tem; a do plano B ganha "via"', () => {
  const w = browser(['public/js/board-model.js', 'public/js/live-tabs.js']);
  const L = w.PlacarLiveTabsRules;
  const ranking = L.artById('ranking');
  assert.deepEqual(plain(L.availability(state({ boardModel: 'soma' }), ranking)), { show: false, via: '' });
  assert.deepEqual(plain(L.availability(state({ boardModel: 'soma', boardFallback: ['sportv'] }), ranking)), { show: true, via: 'SporTV' });
  assert.deepEqual(plain(L.availability(state({ boardModel: 'sportv' }), ranking)), { show: true, via: '' });
  assert.deepEqual(plain(L.availability(state({ boardModel: 'soma' }), L.artById('table'))), { show: true, via: '' });
  assert.deepEqual(plain(L.availability(state({ boardModel: 'soma' }), L.artById('events'))), { show: true, via: '' }, 'arte sem pedido próprio sempre aparece');
  assert.deepEqual([...L.visibleArts(state({ boardModel: 'geometrico' }))].map(art => art.id).filter(id => ['ranking', 'split'].includes(id)), []);
});

test('Mesa e Cenas seguem o modelo: vinhetas só do modelo; sem escolha de modelo na cena', () => {
  const mesa = read('public/js/mesa.js');
  assert.match(mesa, /const B = window\.PlacarBoardModel;[\s\S]*B\.resolveArt\(state, 'vinhetaShow', kind\)/);
  const scenes = read('public/js/scenes.js');
  assert.match(scenes, /PlacarBoardModel\.boardModel\(/);
  assert.match(read('public/control.html'), /id="sceneBoardModelNote"/);
});
