'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const window = {};
  const context = vm.createContext({ window, console, Math, JSON, Number, String, Object, Array, setTimeout, clearTimeout });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/tv-next.js'), 'utf8'), context);
  return window.PlacarTvNextRules;
}

const plain = value => JSON.parse(JSON.stringify(value));
const catalog = { teams: [
  { id: 't_sao', name: 'São Paulo', abbr: 'SAO', primary: '#C8102E', crest: '/sao.png' },
  { id: 't_cor', name: 'Corinthians', abbr: '', primary: 'preto', crest: '' },
  { id: 't_bot', name: 'Botafogo', abbr: 'BOT', primary: '#222222', crest: '/bot.png' }
] };

test('Próximos jogos (Modelo TV): times do Banco, até dois jogos, textos em maiúsculas', () => {
  const { nextSnapshot } = load();
  const snap = plain(nextSnapshot({ games: [{ homeId: 't_sao', awayId: 't_cor' }, { homeId: 't_bot', awayId: 't_sao' }, { homeId: 't_cor', awayId: 't_bot' }], title: 'Brasileirão', when: 'Quarta 21:30' }, catalog));
  assert.equal(snap.games.length, 2, 'no máximo dois jogos');
  assert.deepEqual(snap.games[0].home, { abbr: 'SAO', name: 'SÃO PAULO', crest: '/sao.png', color: '#c8102e' });
  assert.deepEqual(snap.games[0].away, { abbr: 'COR', name: 'CORINTHIANS', crest: '', color: '#333333' }, 'sem sigla: as 3 primeiras letras; cor inválida: cinza');
  assert.deepEqual([snap.title, snap.when], ['BRASILEIRÃO', 'QUARTA 21:30']);
  // Jogo com time que não existe (ou faltando um lado) fica de fora.
  assert.equal(plain(nextSnapshot({ games: [{ homeId: 't_sao', awayId: 'nada' }, { homeId: 't_bot' }] }, catalog)).games.length, 0);
  assert.deepEqual(plain(nextSnapshot(null, catalog)), { games: [], title: '', when: '' });
});
