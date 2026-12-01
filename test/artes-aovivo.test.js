'use strict';

// Formatos da tabela, ranking por campos e confronto direto digitado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Map, Set, Infinity });
['common.js', 'geo-h2h.js', 'live-arts.js'].forEach(file => vm.runInContext(read(`public/js/${file}`), context));
const R = window.PlacarLiveArtsRules;

test('formato da tabela: desenhos e campos do pedido', () => {
  Object.entries(R.FORMATS).forEach(([id, format]) => assert.equal(R.formatOf(format.kind, format.style, format.group || ''), id));
});

test('ranking: só o número vira porcentagem, número ou texto; ordem e linhas', () => {
  assert.deepEqual([R.rankValue('57', 'percent'), R.rankValue('57%', 'percent'), R.rankValue('57%', 'number'), R.rankValue('12,5', 'percent'), R.rankValue('1º lugar', 'text'), R.rankValue('', 'percent')], ['57%', '57%', '57', '12,5%', '1º lugar', '']);
  assert.deepEqual([R.unitOf([{ value: '5%' }, { value: '6%' }]), R.unitOf([{ value: '5' }]), R.unitOf([{ value: '5 gols' }])], ['percent', 'number', 'text']);
  assert.deepEqual([...R.sortRows([{ value: '9' }, { value: '12,5' }, { value: '' }, { value: '' }])].map(row => row.value), ['12,5', '9', '', '']);
  assert.equal(R.linesOf([{ name: 'Flu', value: '57' }, { name: ' ', value: '3' }], 'percent'), 'Flu; 57%');
});

test('confronto direto digitado: números, vazio vira traço, e sem vitórias não entra', () => {
  const V = window.PlacarGeoH2hRules.h2hView;
  const game = manual => ({ teams: { home: { name: 'Coritiba', abbr: 'CFC' }, away: { name: 'Flamengo', abbr: 'FLA' } }, match: { h2h: { manual } } });
  assert.equal(V(game({}), { cut: 'manual' }), null);
  assert.equal(V(game({ homeWins: '3' }), { cut: 'all' }), null);
  const view = V(game({ homeWins: '12', draws: '9', awayWins: '18', homeGoals: '41', games: [{ date: '01/05', comp: 'Brasileirão', hs: '1', as: '2' }, { date: 'x', hs: '', as: '' }] }), { cut: 'manual' });
  assert.equal(view.label, 'HISTÓRICO · 39 JOGOS');
  assert.deepEqual([...view.rows[0]], ['VITÓRIAS', '12', '18']);
  assert.deepEqual([...view.rows[1]], ['GOLS MARCADOS', '41', '—']);
  assert.equal(view.games.length, 1);
  assert.equal(view.games[0].winner, 'away');
});
