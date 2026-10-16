'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'public/js/common.js'), 'utf8'), { window, Date, Math, JSON, Number, String, Object, Array });
const { model3PeriodLabel, model3TeamColors, model3Snapshot } = window.Placar;
const plain = value => JSON.parse(JSON.stringify(value));

const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

function game(overrides = {}) {
  return {
    id: 'game_1',
    match: {
      competition: 'Campeonato Brasileiro', period: 'SECOND_HALF', scoreHome: 2, scoreAway: 1, additionalTime: 4,
      clock: { seconds: 26 * 60 + 10, running: false, startedAt: null, mode: 'manual', precision: 'seconds', displayMode: 'continuous' },
      ...overrides.match
    },
    teams: {
      home: { name: 'Flamengo', abbr: 'FLA', primary: '#c8102e', secondary: '#111111', textColor: '#ffffff', crest: 'data:x', redCards: 1 },
      away: { name: 'Atlético Mineiro', abbr: 'CAM', primary: '#111111', secondary: '#ffffff', textColor: '#ffffff', crest: '', redCards: 0 }
    },
    penalties: {
      activeRoundId: 'round_2',
      rounds: [
        { id: 'round_1', home: [true, true, true, true, true], away: [true, true, true, true, true] },
        { id: 'round_2', home: [true, false, null, null, null], away: [false, null, null, null, null] }
      ]
    },
    ...overrides.root
  };
}

test('rótulos curtos de período do modelo 3', () => {
  const expected = {
    FIRST_HALF: '1T', SECOND_HALF: '2T', HALF_TIME: 'INT', EXTRA_FIRST: '1P', EXTRA_INTERVAL: 'INT', EXTRA_SECOND: '2P',
    PENALTY_WAIT: 'PEN', PENALTIES: 'PEN', FINISHED: 'FIM', PRE_GAME: 'PRÉ', WARMUP: 'PRÉ', QUALQUER: 'PRÉ'
  };
  for (const [period, label] of Object.entries(expected)) assert.equal(model3PeriodLabel(period), label, period);
});

test('cores do time: claro mais claro que escuro, hex válidos, cor inválida usa a padrão do lado', () => {
  const colors = model3TeamColors('#c8102e', 'home');
  for (const value of Object.values(colors)) assert.match(value, /^#[0-9a-f]{6}$/);
  assert.ok(luminance(colors.light) > luminance(colors.dark));
  assert.ok(luminance(colors.strip) > luminance('#c8102e'));
  assert.ok(luminance(colors.shine) > luminance(colors.strip));
  assert.deepEqual(plain(model3TeamColors('xx', 'away')), plain(model3TeamColors('#1769d2', 'away')));
  assert.deepEqual(plain(model3TeamColors('', 'home')), plain(model3TeamColors('#e33b2f', 'home')));
});

test('retrato do jogo: times, relógio, período e campeonato', () => {
  const snapshot = model3Snapshot(game());
  assert.equal(snapshot.home.abbr, 'FLA');
  assert.equal(snapshot.away.name, 'ATLÉTICO MINEIRO');
  assert.equal(snapshot.home.score, 2);
  assert.equal(snapshot.away.score, 1);
  assert.equal(snapshot.home.redCards, 1);
  assert.equal(snapshot.home.crest, 'data:x');
  assert.equal(snapshot.period, '2T');
  assert.equal(snapshot.clock, '26:10');
  assert.equal(snapshot.competition, 'CAMPEONATO BRASILEIRO');
  assert.deepEqual(plain(snapshot.home.colors), plain(model3TeamColors('#c8102e', 'home')));
});

test('acréscimo só em tempo corrido', () => {
  assert.equal(model3Snapshot(game()).added, 4);
  assert.equal(model3Snapshot(game({ match: { period: 'HALF_TIME' } })).added, 0);
});

test('pênaltis da rodada ativa e totais de todas as rodadas', () => {
  const { penalties } = model3Snapshot(game());
  assert.deepEqual(plain(penalties.home), ['hit', 'miss', null, null, null]);
  assert.deepEqual(plain(penalties.away), ['miss', null, null, null, null]);
  assert.equal(penalties.homeTotal, 6);
  assert.equal(penalties.awayTotal, 5);
});

test('nome vazio usa a sigla', () => {
  const data = game();
  data.teams.home.name = '';
  assert.equal(model3Snapshot(data).home.name, 'FLA');
});
