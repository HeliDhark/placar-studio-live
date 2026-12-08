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

test('tema TV Globo: CSS carregado no painel, só com data-panel-theme=globo e as cores das artes do TV Globo', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/control.html'), 'utf8');
  assert.ok(html.includes('css/panel-theme-globo.css'));
  const css = fs.readFileSync(path.join(__dirname, '../public/css/panel-theme-globo.css'), 'utf8');
  // Toda regra vale só no tema TV Globo (o Padrão e o SporTV não mudam).
  const selectors = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].map(match => match[1].trim()).filter(selector => !selector.startsWith('@media'));
  assert.ok(selectors.length > 20);
  const flat = selector => { let text = selector; while (/\([^()]*\)/.test(text)) text = text.replace(/\([^()]*\)/g, ''); return text; };
  selectors.forEach(selector => flat(selector).split(',').forEach(part => assert.match(part, /data-panel-theme=globo/, part)));
  for (const color of ['#1b2a6b', '#cdfe92', '#2f59c4']) assert.ok(css.includes(color), color);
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

test('abertura do TV Globo: vinheta só com FUTEBOL (o ano é apagado onde ele está em cada momento) e o vídeo servido', () => {
  const window = {};
  vm.runInContext(read('public/js/theme-intro-globo.js'), vm.createContext({ window, Math }));
  const R = window.PlacarThemeIntroGloboRules;
  assert.equal(R.yearBox(0.8), null, 'com a bola ainda não tem ano');
  const fixed = R.yearBox(3);
  assert.ok(fixed.x0 <= 638 - 10 && fixed.x1 >= 977 + 10 && fixed.y0 <= 548 && fixed.y1 >= 632, 'cobre o "2025" parado');
  const sliding = R.yearBox(1.55);
  assert.ok(sliding.x0 > fixed.x0 && sliding.x1 > fixed.x1, 'entrando: mais à direita');
  assert.ok(require('node:fs').existsSync(require('node:path').join(__dirname, '../public/assets/globo-futebol-abertura.mp4')));
  assert.match(read('server.js'), /'\.mp4': 'video\/mp4'/);
});

test('vinheta Futebol em código: momentos, bola encolhendo, letras se apertando, logo assentando e carregada no painel', () => {
  const window = {};
  vm.runInContext(read('public/js/vinheta-futebol.js'), vm.createContext({ window, Math, JSON }));
  const R = window.PlacarVinhetaFutebolRules;
  assert.deepEqual([0.02, 0.5, 1.4, 5].map(R.scene), ['black', 'ball', 'logo', 'logo']);
  assert.ok(R.ballRadius(0.1) > R.ballRadius(1.0) && R.ballRadius(1.0) > R.ballRadius(1.33), 'a bola se afasta');
  const [, fx] = R.FINAL.find(([ch]) => ch === 'F');
  assert.ok(R.letterLeft(fx, 1.37) > fx + 100, 'chega afastada');
  assert.equal(R.letterLeft(fx, 3), fx, 'assenta no lugar');
  assert.equal(R.logoOffset(3), 0);
  assert.deepEqual(R.FINAL.map(([ch]) => ch).join(''), 'FUTEBOL', 'só FUTEBOL, sem o ano');
  for (const ch of 'FUTEBOL') assert.match(R.GLYPHS[ch], /^M[-\d.\s LMZ]+Z$/);
  assert.equal((R.GLYPHS.B.match(/M/g) || []).length, 3, 'B com os dois furos');
  const html = read('public/control.html');
  assert.ok(html.indexOf('js/vinheta-futebol.js') < html.indexOf('js/theme-intro-globo.js'));
  assert.ok(require('node:fs').existsSync(require('node:path').join(__dirname, '../public/assets/globo-logo.svg')));
  assert.ok(require('node:fs').existsSync(require('node:path').join(__dirname, '../public/assets/globo-futebol-2026.mp4')), 'vídeo original da vinheta');
  const src = read('public/js/vinheta-futebol.js');
  assert.ok(src.includes('globo-futebol-2026.mp4'));
  assert.ok(!src.includes("getContext('webgl'"), 'a bola é a do vídeo, não mais em código');
});
