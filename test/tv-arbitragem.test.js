'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const window = {};
  const context = vm.createContext({ window, console, Math, JSON, Number, String, Object, Array, setTimeout, clearTimeout });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/tv-officials.js'), 'utf8'), context);
  return window.PlacarTvOfficialsRules;
}

const plain = value => JSON.parse(JSON.stringify(value));
const game = officials => ({ id: 'game_1', match: { officials } });

test('Arbitragem do Modelo TV: linhas na ordem, ícones, país só no árbitro, vazios fora', () => {
  const { officialsRows } = load();
  const rows = plain(officialsRows(game({ referee: 'Carlos Mendes', refereeCountry: 'BR', assistant1: 'Renata Souza - RJ', assistant2: 'Marcos Vieira Lima', fourth: 'João Paulo Araújo', var: 'Fernando Costa', avar: '' })));
  assert.deepEqual(rows, [
    { role: 'referee', name: 'CARLOS MENDES', suffix: 'BR', icon: 'whistle' },
    { role: 'assistant1', name: 'RENATA SOUZA - RJ', suffix: '', icon: 'flag' },
    { role: 'assistant2', name: 'MARCOS VIEIRA LIMA', suffix: '', icon: 'flag' },
    { role: 'fourth', name: 'JOÃO PAULO ARAÚJO', suffix: '', icon: 'board' },
    { role: 'var', name: 'FERNANDO COSTA', suffix: '', icon: 'var' }
  ]);
  // AVAR só quando preenchido; buracos no meio somem.
  const six = plain(officialsRows(game({ referee: 'A', assistant2: 'B', avar: 'C' })));
  assert.deepEqual(six.map(row => [row.role, row.icon, row.suffix]), [['referee', 'whistle', ''], ['assistant2', 'flag', ''], ['avar', 'avar', '']]);
  // Ninguém preenchido (ou jogo sem dados): nada.
  assert.deepEqual(plain(officialsRows(game({ referee: '  ' }))), []);
  assert.deepEqual(plain(officialsRows(null)), []);
});
