'use strict';

// Modelo Geométrico: servidor (modelo por cena e o placar aberto pelo botão), painel e regras puras do placar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('servidor: cena aceita o Modelo Geométrico e guarda se o placar está aberto', () => {
  const { migrateState } = require('../server');
  const value = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'default-state.json'), 'utf8'));
  value.visuals.items[0].modules.scoreboard = { ...value.visuals.items[0].modules.scoreboard, template: 'geometrico', open: 1, x: 10 };
  value.visuals.items[1].modules.scoreboard = { ...value.visuals.items[1].modules.scoreboard, template: 'geometrico' };
  migrateState(value);
  const [first, second] = value.visuals.items.map(item => item.modules.scoreboard);
  assert.deepEqual([first.template, first.open, first.x], ['geometrico', true, 10]);
  assert.deepEqual([second.template, second.open], ['geometrico', false], 'sem o campo: fechado');
});

test('painel: opção do modelo e botão único de Nome no placar', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'control.html'), 'utf8');
  assert.ok(html.includes('<option value="geometrico">Modelo Geométrico</option>'));
  assert.ok(!html.includes('id="visualGeoOpen"'));
  assert.ok(!html.includes('id="liveGeoOpen"'));
  assert.ok(html.includes('id="nameRevealShow"'));
  assert.ok(html.includes('data-name-reveal="both"'));
  assert.ok(!html.includes('data-name-reveal="home"'));
  assert.ok(!html.includes('data-name-reveal="away"'));
  // .button é inline-flex: sem esta regra o atributo hidden não esconde os botões nos outros modelos.
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'control-base.css'), 'utf8');
  assert.ok(css.includes('.button[hidden]{display:none}'), 'botão escondido de verdade');
});

// Regras puras (Node, sem navegador).
const vm = require('node:vm');
const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
for (const file of ['public/js/common.js', 'public/js/overlay-linha.js', 'public/js/overlay-geometrico.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
}
const R = () => window.PlacarGeometricoRules;
const plain = value => JSON.parse(JSON.stringify(value));
const NOW = 1_800_000_000_000;
const game = (match = {}, teams = {}) => ({
  match: { scoreHome: 2, scoreAway: 1, period: 'SECOND_HALF', additionalTime: 0, competition: 'Campeonato Brasileiro', clock: { seconds: 70 * 60 + 5, running: false, mode: 'countup', displayMode: 'continuous' }, ...match },
  teams: {
    home: { abbr: 'fla', name: 'Flamengo', primary: '#c3281e', secondary: '#000000', textColor: '#ffffff', crest: '/fla.png', ...(teams.home || {}) },
    away: { abbr: 'PAL', name: 'Palmeiras', primary: '#006437', secondary: '#006437', textColor: '#ffffff', crest: '', ...(teams.away || {}) }
  }
});

test('retrato: siglas, nomes, faixas, contornos, placar e campeonato', () => {
  const snap = plain(R().geoSnapshot(game(), NOW));
  assert.deepEqual(snap.home, { abbr: 'FLA', name: 'FLAMENGO', crest: '/fla.png', strip: '#c3281e', stripPaint: 'linear-gradient(90deg, #c3281e 0.00% 50.00%, #363636 50.00% 100.00%)', ring: ['#c3281e', '#000000'], reds: 0 });
  assert.match(snap.away.stripPaint, /^linear-gradient\(90deg, .* 0\.00% 50\.00%, #006437 50\.00% 100\.00%\)$/, 'visitante: a principal na ponta de fora (direita)');
  assert.equal(snap.away.ring[0], '#006437');
  assert.notEqual(snap.away.ring[1], '#006437', 'secundária igual: principal escurecida');
  assert.deepEqual([snap.homeScore, snap.awayScore, snap.competition], [2, 1, 'CAMPEONATO BRASILEIRO']);
  assert.equal(plain(R().geoSnapshot(game({}, { home: { primary: '#000000' } }), NOW)).home.strip, '#363636', 'preto vira cinza escuro');
  const empty = plain(R().geoSnapshot(game({}, { home: { abbr: '', name: '' } }), NOW));
  assert.deepEqual([empty.home.abbr, empty.home.name], ['CAS', 'CAS']);
});

test('relógio: corrido só o tempo, por tempo com o período, acréscimo à parte, contexto sem relógio', () => {
  const byHalf = seconds => ({ seconds, running: false, mode: 'countup', displayMode: 'period' });
  assert.deepEqual(plain(R().geoSnapshot(game({ additionalTime: 3 }), NOW).clock), { text: '70:05', added: '+3', continuous: true });
  assert.deepEqual(plain(R().geoSnapshot(game({ additionalTime: 3, clock: byHalf(70 * 60 + 5) }), NOW).clock), { text: '2T 25:05', added: '+3', continuous: false });
  assert.deepEqual(plain(R().geoSnapshot(game({ period: 'FIRST_HALF', clock: byHalf(21 * 60 + 9) }), NOW).clock), { text: '1T 21:09', added: '', continuous: false });
  const names = { PRE_GAME: 'PRÉ-JOGO', HALF_TIME: 'INTERVALO', EXTRA_INTERVAL: 'INT. PRORROGAÇÃO', PENALTIES: 'PÊNALTIS', FINISHED: 'FINAL' };
  for (const [period, text] of Object.entries(names)) assert.deepEqual(plain(R().geoSnapshot(game({ period, additionalTime: 4 }), NOW).clock), { text, added: '', continuous: true }, period);
  assert.equal(R().geoSnapshot(game({ period: 'EXTRA_FIRST', clock: byHalf(95 * 60) }), NOW).clock.text, '1P 05:00');
  assert.equal(R().geoSnapshot(game({ period: 'EXTRA_FIRST', clock: { ...byHalf(95 * 60), displayMode: 'continuous' } }), NOW).clock.text, '95:00');
});

test('número de dois ou três dígitos diminui para caber; a forma não muda', () => {
  assert.deepEqual([R().digitScale(3), R().digitScale(10), R().digitScale(100)], [1, 0.62, 0.45]);
});
