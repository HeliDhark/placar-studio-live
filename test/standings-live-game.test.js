'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');

function loadStandings() {
  const window = {};
  const context = vm.createContext({ window, Math, JSON, Number, String, Object, Array, Set, Map });
  const code = fs.readFileSync(path.join(projectRoot, 'public/js/standings.js'), 'utf8');
  vm.runInContext(code, context, { filename: 'public/js/standings.js' });
  return window.PlacarStandings;
}

test('liveStandingsTable: reflete interferência do jogo ao vivo na pontuação e saldo de gols em tempo real', () => {
  const S = loadStandings();
  assert.ok(typeof S.liveStandingsTable === 'function', 'Função liveStandingsTable deve existir');

  const catalog = {
    teams: [
      { id: 'team_a', name: 'Time A', abbr: 'TMA' },
      { id: 'team_b', name: 'Time B', abbr: 'TMB' },
      { id: 'team_c', name: 'Time C', abbr: 'TMC' }
    ]
  };

  const competition = {
    id: 'comp_1',
    name: 'Campeonato Teste',
    format: {
      points: { win: 3, draw: 1 },
      tiebreakers: ['wins', 'goalDiff', 'goalsFor'],
      zones: [{ name: 'Líder', from: 1, to: 1, color: '#17bc4b' }]
    },
    standings: {
      main: [
        { teamId: 'team_b', w: 1, d: 0, l: 0, gf: 2, ga: 0 }, // 3 pts, SG +2 (1º lugar antes do jogo)
        { teamId: 'team_a', w: 0, d: 1, l: 0, gf: 1, ga: 1 }, // 1 pt,  SG 0  (2º lugar antes do jogo)
        { teamId: 'team_c', w: 0, d: 0, l: 1, gf: 0, ga: 2 }  // 0 pts, SG -2 (3º lugar antes do jogo)
      ]
    }
  };

  // 1. Jogo ainda em pré-jogo (não altera a tabela oficial)
  const preGame = {
    id: 'game_live',
    match: {
      catalogCompetitionId: 'comp_1',
      period: 'PRE_GAME',
      scoreHome: 0,
      scoreAway: 0
    },
    teams: {
      home: { catalogTeamId: 'team_a' },
      away: { catalogTeamId: 'team_b' }
    }
  };

  const preTable = S.liveStandingsTable(competition, catalog, preGame, 'main');
  assert.equal(preTable[0].teamId, 'team_b');
  assert.equal(preTable[0].p, 3);
  assert.equal(preTable[1].teamId, 'team_a');
  assert.equal(preTable[1].p, 1);
  assert.equal(preTable[1].delta, 0);

  // 2. Jogo em andamento: Time A 2 x 0 Time B (Time A assume a liderança ao vivo!)
  const liveGame = {
    id: 'game_live',
    match: {
      catalogCompetitionId: 'comp_1',
      period: 'FIRST_HALF',
      scoreHome: 2,
      scoreAway: 0
    },
    teams: {
      home: { catalogTeamId: 'team_a' },
      away: { catalogTeamId: 'team_b' }
    }
  };

  const liveTable = S.liveStandingsTable(competition, catalog, liveGame, 'main');
  assert.equal(liveTable.length, 3);

  // Time A: tinha 1 pt, ganha +3 = 4 pts. J = 1 + 1 = 2. V = 0 + 1 = 1. GF = 1 + 2 = 3. GA = 1 + 0 = 1. SG = +2.
  const rowA = liveTable.find(r => r.teamId === 'team_a');
  assert.ok(rowA);
  assert.equal(rowA.p, 4, 'Time A deve ter 4 pontos');
  assert.equal(rowA.j, 2, 'Time A deve ter 2 jogos');
  assert.equal(rowA.w, 1, 'Time A deve ter 1 vitória');
  assert.equal(rowA.gf, 3, 'Time A deve ter 3 gols pró');
  assert.equal(rowA.ga, 1, 'Time A deve ter 1 gol contra');
  assert.equal(rowA.sg, 2, 'Time A deve ter saldo de +2');
  assert.equal(rowA.position, 1, 'Time A deve pular para a 1ª posição');
  assert.equal(rowA.delta, 1, 'Time A subiu 1 posição (+1)');

  // Time B: tinha 3 pts, perde jogo = 3 pts. J = 1 + 1 = 2. D = 0 + 1 = 1. GF = 2 + 0 = 2. GA = 0 + 2 = 2. SG = 0.
  const rowB = liveTable.find(r => r.teamId === 'team_b');
  assert.ok(rowB);
  assert.equal(rowB.p, 3, 'Time B deve permanecer com 3 pontos');
  assert.equal(rowB.j, 2, 'Time B deve ter 2 jogos');
  assert.equal(rowB.l, 1, 'Time B deve ter 1 derrota');
  assert.equal(rowB.gf, 2);
  assert.equal(rowB.ga, 2);
  assert.equal(rowB.sg, 0);
  assert.equal(rowB.position, 2, 'Time B caiu para a 2ª posição');
  assert.equal(rowB.delta, -1, 'Time B desceu 1 posição (-1)');

  // Time C: não jogou, dados inalterados
  const rowC = liveTable.find(r => r.teamId === 'team_c');
  assert.ok(rowC);
  assert.equal(rowC.p, 0);
  assert.equal(rowC.j, 1);
  assert.equal(rowC.position, 3);
  assert.equal(rowC.delta, 0);

  // 3. Jogo termina empatado: Time A 2 x 2 Time B
  const drawGame = {
    id: 'game_live',
    match: {
      catalogCompetitionId: 'comp_1',
      period: 'FINISHED',
      scoreHome: 2,
      scoreAway: 2
    },
    teams: {
      home: { catalogTeamId: 'team_a' },
      away: { catalogTeamId: 'team_b' }
    }
  };

  const drawTable = S.liveStandingsTable(competition, catalog, drawGame, 'main');
  // Time B: 3 + 1 = 4 pts (lidera com 4 pts)
  // Time A: 1 + 1 = 2 pts (vice-líder com 2 pts)
  assert.equal(drawTable[0].teamId, 'team_b');
  assert.equal(drawTable[0].p, 4);
  assert.equal(drawTable[0].d, 1);
  assert.equal(drawTable[1].teamId, 'team_a');
  assert.equal(drawTable[1].p, 2);
  assert.equal(drawTable[1].d, 2);
});
