'use strict';

// Correções pedidas em 2026-11-07: agregado da volta na chave quando a ida não veio do SofaScore, letreiro de uma copa
// sem "Jogos da rodada" ligado (o alimentador passa a ler a rodada), quadrados dos pênaltis centrados e o relógio da
// contagem regressiva com largura fixa.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { competitionFeedTargets } = require('../server');

const projectRoot = path.resolve(__dirname, '..');
const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
vm.runInContext(fs.readFileSync(path.join(projectRoot, 'public/js/knockout.js'), 'utf8'), context, { filename: 'knockout.js' });
const K = window.PlacarKnockout;
const plain = value => JSON.parse(JSON.stringify(value));

const cup = () => ({
  id: 'cdb', name: 'Copa do Brasil',
  knockout: { enabled: true, startPhase: 'sf', thirdPlace: false, legs: { sf: 2, final: 1 },
    ties: { sf: [{ homeId: 'pal', awayId: 'vas', leg1: null, leg2: null, penalties: null, winnerId: '' }, { homeId: 'gre', awayId: 'cam', leg1: null, leg2: null, penalties: null, winnerId: '' }] } }
});
const game = extra => ({ id: 'g', teams: { home: { catalogTeamId: 'cam' }, away: { catalogTeamId: 'gre' } },
  match: { catalogCompetitionId: 'cdb', period: 'SECOND_HALF', scoreHome: 1, scoreAway: 1, ...extra }, penalties: { rounds: [] } });

test('volta sem a ida na chave: a ida vem do agregado anterior do jogo (e o agregado aparece)', () => {
  const live = K.liveKnockout(cup(), game({ aggregateEnabled: true, aggregateHomeBase: 0, aggregateAwayBase: 2 }));
  const tie = plain(live.knockout.ties.sf[1]);
  assert.deepEqual(tie.leg1, { home: 2, away: 0 }, 'ida na orientação da chave (Grêmio mandante da ida)');
  assert.deepEqual(tie.leg2, { home: 1, away: 1 });
  const phase = K.resolveKnockout(live).phases.find(item => item.key === 'sf');
  const slot = plain(K.slotView(phase.ties[1], 'home', 2, { teams: [{ id: 'gre', name: 'Grêmio', abbr: 'GRE' }] }));
  assert.equal(slot.aggregate, '3');
  // Sem agregado ligado no jogo: nada inventado.
  assert.equal(plain(K.liveKnockout(cup(), game({})).knockout.ties.sf[1]).leg1, null);
  // Ida que já está na chave vale mais que o agregado do jogo.
  const withLeg = cup();
  withLeg.knockout.ties.sf[1].leg1 = { home: 3, away: 0 };
  assert.deepEqual(plain(K.liveKnockout(withLeg, game({ aggregateEnabled: true, aggregateHomeBase: 0, aggregateAwayBase: 2 })).knockout.ties.sf[1].leg1), { home: 3, away: 0 });
});

test('letreiro ligado numa copa sem "Jogos da rodada": o alimentador lê a rodada dela', () => {
  const state = {
    catalog: { competitions: [{ id: 'lib', name: 'Libertadores', externalIds: { sofascore: '384' } }, { id: 'br', name: 'Brasileirão', externalIds: { sofascore: '325' } }] },
    visual: { liveRounds: { lib: { cup: { enabled: true } } }, tickerShow: { enabled: true, competitionId: 'lib' } }
  };
  const targets = competitionFeedTargets(state);
  assert.equal(targets.length, 1);
  assert.deepEqual([targets[0].competitionId, targets[0].wantRound, targets[0].wantCup], ['lib', true, true]);
  state.visual.tickerShow.enabled = false;
  assert.equal(competitionFeedTargets(state)[0].wantRound, false);
});

test('pênaltis do Geométrico centrados; contagem com relógio de largura fixa', () => {
  const css = fs.readFileSync(path.join(projectRoot, 'public/css/overlay-geometrico.css'), 'utf8');
  assert.match(css, /\.gso-kicks\{[^}]*justify-content:center/);
  const countdown = fs.readFileSync(path.join(projectRoot, 'public/js/geo-countdown.js'), 'utf8');
  assert.match(countdown, /clock\.textContent = text\.replace\(\/\\d\/g, widest\)/);
});

test('Geométrico: expulsões no placar (até 5 cartõezinhos por time)', () => {
  const win = {};
  const ctx = vm.createContext({ window: win, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
  for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/overlay-linha.js', 'public/js/overlay-geometrico.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), ctx, { filename: file });
  const snap = win.PlacarGeometricoRules.geoSnapshot({ id: 'g', teams: { home: { abbr: 'CAM', redCards: 2 }, away: { abbr: 'GRE', redCards: 9 } }, match: { period: 'SECOND_HALF', clock: {} } });
  assert.equal(snap.home.reds, 2);
  assert.equal(snap.away.reds, 5);
});
