'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');

function loadRules() {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map });
  for (const file of ['public/js/common.js', 'public/js/control-rules.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
  }
  return window.PlacarRules;
}

const rules = loadRules();
const url = 'https://www.sofascore.com/pt/football/match/a-b/x#id:x';
const plain = value => JSON.parse(JSON.stringify(value));

function game(overrides = {}) {
  return {
    id: 'game_1',
    sofascore: { enabled: true, url, feederMode: 'auto', sync: { score: true }, ...overrides }
  };
}

test('stepPeriod anda uma posição e para nas pontas', () => {
  assert.equal(rules.stepPeriod('SECOND_HALF', 1), 'EXTRA_FIRST');
  assert.equal(rules.stepPeriod('PRE_GAME', -1), 'PRE_GAME');
  assert.equal(rules.stepPeriod('FINISHED', 1), 'FINISHED');
  assert.equal(rules.stepPeriod('???', 1), 'WARMUP');
});

test('manualOverride desliga só o grupo e marca a fonte manual', () => {
  assert.deepEqual(plain(rules.manualOverride('score')), { sofascore: { sync: { score: false } }, sofascore: { sync: { score: false } } });
  assert.equal(rules.manualOverride('homeTeam').teams.home.source, 'manual');
  assert.equal(rules.manualOverride('competition').match.competitionSource, 'manual');
  assert.throws(() => rules.manualOverride('xpto'));
  assert.equal(rules.restoreAuto('awayTeam').teams.away.source, 'sofascore');
  assert.equal(rules.restoreAuto('clock').sofascore.sync.clock, true);
});

test('syncBadge mostra auto, manual ou nada', () => {
  assert.equal(rules.syncBadge(game({ url: '' }), 'score'), 'none');
  assert.equal(rules.syncBadge(game(), 'score'), 'auto');
  assert.equal(rules.syncBadge(game({ sync: { score: false } }), 'score'), 'manual');
  assert.equal(rules.syncBadge(game({ feederMode: 'off' }), 'score'), 'none');
  assert.equal(rules.syncBadge(game({ enabled: false }), 'score'), 'none');
});

test('mainVisual cai para a primeira cena quando a principal não existe', () => {
  const state = { visuals: { mainId: 'sumiu', items: [{ id: 'visual_1', modules: {} }, { id: 'visual_2', modules: {} }] } };
  assert.equal(rules.mainVisual(state).id, 'visual_1');
  state.visuals.mainId = 'visual_2';
  assert.equal(rules.mainVisual(state).id, 'visual_2');
});

test('onAirScenes ignora cenas com o placar desligado', () => {
  const state = { visuals: { items: [
    { id: 'visual_1', modules: { scoreboard: { enabled: true, gameId: 'game_1' } } },
    { id: 'visual_2', modules: { scoreboard: { enabled: false, gameId: 'game_1' } } },
    { id: 'visual_3', modules: { scoreboard: { enabled: true, gameId: 'game_2' } } }
  ] } };
  assert.deepEqual(rules.onAirScenes(state, 'game_1').map(visual => visual.id), ['visual_1']);
});

test('clockStartPatch sai do modo manual e conta a partir do tempo atual', () => {
  const clock = rules.clockStartPatch({ seconds: 4050, running: false, startedAt: null, mode: 'manual', displayMode: 'period' }, 1000);
  assert.equal(clock.mode, 'countup');
  assert.equal(clock.seconds, 4050);
  assert.equal(clock.running, true);
  assert.equal(clock.startedAt, 1000);
  assert.equal(clock.displayMode, 'period');
});

test('clockAdjustPatch para o relógio sem ficar negativo', () => {
  const clock = rules.clockAdjustPatch({ seconds: 30, running: false, startedAt: null, mode: 'countup' }, -60, 1000);
  assert.equal(clock.seconds, 0);
  assert.equal(clock.running, false);
  assert.equal(clock.startedAt, null);
});

test('normalizeName ignora acentos, caixa e espaços extras', () => {
  assert.equal(rules.normalizeName('  São   Paulo '), 'sao paulo');
});

test('trocar de período zera o acréscimo; ficar no mesmo período mantém', () => {
  const rules = loadRules();
  assert.deepEqual({ ...rules.periodStepPatch({ period: 'FIRST_HALF', additionalTime: 3 }, 1) }, { period: 'HALF_TIME', additionalTime: 0 });
  assert.deepEqual({ ...rules.periodStepPatch({ period: 'PRE_GAME', additionalTime: 2 }, -1) }, { period: 'PRE_GAME' });
});

test('acréscimo livre: inteiro de 0 a 99', () => {
  const rules = loadRules();
  assert.equal(rules.addedTimeValue(12), 12);
  assert.equal(rules.addedTimeValue('15'), 15);
  assert.equal(rules.addedTimeValue(150), 99);
  assert.equal(rules.addedTimeValue(-3), 0);
  assert.equal(rules.addedTimeValue('x'), 0);
  assert.equal(rules.addedTimeValue(7.6), 7);
});

test('cartão: amarelo não mexe no vermelho do placar; vermelho e segundo amarelo somam 1 (máx. 9)', () => {
  const rules = loadRules();
  assert.equal(rules.cardRedCards({ redCards: 0 }, 'yellow'), null);
  assert.equal(rules.cardRedCards({ redCards: 1 }, 'red'), 2);
  assert.equal(rules.cardRedCards({}, 'secondYellow'), 1);
  assert.equal(rules.cardRedCards({ redCards: 9 }, 'secondYellow'), 9);
});

// Substituição: troca na escalação do jogo e desfazer.
function subLineup() {
  const starters = ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW']
    .map((position, index) => ({ catalogPlayerId: '', number: String(index + 1), name: `Titular ${index + 1}`, position, photo: '' }));
  const bench = [1, 2, 3].map(index => ({ catalogPlayerId: '', number: String(20 + index), name: `Reserva ${index}`, position: '', photo: '' }));
  return { source: 'manual', formation: '4-3-3', starters, bench, subbedOff: [], subLog: [] };
}

test('substituição: dois pares trocam vaga, posição, reservas e saídas', () => {
  const lineup = subLineup();
  const pairs = [{ slot: 8, benchIndex: 0, player: lineup.bench[0] }, { slot: 2, benchIndex: 2, player: lineup.bench[2] }];
  const next = plain(rules.applySubstitutions(lineup, pairs));
  assert.equal(next.starters[8].name, 'Reserva 1');
  assert.equal(next.starters[8].position, 'FW');
  assert.equal(next.starters[2].name, 'Reserva 3');
  assert.equal(next.starters[2].position, 'DF');
  assert.deepEqual(next.bench.map(player => player.name), ['Reserva 2']);
  assert.deepEqual(next.subbedOff.map(player => player.name), ['Titular 9', 'Titular 3']);
  assert.equal(next.subLog.length, 1);
  assert.equal(next.subLog[0].pairs.length, 2);
  assert.equal(lineup.starters[8].name, 'Titular 9', 'não muda o original');
});

test('substituição: jogador do Banco entra sem mexer nos reservas', () => {
  const lineup = subLineup();
  const next = plain(rules.applySubstitutions(lineup, [{ slot: 10, benchIndex: -1, player: { catalogPlayerId: 'p8', number: '8', name: 'Gerson', photo: '' } }]));
  assert.equal(next.starters[10].name, 'Gerson');
  assert.equal(next.bench.length, 3);
  const back = plain(rules.undoSubstitutions(next));
  assert.equal(back.bench.length, 3);
  assert.equal(back.starters[10].name, 'Titular 11');
});

test('substituição: pares inválidos não aplicam nada', () => {
  const lineup = subLineup();
  const reserve = lineup.bench[0];
  assert.equal(rules.applySubstitutions(lineup, []), null);
  assert.equal(rules.applySubstitutions(lineup, [{ slot: 1, benchIndex: 0, player: reserve }, { slot: 2, benchIndex: 0, player: reserve }]), null, 'entrada repetida');
  assert.equal(rules.applySubstitutions(lineup, [{ slot: 1, benchIndex: 0, player: reserve }, { slot: 1, benchIndex: 1, player: lineup.bench[1] }]), null, 'saída repetida');
  assert.equal(rules.applySubstitutions(lineup, [{ slot: 1, benchIndex: -1, player: { number: '8', name: 'Gerson' } }, { slot: 2, benchIndex: -1, player: { number: '8', name: 'Gerson' } }]), null, 'mesmo jogador do Banco');
  assert.equal(rules.applySubstitutions(lineup, [1, 2, 3, 4, 5, 6].map(slot => ({ slot, benchIndex: -1, player: { number: String(slot), name: `Novo ${slot}` } }))), null, '6 pares');
  const empty = subLineup();
  empty.starters[4].name = '';
  assert.equal(rules.applySubstitutions(empty, [{ slot: 4, benchIndex: 0, player: reserve }]), null, 'vaga sem titular');
  assert.equal(rules.applySubstitutions(lineup, [{ slot: 1, benchIndex: 7, player: reserve }]), null, 'reserva inexistente');
});

test('substituição: desfazer volta exatamente ao que era', () => {
  const lineup = subLineup();
  const next = rules.applySubstitutions(lineup, [{ slot: 8, benchIndex: 0, player: lineup.bench[0] }, { slot: 2, benchIndex: 2, player: lineup.bench[2] }]);
  const back = plain(rules.undoSubstitutions(next));
  assert.deepEqual(back.starters, plain(lineup.starters));
  assert.deepEqual(back.bench, plain(lineup.bench));
  assert.deepEqual(back.subbedOff, []);
  assert.deepEqual(back.subLog, []);
  assert.equal(rules.undoSubstitutions(lineup), null, 'sem leva');
  const changed = plain(next);
  changed.starters[8] = { catalogPlayerId: '', number: '77', name: 'Outro', position: 'FW', photo: '' };
  assert.equal(rules.undoSubstitutions(changed), null, 'escalação mudou por fora');
});

test('substituição: guarda só as 10 últimas levas', () => {
  let lineup = subLineup();
  for (let index = 0; index < 11; index += 1) {
    lineup = rules.applySubstitutions(lineup, [{ slot: 5, benchIndex: -1, player: { catalogPlayerId: `x${index}`, number: String(40 + index), name: `Entra ${index}` } }]);
  }
  assert.equal(lineup.subLog.length, 10);
  assert.equal(lineup.subLog[9].pairs[0].in.name, 'Entra 10');
  assert.equal(lineup.subbedOff.length, 11);
});

// VAR: efeito da decisão no placar e GC de cartão encadeado.
function varGame() {
  return { match: { scoreHome: 2, scoreAway: 0 }, teams: { home: { redCards: 1 }, away: { redCards: 9 } } };
}

test('VAR: efeito da decisão no placar', () => {
  const game = varGame();
  assert.deepEqual(plain(rules.varDecisionEffect(game, { decision: 'goalCancelled', side: 'home' })), { group: 'score', patch: { match: { scoreHome: 1 } } });
  assert.deepEqual(plain(rules.varDecisionEffect(game, { decision: 'goalCancelled', side: 'away' })), { group: 'score', patch: { match: { scoreAway: 0 } } });
  assert.deepEqual(plain(rules.varDecisionEffect(game, { decision: 'redCard', side: 'home' })), { group: 'redCards', patch: { teams: { home: { redCards: 2 } } } });
  assert.deepEqual(plain(rules.varDecisionEffect(game, { decision: 'redCard', side: 'away' })), { group: 'redCards', patch: { teams: { away: { redCards: 9 } } } });
  assert.deepEqual(plain(rules.varDecisionEffect(game, { decision: 'cardCancelled', side: 'home', cardType: 'red' })), { group: 'redCards', patch: { teams: { home: { redCards: 0 } } } });
  const clean = varGame();
  clean.teams.home.redCards = 0;
  assert.deepEqual(plain(rules.varDecisionEffect(clean, { decision: 'cardCancelled', side: 'home', cardType: 'secondYellow' })), { group: 'redCards', patch: { teams: { home: { redCards: 0 } } } });
  assert.equal(rules.varDecisionEffect(game, { decision: 'cardCancelled', side: 'home', cardType: 'yellow' }), null);
  assert.equal(rules.varDecisionEffect(game, { decision: 'goalConfirmed', side: 'home' }), null);
  assert.equal(rules.varDecisionEffect(game, { decision: 'goalCancelled', side: '' }), null);
});

test('VAR: GC de cartão encadeado', () => {
  assert.equal(rules.varChainedCard({ decision: 'redCard' }), 'red');
  assert.equal(rules.varChainedCard({ decision: 'identity', cardType: 'secondYellow' }), 'secondYellow');
  assert.equal(rules.varChainedCard({ decision: 'identity', cardType: 'x' }), 'yellow');
  assert.equal(rules.varChainedCard({ decision: 'cardCancelled', cardType: 'red' }), null);
});

test('Definir tempo segue o formato do placar: no de 45 minutos o valor vale dentro do tempo atual', () => {
  const period = { mode: 'countup', displayMode: 'period' };
  const continuous = { mode: 'countup', displayMode: 'continuous' };
  const min = value => value * 60;
  // Formato de 45 minutos
  assert.equal(rules.clockInputSeconds('FIRST_HALF', period, min(30)), min(30));
  assert.equal(rules.clockInputSeconds('SECOND_HALF', period, min(45)), min(90), '45:00 no 2º tempo = fim do 2º tempo');
  assert.equal(rules.clockInputSeconds('SECOND_HALF', period, min(10)), min(55));
  assert.equal(rules.clockInputSeconds('EXTRA_FIRST', period, min(15)), min(105));
  assert.equal(rules.clockInputSeconds('EXTRA_SECOND', period, min(5)), min(110));
  assert.equal(rules.clockInputSeconds('HALF_TIME', period, min(45)), min(45), 'intervalo: tempo do 1º tempo');
  assert.equal(rules.clockInputSeconds('EXTRA_INTERVAL', period, min(15)), min(105), 'intervalo da prorrogação: 1º tempo da prorrogação');
  assert.equal(rules.clockInputSeconds('FINISHED', period, min(49)), min(94), 'fim de jogo: 2º tempo');
  // Formato de 90 minutos e contagem regressiva: como hoje
  assert.equal(rules.clockInputSeconds('SECOND_HALF', continuous, min(90)), min(90));
  assert.equal(rules.clockInputSeconds('SECOND_HALF', { mode: 'countdown', displayMode: 'period' }, min(10)), min(10));
});

test('rearmFeedSubs: voltar ao SofaScore refaz as trocas já feitas por cima da leitura nova', () => {
  const lineup = { source: 'manual', subLog: [
    { pairs: [{ slot: 3, benchIndex: 2, out: { name: 'A. Barboza' }, in: { name: 'Arthur Gabriel' } }] },
    { pairs: [{ slot: 5, benchIndex: 0, out: { name: '' }, in: { name: '' } }] }
  ] };
  const next = rules.rearmFeedSubs(lineup);
  assert.equal(next.subLog[0].pairs[0].slot, -1);
  assert.equal(next.subLog[1].pairs[0].slot, 5);
  assert.equal(lineup.subLog[0].pairs[0].slot, 3, 'não mexe no original');
  assert.deepEqual(plain(rules.rearmFeedSubs({ source: 'manual' })), { source: 'manual' });
});

test('vinheta com troca de cena: com o vídeo segurado, o corte fica no fim coberto e o vídeo solta quando ela acaba', () => {
  assert.deepEqual(plain(rules.vinhetaTimes('highlights', 1000, 1300, true)), { cut: 4100, release: 4900 });
  assert.deepEqual(plain(rules.vinhetaTimes('halftime', 1000, 1300, true)), { cut: 6013, release: 6813 });
  // Relógio de outro computador: usa o atraso comum.
  assert.deepEqual(plain(rules.vinhetaTimes('highlights', 99999999, 1300, true)), { cut: 4000, release: 4800 });
  assert.deepEqual(plain(rules.vinhetaTimes('highlights', 1000, 1300, false)), { cut: 1300, release: 0 });
  assert.deepEqual(plain(rules.vinhetaTimes('institutional', 1000, 1300, true)), { cut: 7200, release: 7767 });
  assert.deepEqual(plain(rules.vinhetaTimes('institutional', 1000, 1300, false)), { cut: 700, release: 0 });
  const source = fs.readFileSync(path.join(projectRoot, 'public/js/sportv-vinheta.js'), 'utf8');
  assert.match(source, new RegExp(`TOTAL_MS = ${rules.VINHETA.TOTAL};`));
  assert.match(source, new RegExp(`hold: ${rules.VINHETA.HOLD.halftime},`));
  assert.match(source, new RegExp(`out: \[\[${rules.VINHETA.FADE}, 1\]`));
});
