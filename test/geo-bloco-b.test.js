'use strict';

// Bloco B do Geométrico: pênaltis e agregado nos jogos da rodada (copa) e o dia/hora dos confrontos que ainda vão
// acontecer na tela da copa.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { readSofaScoreData } = require('../windows-feeder/sofascore-reader');
const Reader = require('../windows-feeder/sofascore-reader');
const { normalizeCupTree } = require('../public/js/sofascore-import');

function browser(files) {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl, document: undefined });
  files.forEach(file => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file }));
  return window;
}

test('leitor: jogo da rodada decidido nos pênaltis — placar sem as cobranças, pênaltis, agregado e quem passou', () => {
  const event = { tournament: { uniqueTournament: { id: 373 } }, season: { id: 1 }, roundInfo: { round: 5 } };
  const feed = Reader.extractRoundFeed(event, { events: [
    { id: 1, status: { type: 'finished' }, homeTeam: { id: 10, name: 'Flamengo', nameCode: 'FLA' }, awayTeam: { id: 11, name: 'Palmeiras', nameCode: 'PAL' },
      homeScore: { current: 5, penalties: 4, aggregated: 2 }, awayScore: { current: 4, penalties: 3, aggregated: 2 }, winnerCode: 1, aggregatedWinnerCode: 1 },
    { id: 2, status: { type: 'finished' }, homeTeam: { id: 12, name: 'A', nameCode: 'AAA' }, awayTeam: { id: 13, name: 'B', nameCode: 'BBB' },
      homeScore: { current: 2 }, awayScore: { current: 0 }, winnerCode: 1 }
  ] });
  const [pens, plain] = feed.games;
  assert.deepEqual([pens.homeScore, pens.awayScore, pens.homePen, pens.awayPen, pens.homeAgg, pens.awayAgg, pens.winner], [1, 1, 4, 3, 2, 2, 'home']);
  assert.deepEqual([plain.homeScore, plain.awayScore, plain.homePen, plain.homeAgg, plain.winner], [2, 0, null, null, 'home']);
  assert.ok(readSofaScoreData, 'leitor carregado');
});

test('Geométrico, jogos da rodada: nota com agregado e pênaltis; quem perdeu nos pênaltis fica apagado', () => {
  const window = browser(['public/js/geo-round.js']);
  const catalog = { teams: [], competitions: [{ id: 'cb', name: 'Copa do Brasil' }] };
  const games = [
    { homeAbbr: 'FLA', awayAbbr: 'PAL', homeScore: 1, awayScore: 1, status: 'finished', homePen: 4, awayPen: 3, homeAgg: 2, awayAgg: 2, winner: 'home' },
    { homeAbbr: 'AAA', awayAbbr: 'BBB', homeScore: 2, awayScore: 0, status: 'finished', homePen: null, awayPen: null, homeAgg: null, awayAgg: null, winner: 'home' },
    { homeAbbr: 'CCC', awayAbbr: 'DDD', homeScore: 0, awayScore: 0, status: 'live', minute: 30, homeAgg: 1, awayAgg: 2 }
  ];
  const view = window.PlacarGeoRoundRules.geoRoundView(catalog, { cb: { feed: { enabled: true, round: 5, games } } }, 'cb', null);
  const [pens, plain, live] = view.pages[0];
  assert.equal(pens.note, 'AGREGADO 2 × 2 · PÊNALTIS 4 × 3');
  assert.equal(pens.lose, 'away');
  assert.equal(plain.note, 'ENCERRADO');
  assert.equal(live.note, "AO VIVO · 30' · AGREGADO 1 × 2");
});

test('copa: o confronto por vir guarda a data do próximo jogo e a tela mostra dia e hora (volta com "VOLTA")', () => {
  const ts = Math.floor(new Date(2026, 10, 11, 21, 30).getTime() / 1000);
  const trees = { cupTrees: [{ rounds: [{ type: 1, order: 1, description: 'Final', blocks: [{ order: 1, finished: false, participants: [{ order: 1, team: { id: 10, name: 'Flamengo', nameCode: 'FLA' } }, { order: 2, team: { id: 11, name: 'Palmeiras', nameCode: 'PAL' } }], events: [91, 92] }] }] }] };
  const events = {
    91: { id: 91, startTimestamp: ts - 7 * 86400, status: { type: 'finished' }, homeTeam: { id: 10 }, awayTeam: { id: 11 }, homeScore: { current: 1 }, awayScore: { current: 0 } },
    92: { id: 92, startTimestamp: ts, status: { type: 'notstarted' }, homeTeam: { id: 11 }, awayTeam: { id: 10 }, homeScore: {}, awayScore: {} }
  };
  const cup = normalizeCupTree(trees, events);
  const tie = cup.phases[0].ties[0];
  assert.deepEqual([tie.startAt, tie.nextLeg], [ts, 2]);
  const window = browser(['public/js/geo-cup.js']);
  const { whenText } = window.PlacarGeoCupRules;
  assert.equal(whenText({ startAt: ts, nextLeg: 2 }), 'VOLTA · QUA · 11/11 · 21:30');
  assert.equal(whenText({ startAt: ts, nextLeg: 1 }), 'QUA · 11/11 · 21:30');
  assert.equal(whenText({ startAt: 0 }), '');
});

test('decidido nos pênaltis (opção A): "PÊN. 4 × 3" no relógio do canto, "PÊNALTIS 4 × 3" no placar embaixo, quem caiu apagado', () => {
  const window = browser(['public/js/common.js', 'public/js/overlay-linha.js', 'public/js/overlay-geometrico.js', 'public/js/tv-lowscore.js']);
  const game = period => ({ id: 'g', match: { period, scoreHome: 1, scoreAway: 1, clock: { seconds: 0, running: false, mode: 'manual' } }, teams: { home: { abbr: 'FLA', name: 'Flamengo' }, away: { abbr: 'PAL', name: 'Palmeiras' } },
    penalties: { rounds: [{ id: 'round_1', home: [true, true, false, true, true], away: [true, false, true, true, false] }], activeRoundId: 'round_1' } });
  const geo = window.PlacarGeometricoRules.geoSnapshot(game('FINISHED'));
  assert.deepEqual([geo.clock.text, geo.clock.added, geo.lose], ['PÊN. 4 × 3', '', 'away']);
  const low = window.PlacarTvLowScoreRules.geoLowScoreSnapshot(game('FINISHED'));
  assert.deepEqual([low.moment, low.lose], ['PÊNALTIS 4 × 3', 'away']);
  // Durante a disputa e em jogo sem pênaltis, nada muda.
  assert.equal(window.PlacarGeometricoRules.geoSnapshot(game('PENALTIES')).lose, '');
  const plain = game('FINISHED');
  plain.penalties.rounds = [{ id: 'round_1', home: [], away: [] }];
  assert.equal(window.PlacarGeometricoRules.geoSnapshot(plain).clock.text, 'FINAL');
});
