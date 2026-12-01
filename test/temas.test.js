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

test('lista: Padrão e SporTV; escolha estranha volta ao Padrão', () => {
  assert.deepEqual([...T.THEMES].map(theme => theme.id), ['padrao', 'sportv']);
  assert.deepEqual(['sportv', 'padrao', 'x', null].map(T.cleanTheme), ['sportv', 'padrao', 'padrao', 'padrao']);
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
  vm.runInNewContext(read('public/js/theme-intro.js'), { window: own });
  const I = own.PlacarThemeIntroRules;
  const starts = [...I.PARTS].map(part => part[1]);
  assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
  assert.deepEqual([0, 23.9, 24, 50, 70, 115, 150, 185, 200, 241].map(I.partAt), ['mark', 'mark', 'name', 'cyan', 'giant', 'box', 'rowsBig', 'outline', 'logo', 'logo']);
  assert.deepEqual([90, 94, 98, 102, 106, 109].map(I.lettersAt), [0, 1, 3, 4, 5, 6]);
  assert.equal(I.track([[0, 0], [10, 100]], 5), 50);
  assert.ok(I.END < I.TOTAL && I.TOTAL / I.FPS < 8.5);
  assert.ok(fs.existsSync(path.resolve(__dirname, '..', 'public/assets/sportv-abertura.wav')));
  assert.deepEqual([...T.THEMES].map(theme => Boolean(theme.intro)), [false, true]);
  ['overlay.html', 'vinheta.html'].forEach(file => assert.doesNotMatch(read(`public/${file}`), /theme-intro/));
});
