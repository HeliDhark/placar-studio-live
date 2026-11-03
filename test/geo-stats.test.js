'use strict';

// Estatísticas no Modelo Geométrico (escadinha): regras puras para as 9 estatísticas, Soma dos placares e Confronto do jogo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl, parseFloat, parseInt });
for (const file of ['public/js/common.js', 'public/js/knockout.js', 'public/js/overlay-linha.js', 'public/js/geo-stats.js']) {
  const full = path.join(__dirname, '..', file);
  if (fs.existsSync(full)) vm.runInContext(fs.readFileSync(full, 'utf8'), context, { filename: file });
}

const R = () => window.PlacarGeoStatsRules;
const plain = value => JSON.parse(JSON.stringify(value));

const makeGame = (overrides = {}) => ({
  id: 'game_1',
  match: {
    scoreHome: 2,
    scoreAway: 1,
    aggregateHomeBase: 1,
    aggregateAwayBase: 1,
    catalogCompetitionId: 'comp_1',
    ...(overrides.match || {})
  },
  teams: {
    home: { abbr: 'CRU', name: 'Cruzeiro', primary: '#1769d2', secondary: '#ffffff', catalogTeamId: 't_cru', ...(overrides.home || {}) },
    away: { abbr: 'FLA', name: 'Flamengo', primary: '#e33b2f', secondary: '#000000', catalogTeamId: 't_fla', ...(overrides.away || {}) }
  },
  stats: {
    possession: { home: 58, away: 42 },
    shotsOnTarget: { home: 9, away: 4 },
    corners: { home: 0, away: 0 },
    custom: { name: 'Desarmes', home: 12, away: 8 },
    ...(overrides.stats || {})
  }
});

test('geoStatView: posse de bola, finalizações no gol, 0x0 (barra 50%), personalizada e cor preta elevada', () => {
  assert.ok(R(), 'PlacarGeoStatsRules exposto');
  const g = makeGame();

  const poss = plain(R().geoStatView(g, { active: true, key: 'possession' }));
  assert.deepEqual(poss, {
    key: 'possession',
    label: 'POSSE DE BOLA',
    home: '58%',
    away: '42%',
    percent: true,
    homeColor: '#1769d2',
    awayColor: '#e33b2f',
    homeShare: 58,
    rows: 1
  });

  const sot = plain(R().geoStatView(g, { active: true, key: 'shotsOnTarget' }));
  assert.equal(sot.label, 'FINALIZAÇÕES NO GOL');
  assert.equal(sot.home, '9');
  assert.equal(sot.away, '4');
  assert.equal(sot.homeShare, Math.round((9 / 13) * 100));

  const zero = plain(R().geoStatView(g, { active: true, key: 'corners' }));
  assert.equal(zero.homeShare, 50, '0 x 0 divide a barra em 50% / 50%');

  const custom = plain(R().geoStatView(g, { active: true, key: 'custom' }));
  assert.equal(custom.label, 'DESARMES');
  assert.equal(custom.homeShare, 60);

  const blackTeam = makeGame({ home: { primary: '#000000' } });
  const lifted = plain(R().geoStatView(blackTeam, { active: true, key: 'possession' }));
  assert.notEqual(lifted.homeColor, '#000000', 'time preto recebe liftBlack na barra');
});

test('geoStatView: Soma dos placares (aggregate) e Confronto do jogo (tie em ciclo)', () => {
  const g = makeGame();
  const agg = plain(R().geoStatView(g, { active: true, key: 'aggregate' }));
  assert.equal(agg.label, 'SOMA DOS PLACARES');
  assert.equal(agg.home, '3');
  assert.equal(agg.away, '2');
  assert.equal(agg.homeShare, 60);

  const catalog = {
    teams: [
      { id: 't_cru', name: 'Cruzeiro', abbr: 'CRU' },
      { id: 't_fla', name: 'Flamengo', abbr: 'FLA' }
    ],
    competitions: [{
      id: 'comp_1',
      name: 'Copa do Brasil',
      knockout: {
        enabled: true,
        startPhase: 'qf',
        legs: { qf: 2, sf: 2, final: 2 },
        ties: {
          final: [{
            id: 'final_1',
            homeId: 't_fla',
            awayId: 't_cru',
            leg1: { home: 1, away: 1 },
            leg2: { home: 1, away: 2 }
          }]
        }
      }
    }]
  };
  const row0 = plain(R().geoStatView(g, { active: true, key: 'tie' }, catalog, 0));
  const row1 = plain(R().geoStatView(g, { active: true, key: 'tie' }, catalog, 1));
  const row2 = plain(R().geoStatView(g, { active: true, key: 'tie' }, catalog, 2));
  assert.equal(row0.label, 'IDA');
  assert.equal(row1.label, 'VOLTA');
  assert.equal(row2.label, 'AGREGADO');
  assert.equal(R().geoStatView(g, { active: false, key: 'possession' }), null);
});
