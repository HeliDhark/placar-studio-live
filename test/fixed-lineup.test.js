'use strict';

// Escalação fixa (modo persistente): painéis laterais com titulares e reservas que acompanham gols, cartões,
// expulsões e substituições pela lista de acontecimentos do jogo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
const context = vm.createContext({ window, Math, JSON, Number, String, Object, Array, Set, Map });
for (const file of ['public/js/common.js', 'public/js/fixed-lineup.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
}
const rules = window.PlacarFixedLineupRules;
const plain = value => JSON.parse(JSON.stringify(value));

const p = (number, name, position = 'MF', extra = {}) => ({ number, name, position, captain: false, yellowCards: 0, ...extra });
function game() {
  return {
    id: 'game_1',
    teams: { home: { name: 'Cruzeiro', abbr: 'CRU', crest: 'cru.png', primary: '#2f5fd0', secondary: '#ffffff' }, away: { name: 'Flamengo', abbr: 'FLA', crest: 'fla.png', primary: '#c4161c', secondary: '#111111' } },
    lineups: {
      home: { coach: 'Leonardo Jardim', starters: [p('1', 'Cássio', 'GK'), p('29', 'Romero'), p('7', 'M. Henrique'), p('10', 'Matheus Pereira', 'MF', { captain: true }), p('17', 'Gabigol', 'FW'), p('', '', 'FW')], bench: [p('81', 'Otávio'), p('', '')], subbedOff: [p('67', 'João Costa', 'FW')] },
      away: { coach: 'Filipe Luís', starters: [p('1', 'Rossi', 'GK'), p('10', 'Arrascaeta', 'MF', { yellowCards: 1 })], bench: [], subbedOff: [] }
    }
  };
}
const ev = (type, data, minute = "10'", gameId = 'game_1') => ({ type, gameId, minute, data });

test('fixedLineupView: titulares e reservas com marcas de gol, cartão, expulsão e substituição', () => {
  const events = [
    ev('goal', { side: 'home', from: 0, to: 1, scorer: { number: '10', name: 'Matheus Pereira' } }, "12'"),
    ev('card', { side: 'home', type: 'yellow', number: '29', name: 'Romero' }, "20'"),
    ev('goal', { side: 'home', from: 1, to: 2 }, "30'"),
    ev('scorer', { side: 'home', number: '10', name: 'Matheus Pereira' }, "31'"),
    ev('card', { side: 'home', type: 'secondYellow', number: '29', name: 'Romero' }, "40'"),
    ev('card', { side: 'home', type: 'red', number: '7', name: 'M. Henrique' }, "44'"),
    ev('goal', { side: 'away', from: 0, to: 1, scorer: { number: '10', name: 'Arrascaeta' } }, "50'"),
    ev('sub', { events: [{ side: 'home', pairs: [{ outNumber: '67', outName: 'João Costa', inNumber: '17', inName: 'Gabigol' }] }] }, "62'"),
    ev('goal', { side: 'home', from: 2, to: 3, scorer: { number: '17', name: 'Gabigol' } }, "70'"),
    ev('goalCancel', { side: 'home', from: 3, to: 2 }, "71'"),
    ev('card', { side: 'home', type: 'red', number: '1', name: 'Cássio' }, "80'", 'game_2')
  ];
  const view = rules.fixedLineupView(game(), events);
  const row = (side, name) => view[side].starters.find(item => item.name === name);
  assert.deepEqual(plain(view.home.starters.map(item => item.name)), ['CÁSSIO', 'ROMERO', 'M. HENRIQUE', 'MATHEUS PEREIRA', 'GABIGOL']);
  assert.equal(row('home', 'MATHEUS PEREIRA').goals, 2, 'gol com autor + autor depois do gol');
  assert.equal(row('home', 'GABIGOL').goals, 0, 'gol anulado sai');
  assert.equal(row('home', 'GABIGOL').inMinute, "62'");
  assert.deepEqual(plain([row('home', 'ROMERO').yellow, row('home', 'ROMERO').red]), [2, true]);
  assert.deepEqual(plain([row('home', 'M. HENRIQUE').yellow, row('home', 'M. HENRIQUE').red]), [0, true]);
  assert.equal(row('home', 'CÁSSIO').red, false, 'cartão de outro jogo não conta');
  assert.equal(row('home', 'CÁSSIO').position, 'GK');
  assert.equal(row('home', 'MATHEUS PEREIRA').captain, true);
  assert.deepEqual(plain(view.home.bench.map(item => [item.number, item.name, item.outMinute || ''])), [['67', 'JOÃO COSTA', "62'"], ['81', 'OTÁVIO', '']]);
  assert.equal(row('away', 'ARRASCAETA').goals, 1);
  assert.equal(row('away', 'ARRASCAETA').yellow, 1, 'amarelo marcado na escalação vale sem acontecimento');
  assert.deepEqual(plain([view.home.name, view.home.abbr, view.home.crest, view.home.coach]), ['CRUZEIRO', 'CRU', 'cru.png', 'LEONARDO JARDIM']);
});

test('fixedLineupView: o minuto do SofaScore na troca vale mais que o da hora em que o lance chegou', () => {
  const events = [ev('sub', { events: [{ side: 'home', pairs: [{ outNumber: '67', outName: 'João Costa', inNumber: '17', inName: 'Gabigol', minute: "62'" }] }] }, "91'")];
  const view = rules.fixedLineupView(game(), events);
  assert.equal(view.home.starters.find(item => item.name === 'GABIGOL').inMinute, "62'");
  assert.equal(view.home.bench.find(item => item.name === 'JOÃO COSTA').outMinute, "62'");
});

test('fixedLineupView: gols da lista do SofaScore (inclusive os de antes do link) valem mesmo sem acontecimento', () => {
  const g = game();
  g.sofascore = { goalList: [{ side: 'home', number: '10', name: 'Matheus Pereira', minute: "12'" }, { side: 'home', number: '10', name: 'Matheus Pereira', minute: "40'" }, { side: 'away', number: '10', name: 'Arrascaeta', minute: "50'" }] };
  const view = rules.fixedLineupView(g, [ev('goal', { side: 'home', from: 0, to: 1, scorer: { number: '29', name: 'Romero' } })]);
  assert.equal(view.home.starters.find(item => item.number === '10').goals, 2);
  assert.equal(view.home.starters.find(item => item.number === '29').goals, 0, 'com a lista do SofaScore, ela manda');
  assert.equal(view.away.starters.find(item => item.number === '10').goals, 1);
});

test('fixedLineupView: trocas da lista do SofaScore (com o minuto dele) valem mesmo sem acontecimento', () => {
  const g = game();
  g.sofascore = { subList: [{ side: 'home', outNumber: '67', outName: 'João Costa', inNumber: '17', inName: 'Gabigol', minute: "62'" }] };
  const view = rules.fixedLineupView(g, [ev('sub', { events: [{ side: 'home', pairs: [{ outNumber: '67', outName: 'João Costa', inNumber: '17', inName: 'Gabigol' }] }] }, "91'")]);
  assert.equal(view.home.starters.find(item => item.name === 'GABIGOL').inMinute, "62'");
  assert.equal(view.home.bench.find(item => item.name === 'JOÃO COSTA').outMinute, "62'");
});

test('fixedLineupView: cartões da lista do SofaScore valem mesmo sem acontecimento', () => {
  const g = game();
  g.sofascore = { cardList: [{ side: 'home', number: '29', name: 'Romero', type: 'yellow' }, { side: 'home', number: '29', name: 'Romero', type: 'secondYellow' }, { side: 'away', number: '1', name: 'Rossi', type: 'red' }] };
  const view = rules.fixedLineupView(g, []);
  const romero = view.home.starters.find(item => item.number === '29');
  assert.deepEqual([romero.yellow, romero.red], [2, true]);
  assert.equal(view.away.starters.find(item => item.number === '1').red, true);
  assert.equal(view.away.starters.find(item => item.number === '10').yellow, 1, 'amarelo da escalação continua');
});

test('fixedLineupView: autor sem gol pendente não conta; amarelo não passa de 2', () => {
  const events = [
    ev('scorer', { side: 'home', number: '10', name: 'Matheus Pereira' }),
    ev('card', { side: 'home', type: 'yellow', number: '10', name: 'Matheus Pereira' }),
    ev('card', { side: 'home', type: 'yellow', number: '10', name: 'Matheus Pereira' }),
    ev('card', { side: 'home', type: 'yellow', number: '10', name: 'Matheus Pereira' })
  ];
  const view = rules.fixedLineupView(game(), events);
  const row = view.home.starters.find(item => item.number === '10');
  assert.equal(row.goals, 0);
  assert.equal(row.yellow, 2);
});

test('scoreboardCenterX: desloca o placar do Modelo TV e do Modelo Geométrico para o meio da tela', () => {
  // O placar do Modelo TV gira em torno de (163, 37) (overlay-model3.css): centro do placar fechado em x 318 na tela com x 0.
  const center = (x, scale) => 163 + scale * (rules.TV_SCOREBOARD_CENTER - 163) + x;
  assert.equal(center(rules.scoreboardCenterX({ x: 0, scale: 1 }), 1), 960);
  assert.equal(center(rules.scoreboardCenterX({ x: 50, scale: 0.8 }), 0.8), 960);
  // No Modelo Geométrico, .geo-scene gira em torno de (0, 0) e .geo-placar (left 54.13, largura 336.74) tem centro em x 222.5.
  const geoCenter = (x, scale) => scale * rules.GEO_SCOREBOARD_CENTER + x;
  assert.equal(rules.GEO_SCOREBOARD_CENTER, 222.5);
  assert.equal(geoCenter(rules.geoScoreboardCenterX({ x: 0, scale: 1 }), 1), 960);
  assert.equal(geoCenter(rules.geoScoreboardCenterX({ x: 50, scale: 0.8 }), 0.8), 960);
});

test('fixedLineupView: amarelo que já está no jogador e também na lista de cartões conta uma vez só', () => {
  const g = game();
  g.lineups.home.starters[1] = p('29', 'Romero', 'MF', { yellowCards: 1 });
  g.sofascore = { cardList: [{ side: 'home', type: 'yellow', number: '29', name: 'Romero' }, { side: 'away', type: 'yellow', number: '10', name: 'Arrascaeta' }] };
  const view = rules.fixedLineupView(g, [ev('card', { side: 'home', type: 'yellow', number: '29', name: 'Romero' })]);
  assert.deepEqual([view.home.starters[1].yellow, view.home.starters[1].red], [1, false]);
  assert.deepEqual([view.away.starters[1].yellow, view.away.starters[1].red], [1, false]);
  // Segundo amarelo de verdade: dois na lista → dois e expulso só se vier o vermelho/segundo amarelo.
  g.sofascore.cardList.push({ side: 'home', type: 'secondYellow', number: '29', name: 'Romero' });
  const second = rules.fixedLineupView(g, []);
  assert.deepEqual([second.home.starters[1].yellow, second.home.starters[1].red], [2, true]);
});

test('fixedLineupView: gol contra marca o jogador no time dele (bola vermelha), não no time que ganhou o gol', () => {
  const g = game();
  g.sofascore = { goalList: [{ side: 'home', number: '10', name: 'Arrascaeta', minute: "30'", ownGoal: true }] };
  const view = rules.fixedLineupView(g, []);
  assert.deepEqual([view.away.starters[1].goals, view.away.starters[1].ownGoals], [0, 1]);
  assert.ok(view.home.starters.every(player => !player.goals && !player.ownGoals));
  // Pelo painel (sem SofaScore): gol com autor marcado como contra.
  const manual = rules.fixedLineupView(game(), [ev('goal', { side: 'home', from: 0, to: 1, scorer: { number: '10', name: 'Arrascaeta', ownGoal: true } })]);
  assert.deepEqual([manual.away.starters[1].goals, manual.away.starters[1].ownGoals], [0, 1]);
});
