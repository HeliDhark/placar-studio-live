'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const window = {};
  const context = vm.createContext({ window, console, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl, setTimeout, clearTimeout });
  ['common.js', 'linha-lineup.js', 'geo-lineup.js'].forEach(file => vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js', file), 'utf8'), context));
  return window;
}

const plain = value => JSON.parse(JSON.stringify(value));
const player = (number, name, position, extra = {}) => ({ number: String(number), name, position, photo: '', captain: false, ...extra });

function game(overrides = {}) {
  return {
    id: 'game_1',
    match: { competition: 'USL Championship' },
    teams: { home: { name: 'Charleston Battery', abbr: 'CHS', primary: '#fddf12', crest: '/c.png' }, away: { name: 'Boca', abbr: 'BOC', primary: '#000000' } },
    lineups: {
      home: {
        formation: '4-4-2', coach: 'Ben Pirmann',
        starters: [
          player(1, 'John Berner', 'GK'), player(42, 'Douglas Martínez', 'DF'), player(16, 'Graham Smith', 'DF'), player(22, 'Joey Akpunonu', 'DF'),
          player(5, 'Sean Suber', 'DF'), player(7, 'Langston Blackstock', 'MF'), player(91, 'Houssou Landru', 'MF'), player(8, 'Emilio Ycaza', 'MF', { captain: true }),
          player(29, 'Jeremy Kelly', 'MF', { photo: '/p29.png' }), player(90, 'Miguel Berry', 'FW'), player(9, 'Camilo Sánchez', 'FW')
        ],
        bench: [player(12, 'Nathan Dossantos', 'GK'), player(14, 'Leland Archer', 'DF')]
      },
      away: { formation: '', starters: [], bench: [] }
    },
    ...overrides
  };
}

test('Escalação do Geométrico: linhas, rótulos, posição, capitão, cartões e nome', () => {
  const { PlacarGeoLineupRules } = load();
  const events = [
    { id: 1, type: 'period', gameId: 'game_1', data: { from: 'PRE_GAME', to: 'FIRST_HALF' } },
    { id: 2, type: 'card', gameId: 'game_1', data: { side: 'home', type: 'yellow', number: '16', name: 'Graham Smith' } },
    { id: 3, type: 'card', gameId: 'game_1', data: { side: 'home', type: 'secondYellow', number: '91' } }
  ];
  const snap = plain(PlacarGeoLineupRules.geoLineupSnapshot(game(), 'home', events));
  assert.deepEqual(snap.team, { name: 'CHARLESTON BATTERY', abbr: 'CHS', crest: '/c.png', primary: '#fddf12', ink: '#111111' });
  assert.equal(snap.formation, '4-4-2');
  assert.equal(snap.competition, 'USL CHAMPIONSHIP');
  assert.deepEqual(snap.steps.map(step => [step.label, step.mark, step.players.length]), [['GOLEIRO', 'GOL', 1], ['DEFESA', 'DEF', 4], ['MEIO-CAMPO', 'MEI', 4], ['ATAQUE', 'ATA', 2]]);
  const [mid] = [snap.steps[2]];
  assert.deepEqual(mid.players[2], { number: '8', first: 'EMILIO', last: 'YCAZA', position: 'MEIO-CAMPO', short: 'MEI', photo: '', captain: true, cards: [] });
  assert.equal(mid.players[3].photo, '/p29.png');
  assert.deepEqual(snap.steps[1].players[1].cards, ['yellow']);
  assert.deepEqual(mid.players[1].cards, ['yellow', 'red']);
  assert.equal(snap.steps[0].players[0].position, 'GOLEIRO');
  assert.deepEqual(snap.coach, { name: 'BEN PIRMANN' });
  assert.deepEqual(snap.bench, ['NATHAN DOSSANTOS', 'LELAND ARCHER']);
  // Campo 640×818: goleiro embaixo, ataque em cima, linhas por igual; jogadores centrados em x 320.
  assert.equal(snap.pitch.length, 11);
  assert.deepEqual(snap.pitch[0], { number: '1', last: 'BERNER', captain: false, cards: [], line: 0, x: 320, y: 735 });
  assert.deepEqual(snap.pitch.map(spot => spot.y), [735, 560, 560, 560, 560, 363, 363, 363, 363, 165, 165]);
  assert.deepEqual(snap.pitch.slice(1, 5).map(spot => spot.x), [65, 235, 405, 575]);
  assert.deepEqual(snap.pitch.slice(9).map(spot => spot.x), [235, 405]);
  assert.equal(snap.list.length, 11);
  assert.deepEqual(snap.list[0], { number: '1', name: 'JOHN BERNER', short: 'GOL', captain: false });
});

test('Escalação do Geométrico: esquemas de 5 linhas, ausências e time vazio', () => {
  const { PlacarGeoLineupRules } = load();
  const g = game();
  g.lineups.home.formation = '4-2-3-1';
  g.lineups.home.coach = '';
  g.lineups.home.bench = [];
  g.lineups.home.starters[10] = player(9, 'Pelé', '');
  g.match = {};
  const snap = plain(PlacarGeoLineupRules.geoLineupSnapshot(g, 'home', []));
  assert.deepEqual(snap.steps.map(step => [step.label, step.mark]), [['GOLEIRO', 'GOL'], ['DEFESA', 'DEF'], ['MEIO-CAMPO', 'MEI'], ['MEIO-CAMPO', 'MEI'], ['ATAQUE', 'ATA']]);
  assert.deepEqual(snap.pitch.map(spot => spot.y), [735, 560, 560, 560, 560, 428, 428, 297, 297, 297, 165]);
  const pele = snap.steps[4].players[0];
  assert.deepEqual([pele.first, pele.last, pele.position, pele.short], ['', 'PELÉ', '', '']);
  assert.equal(snap.coach, null);
  assert.deepEqual(snap.bench, []);
  assert.equal(snap.competition, '');
  // Opções da cena: sem técnico e sem reservas.
  const hidden = plain(PlacarGeoLineupRules.geoLineupSnapshot(game(), 'home', [], { showCoach: false, showBench: false }));
  assert.equal(hidden.coach, null);
  assert.deepEqual(hidden.bench, []);
  // Time sem escalação: nada.
  assert.equal(PlacarGeoLineupRules.geoLineupSnapshot(game(), 'away', []), null);
  // Cor preta vira quase preta (como na apresentação).
  const away = game();
  away.lineups.away = game().lineups.home;
  assert.equal(PlacarGeoLineupRules.geoLineupSnapshot(away, 'away', []).team.primary, '#111111');
  // Texto sobre a cor do time (número da lista, marcador aceso): claro em cor escura.
  assert.equal(PlacarGeoLineupRules.geoLineupSnapshot(away, 'away', []).team.ink, '#ffffff');
});

test('Escalação do Geométrico: fila por time (linhas e depois o campo)', () => {
  const { PlacarGeoLineupRules } = load();
  const both = game();
  both.lineups.away = game().lineups.home;
  const snaps = ['home', 'away'].map(side => PlacarGeoLineupRules.geoLineupSnapshot(both, side, []));
  const queue = PlacarGeoLineupRules.lineupQueue(snaps).map(item => `${item.snap.team.abbr}:${item.kind === 'field' ? 'CAMPO' : item.step.label}`);
  assert.deepEqual(queue, ['CHS:GOLEIRO', 'CHS:DEFESA', 'CHS:MEIO-CAMPO', 'CHS:ATAQUE', 'CHS:CAMPO', 'BOC:GOLEIRO', 'BOC:DEFESA', 'BOC:MEIO-CAMPO', 'BOC:ATAQUE', 'BOC:CAMPO']);
  assert.equal(PlacarGeoLineupRules.lineupQueue([null]).length, 0);
});
