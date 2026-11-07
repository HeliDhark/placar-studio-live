'use strict';

// Apresentação dos times do Modelo Linha (regras puras): textos em maiúsculas (a hora como veio), faixa na cor do time
// com o preto em cinza escuro, campos vazios como ''.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
for (const file of ['public/js/common.js', 'public/js/overlay-linha.js', 'public/js/linha-intro.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
}
const plain = value => JSON.parse(JSON.stringify(value));
const snap = game => plain(window.PlacarLinhaIntroRules.linhaIntroSnapshot(game));

test('apresentação: textos, faixas e campos vazios', () => {
  const value = snap({
    match: { competition: 'Brasileirão Série A', competitionLogo: '/br.png', round: 'Rodada 15', date: 'Sáb 26 abr 2025', time: '16h00', stadium: 'Maracanã', city: 'Rio de Janeiro - RJ' },
    teams: { home: { name: 'Flamengo', abbr: 'FLA', primary: '#c3281e', crest: '/fla.png', city: 'Rio de Janeiro - RJ' }, away: { name: 'Corinthians', abbr: 'COR', primary: '#000000', crest: '' } }
  });
  assert.deepEqual([value.competition, value.logo, value.round, value.date, value.time, value.stadium, value.city], ['BRASILEIRÃO SÉRIE A', '/br.png', 'RODADA 15', 'SÁB 26 ABR 2025', '16h00', 'MARACANÃ', 'RIO DE JANEIRO - RJ']);
  assert.deepEqual(value.home, { abbr: 'FLA', name: 'FLAMENGO', crest: '/fla.png', band: '#c3281e', city: 'RIO DE JANEIRO - RJ' });
  assert.deepEqual(value.away, { abbr: 'COR', name: 'CORINTHIANS', crest: '', band: '#363636', city: '' });
  const empty = snap({ match: {}, teams: {} });
  assert.deepEqual([empty.competition, empty.round, empty.date, empty.time, empty.stadium, empty.city, empty.home.name, empty.away.name], ['', '', '', '', '', '', 'CAS', 'FOR']);
});
