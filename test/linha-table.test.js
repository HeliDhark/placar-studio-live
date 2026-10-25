'use strict';

// Tabela do Modelo Linha (regras puras): zona escurecida no quadro da posição, preto do time em cinza, texto que se lê
// na cor do time, saldo com sinal e os times em campo marcados.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
for (const file of ['public/js/common.js', 'public/js/standings.js', 'public/js/overlay-linha.js', 'public/js/linha-table.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
}
const plain = value => JSON.parse(JSON.stringify(value));
const snap = (...args) => plain(window.PlacarLinhaTableRules.linhaTableSnapshot(...args));
const line = extra => ({ position: 1, abbr: 'FLA', name: 'Flamengo', p: 61, j: 28, w: 18, d: 7, l: 3, sg: 28, gf: 50, color: '#2f80ff', guaranteed: false, delta: 0, teamId: 'fla', crest: '/fla.png', primary: '#c3281e', secondary: '#000000', textColor: '#ffffff', gap: false, ...extra });
const game = { teams: { home: { catalogTeamId: 'fla' }, away: { catalogTeamId: 'pal' } } };

test('linha: zona escurecida, cores do time, saldo com sinal, nome em maiúsculas e time em campo', () => {
  const value = snap({ kind: 'mini', title: 'X', group: '', zones: [{ name: 'Libertadores', color: '#2f80ff' }], pages: [[
    line(),
    line({ position: 2, teamId: 'bot', abbr: 'BOT', name: 'Botafogo', primary: '#000000', color: '', sg: 0 }),
    line({ position: 3, teamId: 'mir', abbr: 'MIR', name: 'Mirassol', primary: '#ffd400', textColor: '#ffffff', sg: -2, delta: -1, gap: true }),
    line({ position: 4, teamId: 'pal', abbr: 'PAL', name: 'Palmeiras', primary: '#006437', delta: 2 })
  ]] }, game);
  const [fla, bot, mir, pal] = value.pages[0];
  assert.equal(value.kind, 'mini');
  assert.deepEqual([fla.zoneBg, fla.bg, fla.color, fla.sg, fla.name, fla.live, fla.crest], ['#1a468c', '#c3281e', '#ffffff', '+28', 'FLAMENGO', true, '/fla.png']);
  assert.deepEqual([bot.zoneBg, bot.bg, bot.sg, bot.live], ['', '#363636', '0', false]);
  assert.deepEqual([mir.color, mir.sg, mir.delta, mir.gap], ['#000000', '-2', -1, true], 'branco não se lê no amarelo: vai a secundária (preta)');
  assert.deepEqual([pal.live, pal.delta], [true, 2]);
  assert.deepEqual(value.zones, [{ name: 'LIBERTADORES', bg: '#1a468c' }]);
});

test('sem retrato não há tabela; grupo passa adiante', () => {
  assert.equal(window.PlacarLinhaTableRules.linhaTableSnapshot(null, game), null);
  assert.equal(snap({ kind: 'full', group: 'GRUPO A', zones: [], pages: [[line()]] }, null).group, 'GRUPO A');
  assert.equal(snap({ kind: 'full', group: 'GRUPO A', zones: [], pages: [[line()]] }, null).pages[0][0].live, false, 'sem jogo, ninguém em campo');
});
