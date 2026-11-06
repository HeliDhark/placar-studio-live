'use strict';

// Jogo fora do comum: paralisado (interrompido), suspenso, adiado e cancelado — pelo SofaScore e à mão. O período fica
// onde estava, o relógio congela no minuto e a caixa do relógio mostra a palavra; ao retomar, o relógio volta a andar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { applySofaScore, newGame, migrateState } = require('../server');
const { readSofaScoreData } = require('../windows-feeder/sofascore-reader');

const url = 'https://www.sofascore.com/pt/football/match/time-a-time-b/abcDef#id:123456';
const event = (status, extra = {}) => ({
  id: 123456,
  homeTeam: { id: 1, name: 'Time A', nameCode: 'TMA' },
  awayTeam: { id: 2, name: 'Time B', nameCode: 'TMB' },
  homeScore: { current: 1, display: 1 },
  awayScore: { current: 0, display: 0 },
  status,
  tournament: { name: 'Copa' },
  time: {},
  ...extra
});
const read = ev => readSofaScoreData(null, { location: { href: url } }, { props: { pageProps: { event: ev, incidents: [] } } });

function runningGame(minutes) {
  const item = newGame('game_halt', 'Teste');
  item.sofascore.url = url;
  item.sofascore.enabled = true;
  item.sofascore.lastPage = url;
  item.match.period = 'SECOND_HALF';
  item.match.clock = { seconds: minutes * 60, running: true, startedAt: Date.now(), mode: 'countup', precision: 'seconds', displayMode: 'continuous' };
  return item;
}

test('leitor: interrompido, suspenso/abandonado, adiado e cancelado (também "canceled")', () => {
  assert.equal(read(event({ code: 80, description: 'Interrupted', type: 'interrupted' })).period, 'Interrompido');
  assert.equal(read(event({ code: 81, description: 'Suspended', type: 'suspended' })).period, 'Suspenso');
  assert.equal(read(event({ code: 91, description: 'Abandoned', type: 'canceled' })).period, 'Suspenso');
  assert.equal(read(event({ code: 60, description: 'Postponed', type: 'postponed' })).period, 'Adiado');
  assert.equal(read(event({ code: 70, description: 'Canceled', type: 'canceled' })).period, 'Cancelado');
});

test('SofaScore interrompe: período fica, relógio congela no minuto, PARALISADO; ao voltar, retoma', () => {
  const item = runningGame(70);
  applySofaScore({ ...read(event({ code: 80, description: 'Interrupted', type: 'interrupted' })), targetGameId: item.id }, item);
  assert.equal(item.match.period, 'SECOND_HALF', 'continua no 2º tempo');
  assert.equal(item.match.halt, 'PARALISADO');
  assert.equal(item.match.clock.running, false, 'relógio parado');
  assert.ok(Math.abs(item.match.clock.seconds - 70 * 60) <= 2, `no minuto em que parou (${item.match.clock.seconds})`);

  // Leituras seguintes ainda interrompidas não mexem no minuto.
  applySofaScore({ ...read(event({ code: 80, description: 'Interrupted', type: 'interrupted' })), targetGameId: item.id }, item);
  assert.ok(Math.abs(item.match.clock.seconds - 70 * 60) <= 2);

  // Volta o 2º tempo: tira a marca e o relógio anda de novo.
  const back = read(event({ code: 7, description: '2nd half', type: 'inprogress' }));
  applySofaScore({ ...back, clock: '71:00', clockPrecision: 'seconds', targetGameId: item.id }, item);
  assert.equal(item.match.halt, '');
  assert.equal(item.match.clock.running, true);
  assert.equal(item.match.period, 'SECOND_HALF');
});

test('suspenso, adiado e cancelado viram a marca certa', () => {
  [['Suspended', 'suspended', 'SUSPENSO'], ['Postponed', 'postponed', 'ADIADO'], ['Canceled', 'canceled', 'CANCELADO']].forEach(([description, type, halt]) => {
    const item = runningGame(30);
    applySofaScore({ ...read(event({ code: 90, description, type })), targetGameId: item.id }, item);
    assert.equal(item.match.halt, halt, description);
    assert.equal(item.match.clock.running, false);
  });
});

test('paralisado à mão: o SofaScore ainda mostrando o jogo não tira a marca nem solta o relógio', () => {
  const item = runningGame(55);
  item.match.halt = 'PARALISADO';
  item.match.haltSource = 'manual';
  item.match.clock = { ...item.match.clock, seconds: 55 * 60, running: false, startedAt: null, mode: 'manual' };
  applySofaScore({ ...read(event({ code: 7, description: '2nd half', type: 'inprogress' })), clock: '56:00', clockPrecision: 'seconds', targetGameId: item.id }, item);
  assert.equal(item.match.halt, 'PARALISADO');
  assert.equal(item.match.clock.running, false);
  assert.equal(item.match.clock.seconds, 55 * 60);
});

test('estado: a marca só aceita os valores conhecidos', () => {
  const state = { games: { activeId: 'g', items: [{ id: 'g', match: { halt: 'SUSPENSO', haltSource: 'feed' } }, { id: 'h', match: { halt: 'qualquer' } }] } };
  migrateState(state);
  assert.deepEqual([state.games.items[0].match.halt, state.games.items[0].match.haltSource], ['SUSPENSO', 'feed']);
  assert.deepEqual([state.games.items[1].match.halt, state.games.items[1].match.haltSource], ['', '']);
});

test('tela: a palavra no lugar do tempo nos três modelos (Modelo TV, Linha e Geométrico)', () => {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
  for (const file of ['public/js/common.js', 'public/js/overlay-linha.js', 'public/js/overlay-geometrico.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
  }
  const game = halt => ({ id: 'g', match: { period: 'SECOND_HALF', scoreHome: 1, scoreAway: 0, halt, clock: { seconds: 70 * 60, running: false, mode: 'manual', displayMode: 'continuous' } }, teams: { home: { abbr: 'CRU' }, away: { abbr: 'FLA' } } });
  assert.equal(window.Placar.model3Snapshot(game('PARALISADO')).clock, 'PARALISADO');
  assert.equal(window.Placar.model3Snapshot(game('')).clock, '70:00', 'sem a marca, o tempo normal');
  assert.equal(window.PlacarLinhaRules.linhaSnapshot(game('SUSPENSO')).clockText, 'SUSPENSO');
  const geo = window.PlacarGeometricoRules.geoSnapshot(game('ADIADO')).clock;
  assert.deepEqual([geo.text, geo.added], ['ADIADO', '']);
});

// W.O. / resultado decretado: placar fixo, sem tocar gol, "W.O." na caixa do relógio.
const { detectEvents } = require('../public/js/event-central');

test('W.O.: leitor reconhece "Awarded" e o servidor marca W.O.', () => {
  assert.equal(read(event({ code: 110, description: 'Awarded', type: 'finished' })).period, 'W.O.');
  const item = runningGame(20);
  applySofaScore({ ...read(event({ code: 110, description: 'Awarded', type: 'finished' })), targetGameId: item.id }, item);
  assert.equal(item.match.halt, 'W.O.');
  assert.equal(item.match.clock.running, false);
});

test('W.O.: a central não anota gol nem gol retirado quando o placar muda com a marca (ao pôr e ao tirar)', () => {
  const state = (home, away, halt) => ({ games: { activeId: 'g', items: [{ id: 'g', match: { period: 'SECOND_HALF', scoreHome: home, scoreAway: away, halt, clock: { seconds: 0 } } }] }, visual: {}, visuals: { items: [] } });
  let memory = detectEvents(null, state(1, 1, ''), { gameId: 'g' }).memory;
  let result = detectEvents(memory, state(3, 0, 'W.O.'), { gameId: 'g' });
  assert.deepEqual(result.events.filter(e => /goal/i.test(e.type)), [], 'decretar não toca gol');
  result = detectEvents(result.memory, state(3, 0, ''), { gameId: 'g' });
  assert.deepEqual(result.events.filter(e => /goal/i.test(e.type)), [], 'tirar a marca não toca nada');
  result = detectEvents(result.memory, state(4, 0, ''), { gameId: 'g' });
  assert.equal(result.events.filter(e => e.type === 'goal').length, 1, 'sem a marca, gol volta a ser gol');
});

test('W.O. à mão: o SofaScore não troca o placar decretado nem solta o relógio', () => {
  const item = runningGame(60);
  item.match.halt = 'W.O.';
  item.match.haltSource = 'manual';
  item.match.scoreHome = 3;
  item.match.scoreAway = 0;
  item.match.clock = { ...item.match.clock, seconds: 3600, running: false, startedAt: null, mode: 'manual' };
  const ev = event({ code: 7, description: '2nd half', type: 'inprogress' }, { homeScore: { current: 1 }, awayScore: { current: 2 } });
  applySofaScore({ ...read(ev), clock: '61:00', clockPrecision: 'seconds', targetGameId: item.id }, item);
  applySofaScore({ ...read(ev), clock: '61:10', clockPrecision: 'seconds', targetGameId: item.id }, item);
  assert.deepEqual([item.match.scoreHome, item.match.scoreAway, item.match.halt, item.match.clock.running], [3, 0, 'W.O.', false]);
});

test('W.O. na tela dos três modelos', () => {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
  for (const file of ['public/js/common.js', 'public/js/overlay-linha.js', 'public/js/overlay-geometrico.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
  }
  const game = { id: 'g', match: { period: 'SECOND_HALF', scoreHome: 3, scoreAway: 0, halt: 'W.O.', clock: { seconds: 0, running: false, mode: 'manual', displayMode: 'continuous' } }, teams: { home: { abbr: 'CRU' }, away: { abbr: 'FLA' } } };
  assert.equal(window.Placar.model3Snapshot(game).clock, 'W.O.');
  assert.equal(window.PlacarLinhaRules.linhaSnapshot(game).clockText, 'W.O.');
  assert.equal(window.PlacarGeometricoRules.geoSnapshot(game).clock.text, 'W.O.');
});
