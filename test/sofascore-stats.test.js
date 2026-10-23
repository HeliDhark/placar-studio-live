'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  newGame,
  applySofaScore,
  applyAutomaticStats,
  restoreGameStats
} = require('../server');

const {
  extractStats,
  extractLineups,
  normalizeStatCategory,
  parseStatNumber,
  readSofaScoreData
} = require('../windows-feeder/sofascore-reader');

const fixturePath = path.join(__dirname, 'fixtures', 'sofascore-urawa-jef.json');
const fixtureNextData = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

test('sofascore-stats: normalizeStatCategory mapeia corretamente rótulos em português e inglês', () => {
  assert.equal(normalizeStatCategory('Posse de bola'), 'possession');
  assert.equal(normalizeStatCategory('Ball possession'), 'possession');
  assert.equal(normalizeStatCategory('Total de finalizações'), 'shots');
  assert.equal(normalizeStatCategory('Total shots'), 'shots');
  assert.equal(normalizeStatCategory('Finalizações no alvo'), 'shotsOnTarget');
  assert.equal(normalizeStatCategory('Shots on target'), 'shotsOnTarget');
  assert.equal(normalizeStatCategory('Escanteios'), 'corners');
  assert.equal(normalizeStatCategory('Corner kicks'), 'corners');
  assert.equal(normalizeStatCategory('Faltas'), 'fouls');
  assert.equal(normalizeStatCategory('Fouls'), 'fouls');
  assert.equal(normalizeStatCategory('Cartões amarelos'), 'yellowCards');
  assert.equal(normalizeStatCategory('Yellow cards'), 'yellowCards');
  assert.equal(normalizeStatCategory('Impedimentos'), 'offsides');
  assert.equal(normalizeStatCategory('Offsides'), 'offsides');
  assert.equal(normalizeStatCategory('Defesas do goleiro'), 'saves');
  assert.equal(normalizeStatCategory('Goalkeeper saves'), 'saves');
});

test('sofascore-stats: parseStatNumber limpa símbolos de porcentagem e converte para inteiros', () => {
  assert.equal(parseStatNumber('61%'), 61);
  assert.equal(parseStatNumber('39%'), 39);
  assert.equal(parseStatNumber('12'), 12);
  assert.equal(parseStatNumber('4.8'), 5);
  assert.equal(parseStatNumber(null), 0);
  assert.equal(parseStatNumber(''), 0);
});

test('sofascore-stats: extrai estatísticas estruturadas e aplica ao jogo com suporte a travas manuais', () => {
  const game = newGame('game_test_stats', 'Jogo Teste Stats');
  game.sofascore.url = 'https://www.sofascore.com/pt/football/match/u-j/1#id:16348620';

  const mockNextDataWithStats = {
    props: {
      pageProps: {
        event: fixtureNextData.props.pageProps.event,
        statistics: [
          {
            period: 'ALL',
            groups: [
              {
                groupName: 'Visão geral',
                statisticsItems: [
                  { name: 'Posse de bola', home: '58%', away: '42%' },
                  { name: 'Total de finalizações', home: '14', away: '9' },
                  { name: 'Finalizações no alvo', home: '6', away: '3' },
                  { name: 'Escanteios', home: '8', away: '4' },
                  { name: 'Faltas', home: '10', away: '13' },
                  { name: 'Cartões amarelos', home: '0', away: '3' },
                  { name: 'Impedimentos', home: '2', away: '1' },
                  { name: 'Defesas do goleiro', home: '2', away: '4' }
                ]
              }
            ]
          }
        ]
      }
    }
  };

  const payload = readSofaScoreData(null, null, mockNextDataWithStats);
  assert.ok(payload.stats, 'Payload deve conter objeto de estatísticas');
  assert.equal(payload.stats.possession.home, 58);
  assert.equal(payload.stats.possession.away, 42);
  assert.equal(payload.stats.shots.home, 14);
  assert.equal(payload.stats.corners.home, 8);

  // Aplica ao jogo
  applySofaScore(payload, game);
  assert.deepEqual(game.stats.possession, { home: 58, away: 42 });
  assert.deepEqual(game.stats.corners, { home: 8, away: 4 });
  assert.deepEqual(game.stats.shots, { home: 14, away: 9 });

  // Trava manual do operador em Escanteios
  game.stats.corners = { home: 10, away: 4 };
  game.statsLocks = { corners: true };

  // Nova leitura vinda do SofaScore
  const updatedStatsPayload = {
    ...payload,
    stats: {
      ...payload.stats,
      corners: { home: 11, away: 5 },
      shots: { home: 16, away: 10 }
    }
  };

  applySofaScore(updatedStatsPayload, game);
  // Escanteios travados devem permanecer 10 a 4
  assert.deepEqual(game.stats.corners, { home: 10, away: 4 });
  // Finalizações sem trava devem atualizar normalmente
  assert.deepEqual(game.stats.shots, { home: 16, away: 10 });
  // lastStats deve salvar a leitura real recebida
  assert.deepEqual(game.sofascore.lastStats.corners, { home: 11, away: 5 });

  // Operador clica em restaurar escanteios
  const restored = restoreGameStats(game, 'corners');
  assert.equal(restored, true);
  assert.equal(game.statsLocks.corners, undefined);
  assert.deepEqual(game.stats.corners, { home: 11, away: 5 });
});

test('sofascore-stats: extrai técnicos oficiais do SofaScore e monta escalação com titulares e reservas', () => {
  const mockNextDataWithLineups = {
    props: {
      pageProps: {
        event: fixtureNextData.props.pageProps.event,
        lineups: {
          home: {
            formation: '4-3-3',
            manager: { name: 'Gwi-jae Jo' },
            players: [
              { player: { id: 101, name: 'Goleiro 1', jerseyNumber: '1' }, position: 'G', substitute: false, captain: false },
              { player: { id: 102, name: 'Zagueiro 1', jerseyNumber: '2' }, position: 'D', substitute: false, captain: false },
              { player: { id: 103, name: 'Zagueiro 2', jerseyNumber: '3' }, position: 'D', substitute: false, captain: false },
              { player: { id: 104, name: 'Lateral 1', jerseyNumber: '4' }, position: 'D', substitute: false, captain: false },
              { player: { id: 105, name: 'Lateral 2', jerseyNumber: '6' }, position: 'D', substitute: false, captain: false },
              { player: { id: 106, name: 'Meia 1', jerseyNumber: '8' }, position: 'M', substitute: false, captain: true },
              { player: { id: 107, name: 'Meia 2', jerseyNumber: '10' }, position: 'M', substitute: false, captain: false },
              { player: { id: 108, name: 'Meia 3', jerseyNumber: '14' }, position: 'M', substitute: false, captain: false },
              { player: { id: 109, name: 'Atacante 1', jerseyNumber: '7' }, position: 'F', substitute: false, captain: false },
              { player: { id: 110, name: 'Atacante 2', jerseyNumber: '9' }, position: 'F', substitute: false, captain: false },
              { player: { id: 111, name: 'Atacante 3', jerseyNumber: '11' }, position: 'F', substitute: false, captain: false },
              { player: { id: 112, name: 'Reserva 1', jerseyNumber: '12' }, position: 'G', substitute: true, captain: false }
            ]
          },
          away: {
            formation: '4-4-2',
            manager: { name: 'Yoshiyuki Kobayashi' },
            players: [
              { player: { id: 201, name: 'Goleiro A', jerseyNumber: '1' }, position: 'G', substitute: false, captain: true }
            ]
          }
        }
      }
    }
  };

  const lineups = extractLineups(mockNextDataWithLineups, null, fixtureNextData.props.pageProps.event);
  assert.ok(lineups);
  assert.equal(lineups.home.coach, 'Gwi-jae Jo');
  assert.equal(lineups.away.coach, 'Yoshiyuki Kobayashi');
  assert.equal(lineups.home.formation, '4-3-3');
  assert.equal(lineups.away.formation, '4-4-2');
  assert.equal(lineups.home.starters.length, 11);
  assert.equal(lineups.home.starters[0].name, 'Goleiro 1');
  assert.equal(lineups.home.starters[0].position, 'GK');
  assert.equal(lineups.home.starters[5].captain, true);
  assert.equal(lineups.home.bench.length, 1);
  assert.equal(lineups.home.bench[0].name, 'Reserva 1');
});
