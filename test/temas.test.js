'use strict';

// Temas do painel: lista, escolha guardada e tema SporTV sem mexer no que vai ao ar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const window = {};
vm.runInNewContext(read('public/js/themes.js'), { window });
const T = window.PlacarThemes;

test('lista: Padrão, SporTV e TV Globo; escolha estranha volta ao Padrão', () => {
  assert.deepEqual([...T.THEMES].map(theme => theme.id), ['padrao', 'sportv', 'globo']);
  assert.deepEqual(['sportv', 'globo', 'padrao', 'x', null].map(T.cleanTheme), ['sportv', 'globo', 'padrao', 'padrao', 'padrao']);
});

test('mini placar: siglas, gols, relógio e onde está', () => {
  const game = { name: 'Jogo 1', teams: { home: { abbr: 'cfc' }, away: {} }, match: { scoreHome: 2, scoreAway: '1' } };
  assert.deepEqual({ ...T.gameCard(game, '15:00', ['Cena 1']) }, { name: 'Jogo 1', home: 'CFC', away: 'VIS', scoreHome: 2, scoreAway: 1, clock: '15:00', where: 'na Cena 1' });
  assert.equal(T.gameCard(game, '', ['A', 'B']).where, 'em 2 cenas');
  assert.equal(T.gameCard(null, '', []).where, 'sem cena');
});

test('tema só no painel: toda regra presa ao atributo, e nenhuma tela do ar carrega a folha', () => {
  const css = read('public/css/panel-theme-sportv.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@font-face\{[^}]*\}/g, '').replace(/@media[^{]*\{/g, '');
  [...css.matchAll(/([^{}]+)\{/g)].map(match => match[1].trim()).filter(Boolean).forEach(selector => assert.match(selector, /data-panel-theme=sportv/, selector));
  ['overlay.html', 'vinheta.html'].forEach(file => assert.doesNotMatch(read(`public/${file}`), /panel-theme|themes\.js/));
  const html = read('public/control.html');
  assert.ok(html.indexOf('id="themeButton"') < html.indexOf('class="sidebar-foot"'));
});

test('abertura do SporTV: partes na ordem do vídeo, letras uma a uma e só no painel', () => {
  const own = {};
  vm.runInNewContext(read('public/js/sportv-institucional.js'), { window: own });
  const I = own.PlacarInstitucionalRules;
  const starts = [...I.PARTS].map(part => part[1]);
  assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
  assert.deepEqual([0, 23.9, 24, 50, 70, 115, 150, 185, 200, 241].map(I.partAt), ['mark', 'mark', 'name', 'cyan', 'giant', 'box', 'rowsBig', 'outline', 'logo', 'logo']);
  assert.deepEqual([90, 94, 98, 102, 106, 109].map(I.lettersAt), [0, 1, 3, 4, 5, 6]);
  assert.equal(I.track([[0, 0], [10, 100]], 5), 50);
  assert.ok(I.END < I.TOTAL && I.TOTAL / I.FPS < 8.5);
  assert.ok(fs.existsSync(path.resolve(__dirname, '..', 'public/assets/sportv-abertura.wav')));
  assert.deepEqual([...T.THEMES].map(theme => Boolean(theme.intro)), [false, true, true]);
  ['overlay.html', 'vinheta.html'].forEach(file => assert.doesNotMatch(read(`public/${file}`), /theme-intro/));
});

test('vinheta Institucional: vazio volta ao padrão, cor só #rrggbb, textos curtos e degraus de qualquer palavra', () => {
  const own = {};
  vm.runInNewContext(read('public/js/sportv-institucional.js'), { window: own });
  const I = own.PlacarInstitucionalRules;
  const base = I.options(null);
  assert.equal(base.word, 'sportv');
  assert.equal(base.outline, 'Campeão');
  assert.equal(base.colors.cyan, '#1cffee');
  const mine = I.options({ name: '  Canal   do Hugo ', word: 'x'.repeat(40), outline: '', colors: { cyan: '#00ff00', navy: 'red' } });
  assert.equal(mine.name, 'Canal do Hugo');
  assert.equal(mine.word.length, 14);
  assert.equal(mine.outline, 'Campeão');
  assert.deepEqual([mine.colors.cyan, mine.colors.navy], ['#00ff00', '#0a003f']);
  assert.deepEqual([...I.chunks('sportv')], ['sp', 'or', 't', 'v']);
  assert.equal(I.chunks('Institucional').join(''), 'Institucional');
  assert.ok(I.chunks('Institucional').length <= 4);
});

test('tema TV Globo: CSS carregado no painel, só com data-panel-theme=globo, nas cores da Institucional e na Globotipo', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/control.html'), 'utf8');
  assert.ok(html.includes('css/panel-theme-globo.css'));
  const css = fs.readFileSync(path.join(__dirname, '../public/css/panel-theme-globo.css'), 'utf8');
  // Toda regra vale só no tema TV Globo (o Padrão e o SporTV não mudam).
  const selectors = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].map(match => match[1].trim()).filter(selector => !selector.startsWith('@media'));
  assert.ok(selectors.length > 20);
  const flat = selector => { let text = selector; while (/\([^()]*\)/.test(text)) text = text.replace(/\([^()]*\)/g, ''); return text; };
  selectors.forEach(selector => flat(selector).split(',').forEach(part => assert.match(part, /data-panel-theme=globo/, part)));
  for (const color of ['#08174d', '#304adf', '#40eaf0', '#eee819']) assert.ok(css.includes(color), color);
  assert.match(css, /Globotipo Web Light/);
  assert.doesNotMatch(css, /backdrop-filter:blur/, 'blocos chapados, sem vidro');
  assert.deepEqual([...[...T.THEMES].find(theme => theme.id === 'globo').colors], ['#08174d', '#304adf', '#40eaf0']);
});

test('abertura do TV Globo: degrau de 3 faixas, aba que nasce do quadradinho e passa do tamanho; carregada no painel', () => {
  const window = {};
  vm.runInContext(read('public/js/theme-intro-globo.js'), vm.createContext({ window, Math }));
  const R = window.PlacarThemeIntroGloboRules;
  const rows = [0, 1, 2].map(row => R.stairTimes(100, row));
  assert.deepEqual(rows.map(row => row.enter), [100, 145, 190], 'cada faixa entra um pouco depois da de cima');
  rows.forEach(row => assert.ok(row.enter < row.enterEnd && row.enterEnd < row.leave && row.leave < row.leaveEnd));
  const frames = R.tabFrames(200, 40);
  assert.equal(frames[0].transform, 'scaleX(0.200) scaleY(0)', 'começa num quadradinho');
  assert.ok(frames.some(frame => frame.transform.startsWith('scaleX(1.12)')), 'passa do tamanho');
  assert.equal(frames[frames.length - 1].transform, 'scaleX(1) scaleY(1)');
  assert.ok(read('public/control.html').includes('js/theme-intro-globo.js'));
  assert.match(read('public/js/themes.js'), /theme\.intro === 'globo' \? window\.PlacarThemeIntroGlobo/);
});

test('Institucional da Globo: padrão só FUTEBOL, ajustes limpos, tipos da Mesa, tempos de troca e carregada no painel e no ar', () => {
  const R = require('../public/js/globo-vinheta');
  const d = R.cleanConfig(undefined);
  assert.equal(d.lines, 'FU\nTE\nBOL');
  assert.equal(d.caption, ''); assert.equal(d.edition, ''); assert.equal(d.showCaption, false);
  const c = R.cleanConfig({ lines: 'SE\nLE\nÇÃO', showCaption: true, caption: 'MASCULINA', edition: '2026', headlineFont: 'globotipo-web-bold', alignment: 'centro', colors: { tTL: '#ABCDEF', tTR: 'vermelho', outra: '#000000' } });
  assert.equal(c.headlineFont, 'globotipo-web-bold');
  assert.deepEqual(JSON.parse(JSON.stringify(c.colors)), { tTL: '#abcdef' });
  assert.equal(R.cleanConfig({ headlineFont: 'nada', alignment: 'torto' }).headlineFont, 'rubik');
  assert.deepEqual([R.animationOf('globoOne'), R.animationOf('globoTwo'), R.animationOf('institutional')], ['unica', 'troca', '']);
  const html = read('public/control.html');
  for (const piece of ['data-mesa-vinheta="globoOne"', 'data-mesa-vinheta="globoTwo"', 'id="mesaVinhetaE"', '<option value="globoTwo">', 'id="globoEditor"', 'fonts/globo-vinheta/globotipo.css', 'js/globo-vinheta.js']) assert.ok(html.includes(piece), piece);
  assert.ok(!html.includes('data-mesa-vinheta="institutional"'), 'a Institucional antiga saiu da Mesa');
  for (const page of ['public/overlay.html', 'public/vinheta.html']) { const p = read(page); assert.ok(p.includes('js/globo-vinheta.js') && p.includes('js/globo-vinheta-ball.js'), page); }
  assert.ok(read('public/js/theme-intro-globo.js').includes("PlacarGloboVinheta.create(layer, saved, { animation: 'troca' })"));
  const ctx = { window: {}, Date, Math, JSON, Number, String, Object, Array, Set, Map };
  vm.createContext(ctx);
  for (const file of ['public/js/common.js', 'public/js/control-rules.js']) vm.runInContext(read(file), ctx);
  const rules = ctx.window.PlacarRules;
  const times = rules.vinhetaTimes('globoTwo', 1000, 1300, true);
  assert.ok(times.cut > 0 && times.cut < times.release && times.release <= 4521, 'a cena troca escondida, antes do fim');
  assert.ok(require('node:fs').existsSync(require('node:path').join(__dirname, '../public/assets/globo-vinheta.m4a')));
});

test('editor da Institucional: janela com prévia, uma cor/duas cores, cenas e cores da cena escolhida', () => {
  const html = read('public/control.html');
  for (const piece of ['id="globoEditorOpen"', 'id="globoPreview"', 'data-gv-mode="unica"', 'data-gv-mode="troca"', 'id="globoPlay"', 'id="globoTime"', 'data-gv-scene="ball"', 'data-gv-scene="symbol"', 'data-gv-scene="title"', 'id="globoColors"', 'id="globoColorsReset"']) assert.ok(html.includes(piece), piece);
  assert.ok(!html.includes('<details id="globoEditor"'), 'não é mais um bloco pequeno dentro do cartão');
  const window = { PlacarGloboVinhetaRules: require('../public/js/globo-vinheta'), PlacarControl: { registerArea() {}, getState: () => null } };
  const el = () => ({ addEventListener() {}, querySelector: () => el(), querySelectorAll: () => [] });
  const document = { getElementById: () => el() };
  vm.runInContext(read('public/js/mesa-globo-vinheta.js'), vm.createContext({ window, document, Object, JSON }));
  const E = window.PlacarGloboEditorRules;
  const keys = (mode, scene) => [...E.colorGroups(mode, scene)].map(([name, fields]) => name + ':' + [...fields].map(field => field[0]).join(','));
  assert.deepEqual(keys('troca', 'ball'), ['Fundo:bTL,bTR,bBL,bBR,bMid', 'Bola:ballLight,ballShadow,ballRim,ballHalo']);
  assert.deepEqual(keys('troca', 'symbol'), ['Fundo:sTL,sTR,sBL,sBR,sMid', 'Símbolo:sMetal,sBevel,sWindowLeft,sWindowRight,sShadow']);
  assert.deepEqual(keys('troca', 'title')[2], 'Letreiro:titleColor,subtitleColor,yearColor');
  assert.deepEqual(keys('unica', 'ball')[0], 'Fundo:tTL,tTR,tBL,tBR,tMid', 'na uma cor o fundo da bola é o da cartela');
  const C = window.PlacarGloboVinhetaRules.COLORS;
  ['ball', 'symbol', 'title'].forEach(scene => E.colorGroups('troca', scene).forEach(([, fields]) => fields.forEach(([key]) => assert.ok(Object.hasOwn(C, key), key))));
  assert.deepEqual([0.86, 1.73, 2.74].map(t => E.sceneAt('troca', t)), ['ball', 'symbol', 'title']);
  assert.deepEqual([0.86, 1.73].map(t => E.sceneAt('unica', t)), ['ball', 'title']);
});

test('Institucional da Globo só no placar da Globo (Modelo TV): o ar não toca nos outros e o painel avisa', () => {
  assert.match(read('public/js/overlay.js'), /globoVinhetaPlayer\.update\([^;]*active: scoreboardModule\.template === 'tv'/);
  const ctx = { window: {}, Date, Math, JSON, Number, String, Object, Array, Set, Map };
  vm.createContext(ctx);
  for (const file of ['public/js/common.js', 'public/js/board-model.js', 'public/js/control-rules.js']) vm.runInContext(read(file), ctx);
  const rules = ctx.window.PlacarRules;
  const scenes = template => ({ visuals: { items: [{ id: 'v1', modules: { scoreboard: { enabled: true, template } } }] } });
  const ask = kind => ({ visual: { vinhetaShow: { action: 'show', kind } } });
  assert.equal(rules.missingOutput(scenes('tv'), ask('globoTwo')), '');
  assert.match(rules.missingOutput(scenes('soma'), ask('globoOne')), /não existe no placar Soma/);
  assert.match(rules.missingOutput(scenes('tv'), ask('halftime')), /não existe no placar TV Globo/, 'a do SporTV continua só no SporTV');
});
