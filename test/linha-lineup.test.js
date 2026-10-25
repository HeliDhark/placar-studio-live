'use strict';

// Escalação do Modelo Linha (regras puras): uma tela por linha do esquema, função de cada jogador, luva no goleiro,
// cartões deste jogo e a posição no campo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
for (const file of ['public/js/common.js', 'public/js/overlay-linha.js', 'public/js/linha-lineup.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
}
const plain = value => JSON.parse(JSON.stringify(value));
const snap = (...args) => plain(window.PlacarLinhaLineupRules.linhaLineupSnapshot(...args));
const player = (number, name, position, extra = {}) => ({ catalogPlayerId: '', number: String(number), name, position, photo: '', ...extra });
const starters433 = [
  player(1, 'Rossi', 'GK'), player(2, 'Varela', 'DF'), player(4, 'Léo Ortiz', 'DF'), player(3, 'Léo Pereira', 'DF'), player(6, 'Ayrton Lucas', 'DF'),
  player(5, 'Pulgar', 'MF'), player(8, 'Gerson', 'MF', { photo: '/gerson.png' }), player(10, 'Arrascaeta', 'MF'),
  player(7, 'Luiz Araújo', 'FW'), player(9, 'Pedro', 'FW'), player(11, 'Cebolinha', 'FW')
];
const game = (starters, formation, extra = {}) => ({
  id: 'g', teams: { home: { name: 'Flamengo', abbr: 'FLA', primary: '#c3281e', secondary: '#000000', textColor: '#ffffff', crest: '/fla.png' } },
  lineups: { home: { formation, starters, bench: [], coach: 'Filipe Luís', coachPhoto: '/fl.png', ...extra } }
});
const card = (gameId, number, name, type) => ({ id: 1, gameId, type: 'card', data: { side: 'home', type, number: String(number), name } });

test('4-3-3: telas por linha, funções, luva, cartões do jogo, técnico e campo', () => {
  const events = [card('g', 3, 'Léo Pereira', 'yellow'), card('g', 2, 'Varela', 'secondYellow'), card('outro', 9, 'Pedro', 'red')];
  const value = snap(game(starters433, '4-3-3'), 'home', events, {});
  assert.deepEqual(value.team, { name: 'FLAMENGO', abbr: 'FLA', crest: '/fla.png', bg: '#c3281e', color: '#ffffff' });
  assert.equal(value.formation, '4-3-3');
  assert.deepEqual(value.steps.map(step => [step.label, step.players.length]), [['GOLEIRO', 1], ['DEFESA', 4], ['MEIO-CAMPO', 3], ['ATAQUE', 3]]);
  const keeper = value.steps[0].players[0];
  assert.deepEqual([keeper.number, keeper.name, keeper.role, keeper.short, keeper.keeper], ['1', 'ROSSI', 'GOLEIRO', 'GOL', true]);
  const defense = value.steps[1].players;
  assert.deepEqual(defense.find(item => item.number === '3').cards, ['yellow']);
  assert.deepEqual(defense.find(item => item.number === '2').cards, ['yellow', 'red'], 'segundo amarelo');
  assert.deepEqual(value.steps[3].players.find(item => item.number === '9').cards, [], 'cartão de outro jogo não conta');
  assert.deepEqual([defense[0].role, defense[0].short, defense[0].keeper], ['DEFENSOR', 'DEF', false]);
  assert.equal(value.steps[2].players.find(item => item.number === '8').photo, '/gerson.png');
  assert.deepEqual(value.coach, { name: 'FILIPE LUÍS', photo: '/fl.png' });
  assert.equal(value.pitch.length, 11);
  assert.deepEqual([value.pitch[0].x, value.pitch[0].y, value.pitch[0].keeper, value.pitch[0].number], [465, 792, true, '1'], 'goleiro no meio, embaixo');
  assert.deepEqual(value.pitch.slice(1, 5).map(spot => [spot.x, spot.y]), [[228, 630], [386, 630], [544, 630], [702, 630]], 'defesa espalhada (17%) a 70%');
  assert.deepEqual(value.pitch.slice(8).map(spot => spot.y), [135, 135, 135], 'ataque a 15%');
});

test('4-2-3-1 tem duas linhas de meio; sem posição, sem função; sem técnico ou sem titulares', () => {
  const starters = starters433.map(item => ({ ...item }));
  const value = snap(game(starters, '4-2-3-1'), 'home', [], {});
  assert.deepEqual(value.steps.map(step => step.label), ['GOLEIRO', 'DEFESA', 'MEIO-CAMPO', 'MEIO-CAMPO', 'ATAQUE']);
  const noPosition = snap(game([player(1, 'Rossi', 'GK'), player(2, 'Varela', '')], '1'), 'home', [], {});
  assert.deepEqual([noPosition.steps[1].players[0].role, noPosition.steps[1].players[0].short], ['', '']);
  assert.equal(snap(game(starters433, '4-3-3'), 'home', [], { showCoach: false }).coach, null);
  assert.equal(snap(game(starters433, '4-3-3', { coach: '' }), 'home', [], {}).coach, null);
  assert.equal(snap(game([], '4-3-3'), 'home', [], {}), null);
});

test('cartões só da partida atual: o que veio antes do começo dela (mesmo jogo do painel) não conta', () => {
  const events = [
    { id: 1, gameId: 'g', type: 'card', data: { side: 'home', type: 'yellow', number: '3', name: 'Léo Pereira' } },
    { id: 2, gameId: 'g', type: 'period', data: { from: 'FINISHED', to: 'PRE_GAME' } },
    { id: 3, gameId: 'g', type: 'card', data: { side: 'home', type: 'yellow', number: '2', name: 'Varela' } }
  ];
  const defense = snap(game(starters433, '4-3-3'), 'home', events, {}).steps[1].players;
  assert.deepEqual(defense.find(item => item.number === '3').cards, [], 'cartão da partida anterior');
  assert.deepEqual(defense.find(item => item.number === '2').cards, ['yellow']);
});
