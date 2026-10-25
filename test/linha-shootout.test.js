'use strict';

// Disputa de pênaltis do Modelo Linha (regras puras): só nos períodos de pênaltis; marcas da rodada, quem bate agora
// e quem venceu (série de 5 e alternadas).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
for (const file of ['public/js/common.js', 'public/js/overlay-linha.js', 'public/js/linha-shootout.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
}
const plain = value => JSON.parse(JSON.stringify(value));
const snap = game => plain(window.PlacarLinhaShootoutRules.shootoutSnapshot(game));
const game = (period, rounds, activeRoundId = rounds[rounds.length - 1].id, home = {}) => ({
  id: 'g', match: { period, scoreHome: 1, scoreAway: 1 },
  teams: { home: { abbr: 'FLA', primary: '#c3281e', secondary: '#000000', textColor: '#ffffff', ...home }, away: { abbr: 'PAL', primary: '#006437', secondary: '#ffffff', textColor: '#ffffff' } },
  penalties: { rounds, activeRoundId }
});
const T = true;
const F = false;

test('fora dos pênaltis não há disputa; na espera ela já aparece vazia, com o mandante na vez', () => {
  assert.equal(snap(game('SECOND_HALF', [{ id: 'round_1', home: [T], away: [] }])), null);
  const waiting = snap(game('PENALTY_WAIT', [{ id: 'round_1', home: [], away: [] }]));
  assert.deepEqual([waiting.slots, waiting.home.marks, waiting.next, waiting.winner], [5, [null, null, null, null, null], { side: 'home', index: 0 }, null]);
  assert.deepEqual([waiting.home.abbr, waiting.home.bg, waiting.home.color, waiting.home.total], ['FLA', '#c3281e', '#ffffff', 0]);
});

test('série de 5: marcas, placar e quem bate agora', () => {
  const value = snap(game('PENALTIES', [{ id: 'round_1', home: [T, T, F, T], away: [T, T, T] }]));
  assert.deepEqual(value.home.marks, ['hit', 'hit', 'miss', 'hit', null]);
  assert.deepEqual([value.home.total, value.away.total], [3, 3]);
  assert.deepEqual(value.next, { side: 'away', index: 3 });
  assert.equal(value.winner, null);
});

test('série de 5 decidida antes do fim: vencedor e ninguém na vez', () => {
  const value = snap(game('PENALTIES', [{ id: 'round_1', home: [T, T, F, T, T], away: [T, T, F, F] }]));
  assert.deepEqual([value.winner, value.next], ['home', null]);
  const open = snap(game('PENALTIES', [{ id: 'round_1', home: [T, T, F, T, T], away: [T, T, T, F] }]));
  assert.equal(open.winner, null, 'o visitante ainda pode empatar na última');
  const tied = snap(game('PENALTIES', [{ id: 'round_1', home: [T, T, T, T, T], away: [T, T, T, T, T] }]));
  assert.deepEqual([tied.winner, tied.next], [null, null], 'empate nas 5: a próxima rodada abre as alternadas');
});

test('alternadas: a dupla com resultados diferentes decide', () => {
  const rounds = [{ id: 'round_1', home: [T, T, T, T, T], away: [T, T, T, T, T] }, { id: 'round_2', home: [T], away: [F] }];
  const value = snap(game('PENALTIES', rounds));
  assert.deepEqual([value.winner, value.home.total, value.away.total], ['home', 6, 5]);
  const half = snap(game('PENALTIES', [rounds[0], { id: 'round_2', home: [T], away: [] }]));
  assert.deepEqual([half.winner, half.next], [null, { side: 'away', index: 0 }]);
});

test('time preto vira cinza escuro na disputa', () => {
  assert.equal(snap(game('PENALTIES', [{ id: 'round_1', home: [], away: [] }], 'round_1', { primary: '#000000' })).home.bg, '#363636');
});
