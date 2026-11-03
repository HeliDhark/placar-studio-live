'use strict';

// Faixas do Modelo Linha (regras puras): cada acontecimento da central vira linhas de pílulas — autor do gol, cartão,
// substituição, VAR (checagem parada, decisão com ✓/✕) e a faixa da copa.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/knockout.js', 'public/js/overlay-linha.js', 'public/js/linha-strips.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
}
const R = () => window.PlacarLinhaStripRules;
const K = window.PlacarKnockout;
const plain = value => JSON.parse(JSON.stringify(value));
const game = (teams = {}) => ({
  id: 'g', match: { scoreHome: 1, scoreAway: 0, period: 'SECOND_HALF' },
  teams: {
    home: { abbr: 'FLA', name: 'Flamengo', primary: '#c3281e', secondary: '#000000', textColor: '#ffffff', crest: '/fla.png', ...(teams.home || {}) },
    away: { abbr: 'PAL', name: 'Palmeiras', primary: '#006437', secondary: '#ffffff', textColor: '#ffffff', crest: '/pal.png', ...(teams.away || {}) }
  }
});
const texts = line => line.map(pill => pill.text || '');
const fe = (...args) => plain(R().fromEvent(...args));
const cs = (...args) => plain(R().cupStrip(...args));
const ev = (type, data, extra = {}) => ({ id: 20, gameId: 'g', type, minute: "78'", data, ...extra });

test('preto do time vira cinza escuro; as outras cores ficam', () => {
  assert.equal(window.PlacarLinhaRules.liftBlack('#000000'), '#363636');
  assert.equal(R().liftBlack('#111111'), '#363636');
  assert.equal(R().liftBlack('#c3281e'), '#c3281e');
  const strip = fe(ev('card', { side: 'home', type: 'yellow', name: 'Gerson' }), game({ home: { primary: '#000000' } }), { events: [] })[0];
  assert.equal(strip.lines[0][1].bg, '#363636');
});

test('autor do gol: bola, time com o nome, minuto; "Nº GOL NO JOGO" a partir do segundo', () => {
  const scorer = { name: 'Pedro', number: '9' };
  const [strip] = plain(fe(ev('goal', { side: 'home', scorer }, { id: 9 }), game(), { events: [] }));
  assert.equal(strip.key, 'scorer');
  assert.equal(strip.hold, 5000);
  assert.deepEqual(texts(strip.lines[0]), ['', 'PEDRO', "78'"]);
  assert.equal(strip.lines[0][0].icon, 'ball');
  assert.equal(strip.lines[0][1].tone, 'team');
  assert.equal(strip.lines[0][1].crest, '/fla.png');
  const before = [ev('goal', { side: 'home', scorer }, { id: 3 }), ev('scorer', { side: 'home', ...scorer }, { id: 5 }), ev('goal', { side: 'home', scorer: { name: 'Bruno', number: '27' } }, { id: 6 })];
  const third = fe(ev('goal', { side: 'home', scorer }, { id: 9 }), game(), { events: [...before, ev('goal', { side: 'home', scorer }, { id: 9 })] })[0];
  assert.equal(third.lines[0][3].text, '3º GOL NO JOGO');
  assert.equal(third.lines[0][3].tone, 'light');
  assert.equal(R().goalOrder([ev('goal', { side: 'home', scorer: { catalogPlayerId: 'p1', name: 'X' } }, { id: 1 })], 'g', { catalogPlayerId: 'p1', name: 'Outro nome' }, 1), 1, 'mesmo id do catálogo conta');
});

test('cartão: amarelo com 3 pílulas; segundo amarelo com os dois cartões e "EXPULSO"', () => {
  const [yellow] = fe(ev('card', { side: 'away', type: 'yellow', name: 'Gustavo Gómez', number: '15' }), game(), { events: [] });
  assert.equal(yellow.key, 'card');
  assert.deepEqual(texts(yellow.lines[0]), ['', 'GUSTAVO GÓMEZ', "78'"]);
  assert.equal(yellow.lines[0][0].icon, 'yellow');
  const [second] = fe(ev('card', { side: 'away', type: 'secondYellow', name: 'Gustavo Gómez' }), game(), { events: [] });
  assert.deepEqual(second.lines[0].map(pill => pill.tone), ['black', 'team', 'grey', 'red']);
  assert.equal(second.lines[0][0].icon, 'secondYellow');
  assert.equal(second.lines[0][3].text, 'EXPULSO');
  const [noName] = fe(ev('card', { side: 'home', type: 'red', number: '10' }), game(), { events: [] });
  assert.equal(noName.lines[0][1].text, 'Nº 10');
  const [nobody] = fe(ev('card', { side: 'home', type: 'red' }), game(), { events: [] });
  assert.equal(nobody.lines[0][1].text, 'FLAMENGO');
});

test('substituição: título com o time e um par de linhas (▲ entra / ▼ sai) por troca', () => {
  const pairs = [{ inName: 'Bruno Henrique', inNumber: '27', outName: 'Gerson', outNumber: '8' }, { inName: 'Plata', outName: 'Cebolinha' }];
  const strips = fe(ev('sub', { events: [{ side: 'home', pairs }, { side: 'away', pairs: [{ inName: 'Flaco', outName: 'Vitor Roque' }] }] }), game(), { events: [] });
  assert.equal(strips.length, 2, 'uma faixa por time');
  const [home] = strips;
  assert.equal(home.key, 'sub');
  assert.equal(home.hold, 6000);
  assert.equal(home.lines.length, 5);
  assert.deepEqual(texts(home.lines[0]), ['SUBSTITUIÇÃO']);
  assert.equal(home.lines[0][0].tone, 'team');
  assert.equal(home.lines[0][0].small, true, 'título em letra pequena, como no conceito');
  assert.deepEqual([home.lines[1][0].icon, home.lines[1][1].text, home.lines[1][1].tone], ['up', 'BRUNO HENRIQUE', 'team']);
  assert.deepEqual([home.lines[2][0].icon, home.lines[2][1].text, home.lines[2][1].tone], ['down', 'GERSON', 'dark']);
});

test('VAR: checagem parada; decisão com ✓ ou ✕; vermelho encadeado vira cartão; limpar', () => {
  const [check] = fe(ev('var', { phase: 'check', kind: 'check', motive: '' }), game(), { events: [] });
  assert.equal(check.key, 'varCheck');
  assert.equal(check.sticky, true);
  assert.equal(check.lines[0].length, 2);
  assert.deepEqual([check.lines[0][0].icon, check.lines[0][1].icon, check.lines[0][1].text], ['var', 'dot', 'CHECAGEM DO VAR']);
  const [withMotive] = fe(ev('var', { phase: 'check', kind: 'monitor', motive: 'POSSÍVEL PÊNALTI' }), game(), { events: [] });
  assert.deepEqual(texts(withMotive.lines[0]).slice(1), ['REVISÃO NO MONITOR', 'POSSÍVEL PÊNALTI']);
  const [cancelled] = fe(ev('var', { phase: 'decision', side: 'away', decision: 'goalCancelled' }), game(), { events: [] });
  assert.equal(cancelled.key, 'varDecision');
  const verdict = cancelled.lines[0][cancelled.lines[0].length - 1];
  assert.deepEqual([verdict.tone, verdict.icon, verdict.text], ['verdict', 'cross', 'GOL ANULADO']);
  assert.equal(cancelled.lines[0][1].crest, '/pal.png', 'escudo do time da decisão');
  const [kept] = fe(ev('var', { phase: 'decision', decision: 'penaltyAwarded' }), game(), { events: [] });
  assert.equal(kept.lines[0].length, 2, 'sem lado, sem escudo');
  assert.equal(kept.lines[0][1].icon, 'check');
  const [custom] = fe(ev('var', { phase: 'decision', decision: 'custom', decisionText: 'Lance revisado' }), game(), { events: [] });
  assert.deepEqual([custom.lines[0][1].icon, custom.lines[0][1].text], [undefined, 'LANCE REVISADO']);
  const chained = fe(ev('var', { phase: 'decision', side: 'home', decision: 'redCard', cardType: 'red', name: 'Léo Pereira', number: '3' }), game(), { events: [] });
  assert.deepEqual(chained.map(strip => strip.key), ['varDecision', 'card']);
  assert.equal(chained[1].lines[0][1].text, 'LÉO PEREIRA');
  assert.equal(fe(ev('var', { phase: 'clear' }), game(), { events: [] })[0].clear, true);
  assert.deepEqual(fe(ev('period', { from: 'FIRST_HALF', to: 'HALF_TIME' }), game(), { events: [] }), []);
});

test('faixa da copa: volta com o agregado, ida com "1º JOGO", fora da copa nada', () => {
  const qfTie = (homeId, awayId, extra = {}) => ({ ...K.emptyTie('qf', 0), homeId, awayId, ...extra });
  const cup = (ties, legs = { qf: 2, sf: 2, final: 1 }) => ({ id: 'copa', name: 'Copa do Brasil', knockout: { enabled: true, startPhase: 'qf', thirdPlace: false, legs, ties } });
  const cupGame = (homeId, awayId, scoreHome, scoreAway) => ({ ...game(), match: { catalogCompetitionId: 'copa', period: 'SECOND_HALF', scoreHome, scoreAway }, teams: { home: { ...game().teams.home, catalogTeamId: homeId }, away: { ...game().teams.away, catalogTeamId: awayId } }, penalties: { rounds: [{ id: 'round_1', home: [null], away: [null] }] } });
  const catalog = { competitions: [cup({ qf: [qfTie('a', 'b', { leg1: { home: 1, away: 2 } })] })] };
  const volta = plain(cs(cupGame('b', 'a', 2, 0), catalog));
  assert.equal(volta.key, 'cup');
  assert.equal(volta.hold, 8000);
  assert.deepEqual(texts(volta.lines[0]), ['COPA DO BRASIL · QUARTAS DE FINAL · VOLTA', 'AGREGADO', '4 – 1']);
  assert.deepEqual(volta.lines[0].map(pill => pill.tone), ['black', 'grey', 'light']);
  const ida = cs(cupGame('a', 'b', 0, 0), { competitions: [cup({ qf: [qfTie('a', 'b')] })] });
  assert.deepEqual(texts(ida.lines[0]), ['COPA DO BRASIL · QUARTAS DE FINAL', '1º JOGO']);
  const single = cs(cupGame('a', 'b', 0, 0), { competitions: [cup({ qf: [qfTie('a', 'b')] }, { qf: 1, sf: 1, final: 1 })] });
  assert.deepEqual(texts(single.lines[0]), ['COPA DO BRASIL · QUARTAS DE FINAL']);
  assert.equal(cs(game(), catalog), null);
  assert.equal(cs(cupGame('a', 'z', 0, 0), catalog), null);
});

test('contagem de gols do autor: gol anulado não conta; autor sem identificação não vira "2º gol"', () => {
  const pedro = { name: 'Pedro', number: '9' };
  const events = [
    ev('goal', { side: 'home', from: 0, to: 1, scorer: pedro }, { id: 1 }),
    ev('goalCancel', { side: 'home', from: 1, to: 0 }, { id: 2 }),
    ev('goal', { side: 'home', from: 0, to: 1, scorer: pedro }, { id: 3 })
  ];
  assert.equal(R().goalOrder(events, 'g', pedro, 3), 1, 'o primeiro foi anulado');
  const nobody = [ev('goal', { side: 'home', scorer: {} }, { id: 1 }), ev('goal', { side: 'home', scorer: {} }, { id: 2 })];
  assert.equal(R().goalOrder(nobody, 'g', {}, 2), 0, 'sem dado, não conta');
});

test('gol contra: etiqueta GOL CONTRA e não entra na conta de gols do jogador', () => {
  const own = { name: 'Gómez', number: '4', ownGoal: true };
  const [strip] = plain(fe(ev('goal', { side: 'home', scorer: own }, { id: 9 }), game(), { events: [ev('goal', { side: 'home', scorer: own }, { id: 2 }), ev('goal', { side: 'home', scorer: own }, { id: 9 })] }));
  assert.deepEqual(texts(strip.lines[0]), ['', 'GÓMEZ', "78'", 'GOL CONTRA']);
});
