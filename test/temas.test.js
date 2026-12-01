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
