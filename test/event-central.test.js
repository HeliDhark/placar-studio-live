'use strict';

// Central de acontecimentos (Parte 1): o servidor compara o estado antes/depois e anota cada acontecimento uma vez,
// com o jogo e a origem. Gol pelo número do placar (nunca por tempo); ordem VAR → cartão → substituição → gols.
const test = require('node:test');
const assert = require('node:assert/strict');
const { detectEvents } = require('../public/js/event-central');

const NOW = 1_800_000_000_000;
const game = (id, match = {}) => ({
  id, match: { scoreHome: 0, scoreAway: 0, period: 'FIRST_HALF', clock: { seconds: 22 * 60 + 10, running: false }, ...match },
  penalties: { activeRoundId: 'round_1', rounds: [{ id: 'round_1', home: [], away: [] }] }
});
const baseState = () => ({
  games: { activeId: 'game_1', items: [game('game_1'), game('game_2')] },
  visual: { cardShow: { id: 0 }, subShow: { id: 0 }, varShow: { id: 0 }, scorerShow: { id: 0 }, statShow: { id: 0 }, introShow: { id: 0 }, tableShow: { id: 0 }, cupShow: { id: 0 } },
  visuals: { items: [{ id: 'visual_1', modules: { scoreboard: { gameId: 'game_1', goalTest: { id: 0 } }, lineup: { enabled: false, playId: 0 } } }] }
});
const copy = value => JSON.parse(JSON.stringify(value));
const start = state => detectEvents(null, state, { origin: 'painel', gameId: 'game_1', now: NOW }).memory;
const run = (memory, state, context = {}) => detectEvents(memory, state, { origin: 'painel', gameId: 'game_1', now: NOW, ...context });
const types = events => events.map(event => event.type);

test('primeira leitura (servidor acabou de abrir) só marca a referência', () => {
  const state = baseState();
  state.games.items[0].match.scoreHome = 3;
  state.visual.cardShow = { id: 9, side: 'home', type: 'red' };
  const result = detectEvents(null, state, { origin: 'painel', gameId: 'game_1', now: NOW });
  assert.deepEqual(result.events, []);
  assert.deepEqual(run(result.memory, state).events, []);
});

test('gol pelo número do placar: um por gol, minuto, jogo e origem; placar igual não anota nada', () => {
  const before = baseState();
  const memory = start(before);
  const after = copy(before);
  after.games.items[0].match.scoreHome = 1;
  const { events, memory: next } = run(memory, after, { origin: 'sofascore' });
  assert.deepEqual(events, [{ type: 'goal', gameId: 'game_1', origin: 'sofascore', minute: "23'", data: { side: 'home', from: 0, to: 1 } }]);
  assert.deepEqual(run(next, after).events, [], 'SofaScore confirmando o mesmo placar não é outro gol');
});

test('goleada e dois gols entre leituras viram acontecimentos separados; correção para baixo é anotada', () => {
  const state = baseState();
  let memory = start(state);
  state.games.items[0].match.scoreHome = 2;
  let result = run(memory, state);
  assert.deepEqual(result.events.map(event => [event.type, event.data.from, event.data.to]), [['goal', 0, 1], ['goal', 1, 2]]);
  memory = result.memory;
  state.games.items[0].match.scoreHome = 3;
  result = run(memory, state);
  assert.deepEqual(result.events.map(event => [event.type, event.data.to]), [['goal', 3]]);
  state.games.items[0].match.scoreHome = 2;
  result = run(result.memory, state);
  assert.deepEqual(result.events.map(event => [event.type, event.data.side, event.data.from, event.data.to]), [['goalCancel', 'home', 3, 2]]);
});

test('gol de outro jogo fica com o jogo dele', () => {
  const state = baseState();
  const memory = start(state);
  state.games.items[1].match.scoreAway = 1;
  assert.deepEqual(run(memory, state).events.map(event => [event.type, event.gameId, event.data.side]), [['goal', 'game_2', 'away']]);
});

test('ordem VAR → cartão → substituição → gol; pedidos vão para o jogo informado', () => {
  const state = baseState();
  const memory = start(state);
  state.games.items[1].match.scoreHome = 1;
  state.visual.cardShow = { id: 5, side: 'away', type: 'yellow', catalogPlayerId: '', number: '8', name: 'Gerson' };
  state.visual.varShow = { id: 6, phase: 'check', side: 'home', kind: 'check', motive: 'GOL' };
  state.visual.subShow = { id: 7, side: 'home', pairs: [], events: [{ side: 'home', pairs: [{ outNumber: '9', outName: 'A', inNumber: '19', inName: 'B' }] }] };
  const { events } = run(memory, state, { origin: 'sofascore', gameId: 'game_2' });
  assert.deepEqual(types(events), ['var', 'card', 'sub', 'goal']);
  assert.ok(events.every(event => event.gameId === 'game_2'));
  assert.deepEqual(events[1].data, { side: 'away', role: '', type: 'yellow', catalogPlayerId: '', number: '8', name: 'Gerson' });
  assert.deepEqual(events[2].data, { events: [{ side: 'home', pairs: [{ outNumber: '9', outName: 'A', inNumber: '19', inName: 'B' }] }] });
});

test('gol com autor: o autor vai no último gol do lado; autor sem gol vira faixa do autor', () => {
  const state = baseState();
  let memory = start(state);
  state.games.items[0].match.scoreAway = 2;
  state.visual.scorerShow = { id: 11, side: 'away', catalogPlayerId: 'p9', number: '9', name: 'Flaco López', withGoal: true };
  let result = run(memory, state);
  assert.deepEqual(result.events.map(event => [event.type, event.data.to, event.data.scorer && event.data.scorer.name]), [['goal', 1, undefined], ['goal', 2, 'Flaco López']]);
  state.visual.scorerShow = { id: 12, side: 'home', catalogPlayerId: '', number: '10', name: 'Arrascaeta', withGoal: false };
  result = run(result.memory, state);
  assert.deepEqual(result.events, [{ type: 'scorer', gameId: 'game_1', origin: 'painel', minute: "23'", data: { side: 'home', catalogPlayerId: '', number: '10', name: 'Arrascaeta' } }]);
});

test('período, cobranças de pênalti, telas e teste de gol', () => {
  const state = baseState();
  let memory = start(state);
  state.games.items[0].match.period = 'PENALTIES';
  state.games.items[0].penalties.rounds[0].home = [true];
  state.games.items[0].penalties.rounds[0].away = [false];
  state.visual.tableShow = { id: 20, action: 'show', kind: 'mini' };
  state.visual.statShow = { id: 21, key: 'corners', active: true };
  state.visuals.items[0].modules.scoreboard.goalTest = { id: 22, side: 'away' };
  state.visuals.items[0].modules.lineup = { enabled: true, playId: 23, mode: 'home', presentation: 'board' };
  const { events, memory: next } = run(memory, state);
  assert.deepEqual(events.map(event => [event.type, event.data.kind || event.data.side || event.data.to, event.data.action || event.data.result]), [
    ['period', 'PENALTIES', undefined],
    ['penalty', 'home', true], ['penalty', 'away', false],
    ['screen', 'stat', 'show'], ['screen', 'table', 'show'], ['screen', 'lineup', 'show'],
    ['goalTest', 'away', undefined]
  ]);
  assert.equal(events.find(event => event.type === 'goalTest').data.visualId, 'visual_1');
  assert.equal(events.find(event => event.type === 'period').data.from, 'FIRST_HALF');
  memory = next;
  state.visual.statShow = { id: 24, key: 'corners', active: false };
  assert.deepEqual(run(memory, state).events.map(event => [event.type, event.data.kind, event.data.action]), [['screen', 'stat', 'hide']]);
});

test('minuto: vazio antes do jogo; relógio correndo conta o tempo desde o início', () => {
  const state = baseState();
  state.games.items[0].match.period = 'PRE_GAME';
  const memory = start(state);
  state.games.items[0].match.scoreHome = 1;
  assert.equal(run(memory, state).events[0].minute, '');
  const running = baseState();
  running.games.items[0].match.clock = { seconds: 0, running: true, startedAt: NOW - 44 * 60 * 1000 - 5000 };
  const memory2 = start(running);
  running.games.items[0].match.scoreHome = 1;
  assert.equal(run(memory2, running).events[0].minute, "45'");
});

test('leitura silenciosa (primeira leitura do link, troca de link): o jogo só atualiza a referência', () => {
  const state = baseState();
  const memory = start(state);
  state.games.items[0].match.scoreHome = 2;
  state.games.items[0].match.period = 'SECOND_HALF';
  state.games.items[1].match.scoreHome = 1;
  const result = run(memory, state, { origin: 'sofascore', gameId: 'game_1', quietGameIds: ['game_1'] });
  assert.deepEqual(result.events.map(event => [event.type, event.gameId]), [['goal', 'game_2']]);
  state.games.items[0].match.scoreHome = 3;
  assert.deepEqual(run(result.memory, state).events.map(event => [event.type, event.data.from, event.data.to]), [['goal', 2, 3]]);
});

test('durante a disputa de pênaltis, número que sobe não é gol (como o placar sempre fez)', () => {
  for (const period of ['PENALTY_WAIT', 'PENALTIES']) {
    const state = baseState();
    state.games.items[0].match.period = period;
    const memory = start(state);
    state.games.items[0].match.scoreHome = 1;
    assert.deepEqual(types(run(memory, state).events), [], period);
  }
});

test('gol contra: a marca vai com o autor (no gol com autor e na faixa do autor sozinha)', () => {
  const state = baseState();
  let memory = start(state);
  state.games.items[0].match.scoreHome = 1;
  state.visual.scorerShow = { id: 21, side: 'home', catalogPlayerId: '', number: '23', name: 'Rodinei', withGoal: true, ownGoal: true };
  let result = run(memory, state);
  assert.deepEqual(result.events.map(event => [event.type, event.data.scorer]), [['goal', { catalogPlayerId: '', number: '23', name: 'Rodinei', ownGoal: true }]]);
  state.visual.scorerShow = { id: 22, side: 'home', catalogPlayerId: '', number: '23', name: 'Rodinei', withGoal: false, ownGoal: true };
  result = run(result.memory, state);
  assert.equal(result.events[0].data.ownGoal, true);
});
