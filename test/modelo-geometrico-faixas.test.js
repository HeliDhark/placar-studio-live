'use strict';

// Faixas do Modelo Geométrico (gol, cartão, substituição, VAR): regras puras e posição guardada na cena.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/overlay-linha.js', 'public/js/linha-strips.js', 'public/js/geo-strips.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
}
const R = () => window.PlacarGeoStripRules;
const plain = value => JSON.parse(JSON.stringify(value));
const game = (teams = {}) => ({
  id: 'game_1',
  match: { scoreHome: 1, scoreAway: 0, period: 'FIRST_HALF' },
  teams: {
    home: { abbr: 'FLA', name: 'Flamengo', primary: '#c3281e', secondary: '#000000', ...(teams.home || {}) },
    away: { abbr: 'PAL', name: 'Palmeiras', primary: '#006437', secondary: '#ffffff', ...(teams.away || {}) }
  },
  lineups: { home: { starters: [{ number: '9', name: 'Pedro', photo: '/pedro.png' }], bench: [{ number: '27', name: 'Bruno Henrique', photo: '/bh.png' }] }, away: { starters: [], bench: [] } }
});
const ev = (type, data, extra = {}) => ({ id: 5, gameId: 'game_1', type, minute: "21'", data, ...extra });

test('gol: faixa de cima com o time, autor e minuto, foto, barras preto + cor do time', () => {
  const [strip] = plain(R().fromEvent(ev('goal', { side: 'home', scorer: { number: '9', name: 'Pedro' } }), game(), {}));
  assert.deepEqual(strip, { key: 'goal', kind: 'goal', colors: ['#000000', '#c3281e'], top: 'FLAMENGO', line: "PEDRO 21'", lines: [], card: '', photo: '/pedro.png', hold: 6000 });
  assert.deepEqual(plain(R().fromEvent(ev('goal', { side: 'home' }), game(), {})), [], 'gol sem autor: sem faixa');
  const [scorer] = plain(R().fromEvent(ev('scorer', { side: 'away', number: '10', name: '' }), game(), {}));
  assert.deepEqual([scorer.top, scorer.line, scorer.photo], ['PALMEIRAS', "Nº 10 21'", '']);
});

test('time escuro: as barras usam a secundária; secundária também escura vira cinza escuro', () => {
  assert.deepEqual(plain(R().teamColors({ primary: '#000000', secondary: '#ffffff' })), ['#000000', '#ffffff']);
  assert.deepEqual(plain(R().teamColors({ primary: '#0a0a0a', secondary: '#111111' })), ['#000000', '#363636']);
});

test('cartão: amarelo, vermelho e segundo amarelo (vermelho)', () => {
  const card = type => plain(R().fromEvent(ev('card', { side: 'home', type, number: '9', name: 'Pedro' }), game(), {}))[0];
  assert.deepEqual([card('yellow').kind, card('yellow').card, card('yellow').line, card('yellow').photo], ['card', 'yellow', "PEDRO 21'", '/pedro.png']);
  assert.equal(card('red').card, 'red');
  assert.equal(card('secondYellow').card, 'red');
});

test('substituição: entra ▲ e sai ▼, foto de quem entra; várias trocas viram faixas em sequência', () => {
  const strips = plain(R().fromEvent(ev('sub', { events: [{ side: 'home', pairs: [{ inNumber: '27', inName: 'Bruno Henrique', outNumber: '9', outName: 'Pedro' }] }] }, { minute: "60'" }), game(), {}));
  assert.equal(strips.length, 1);
  assert.deepEqual([strips[0].kind, strips[0].top, strips[0].photo, strips[0].hold], ['sub', "FLAMENGO · SUBSTITUIÇÃO 60'", '/bh.png', 7000]);
  assert.deepEqual(strips[0].lines, [{ dir: 'in', text: 'BRUNO HENRIQUE' }, { dir: 'out', text: 'PEDRO' }]);
  const two = plain(R().fromEvent(ev('sub', { events: [{ side: 'home', pairs: [{ inName: 'A', outName: 'B' }, { inName: 'C', outName: 'D' }] }] }), game(), {}));
  assert.deepEqual(two.map(item => item.lines[0].text), ['A', 'C']);
});

test('VAR: checando fica no ar (cinza, sem foto), decisão some sozinha, decisão de vermelho emenda o cartão', () => {
  const [check] = plain(R().fromEvent(ev('var', { phase: 'check', kind: 'check', motive: 'Possível pênalti', side: 'home' }), game(), {}));
  assert.deepEqual([check.kind, check.top, check.line, check.colors[1], check.photo, check.sticky], ['var', 'VAR · FLAMENGO', 'CHECANDO POSSÍVEL PÊNALTI', '#737373', '', true]);
  const [neutral] = plain(R().fromEvent(ev('var', { phase: 'check', kind: 'monitor' }), game(), {}));
  assert.deepEqual([neutral.top, neutral.line], ['VAR', 'REVISÃO NO MONITOR']);
  const decided = plain(R().fromEvent(ev('var', { phase: 'decision', side: 'home', decision: 'redCard', number: '9', name: 'Pedro' }), game(), {}));
  assert.deepEqual(decided.map(item => [item.kind, item.line]), [['var', 'CARTÃO VERMELHO'], ['card', "PEDRO 21'"]]);
  assert.equal(decided[0].hold, 5000);
  assert.deepEqual(plain(R().fromEvent(ev('var', { phase: 'clear' }), game(), {})).map(item => item.clear), [true]);
});

test('servidor: posição das faixas do Geométrico guardada na cena', () => {
  const { migrateState } = require('../server');
  const value = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'default-state.json'), 'utf8'));
  value.visuals.items[0].modules.scoreboard = { ...value.visuals.items[0].modules.scoreboard, template: 'geometrico', stripX: '40', stripY: -25 };
  value.visuals.items[1].modules.scoreboard = { ...value.visuals.items[1].modules.scoreboard, template: 'geometrico', stripX: 'x' };
  migrateState(value);
  const [first, second] = value.visuals.items.map(item => item.modules.scoreboard);
  assert.deepEqual([first.stripX, first.stripY, second.stripX, second.stripY], [40, -25, 0, 0]);
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'control.html'), 'utf8');
  assert.ok(html.includes('data-visual-field="stripX"') && html.includes('data-visual-field="stripY"') && html.includes('id="visualGeoStrips"'));
});
