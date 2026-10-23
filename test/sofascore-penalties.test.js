const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');

const {
  applySofaScore,
  newGame,
  buildPenaltyRounds,
  defaultFeedSources
} = require('../server');
const { readSofaScoreData, normalizePeriod } = require('../windows-feeder/sofascore-reader');

test('sofascore-reader: extrai disputa de pênaltis em andamento com cobranças convertidas e placar 3x3', () => {
  const matchUrl = 'https://www.sofascore.com/pt/football/match/palmeiras-fluminense/lOsnO#id:17116882';

  const mockNextData = {
    props: {
      pageProps: {
        event: {
          id: 17116882,
          slug: 'palmeiras-fluminense',
          homeTeam: { id: 1963, name: 'Palmeiras', nameCode: 'PAL' },
          awayTeam: { id: 1961, name: 'Fluminense', nameCode: 'FLU' },
          homeScore: { current: 0, display: 0, period1: 0, period2: 0, penalties: 3 },
          awayScore: { current: 1, display: 1, period1: 0, period2: 1, penalties: 3 },
          status: { code: 34, description: 'Pênaltis', type: 'inprogress' },
          tournament: { name: 'CONMEBOL Libertadores' }
        },
        incidents: [
          // Gols de tempo normal
          { incidentType: 'goal', isHome: false, time: 82, player: { name: 'Hércules' } },
          // Disputa de pênaltis
          { incidentType: 'penaltyShootout', incidentClass: 'scored', isHome: true, sequence: 1, homeScore: 1, awayScore: 0, player: { name: 'Maurício' } },
          { incidentType: 'penaltyShootout', incidentClass: 'scored', isHome: false, sequence: 2, homeScore: 1, awayScore: 1, player: { name: 'T. Silva' } },
          { incidentType: 'penaltyShootout', incidentClass: 'scored', isHome: true, sequence: 3, homeScore: 2, awayScore: 1, player: { name: 'G. Gómez' } },
          { incidentType: 'penaltyShootout', incidentClass: 'scored', isHome: false, sequence: 4, homeScore: 2, awayScore: 2, player: { name: 'Hércules' } },
          { incidentType: 'penaltyShootout', incidentClass: 'scored', isHome: true, sequence: 5, homeScore: 3, awayScore: 2, player: { name: 'R. Sosa' } },
          { incidentType: 'penaltyShootout', incidentClass: 'scored', isHome: false, sequence: 6, homeScore: 3, awayScore: 3, player: { name: 'G. Arana' } }
        ]
      }
    }
  };

  const payload = readSofaScoreData(null, { location: { href: matchUrl } }, mockNextData);
  assert.ok(payload, 'Payload deve ter sido retornado');
  assert.equal(payload.penaltyShootoutDetected, true, 'Disputa de pênaltis deve ser detectada');
  assert.equal(payload.penaltyShootoutActive, true, 'Disputa de pênaltis deve estar ativa');
  assert.equal(payload.penaltyShootoutFinished, false, 'Disputa de pênaltis NÃO deve estar encerrada');
  assert.equal(payload.penaltyScoreHome, 3, 'Placar de pênaltis da casa deve ser 3');
  assert.equal(payload.penaltyScoreAway, 3, 'Placar de pênaltis visitante deve ser 3');
  assert.deepEqual(payload.penaltyKicks.home, [true, true, true], 'Cobranças da casa devem ser 3 acertos');
  assert.deepEqual(payload.penaltyKicks.away, [true, true, true], 'Cobranças do visitante devem ser 3 acertos');
});

test('sofascore-reader: extrai disputa de pênaltis encerrada com erros e cobrança alternada (> 5 chutes)', () => {
  const matchUrl = 'https://www.sofascore.com/pt/football/match/palmeiras-fluminense/lOsnO#id:17116882';

  const mockNextData = {
    props: {
      pageProps: {
        event: {
          id: 17116882,
          slug: 'palmeiras-fluminense',
          homeTeam: { id: 1963, name: 'Palmeiras', nameCode: 'PAL' },
          awayTeam: { id: 1961, name: 'Fluminense', nameCode: 'FLU' },
          homeScore: { current: 0, display: 0, penalties: 4 },
          awayScore: { current: 1, display: 1, penalties: 5 },
          status: { code: 120, description: 'Terminado após pênaltis', type: 'finished' }
        },
        incidents: [
          // Série normal de 5 cobranças
          { incidentType: 'penaltyShootout', incidentClass: 'scored', isHome: true, sequence: 1 },
          { incidentType: 'penaltyShootout', incidentClass: 'scored', isHome: false, sequence: 2 },
          { incidentType: 'penaltyShootout', incidentClass: 'missed', isHome: true, sequence: 3 },
          { incidentType: 'penaltyShootout', incidentClass: 'saved', isHome: false, sequence: 4 },
          { incidentType: 'penaltyShootout', incidentClass: 'scored', isHome: true, sequence: 5 },
          { incidentType: 'penaltyShootout', incidentClass: 'scored', isHome: false, sequence: 6 },
          { incidentType: 'penaltyShootout', incidentClass: 'scored', isHome: true, sequence: 7 },
          { incidentType: 'penaltyShootout', incidentClass: 'scored', isHome: false, sequence: 8 },
          { incidentType: 'penaltyShootout', incidentClass: 'scored', isHome: true, sequence: 9 },
          { incidentType: 'penaltyShootout', incidentClass: 'scored', isHome: false, sequence: 10 },
          // Alternadas (6ª cobrança)
          { incidentType: 'penaltyShootout', incidentClass: 'missed', isHome: true, sequence: 11 },
          { incidentType: 'penaltyShootout', incidentClass: 'scored', isHome: false, sequence: 12 }
        ]
      }
    }
  };

  const payload = readSofaScoreData(null, { location: { href: matchUrl } }, mockNextData);
  assert.equal(payload.penaltyShootoutDetected, true);
  assert.equal(payload.penaltyShootoutActive, false, 'Deve estar inativa por estar encerrada');
  assert.equal(payload.penaltyShootoutFinished, true, 'Deve estar finalizada');
  assert.equal(payload.penaltyScoreHome, 4);
  assert.equal(payload.penaltyScoreAway, 5);
  assert.deepEqual(payload.penaltyKicks.home, [true, false, true, true, true, false]);
  assert.deepEqual(payload.penaltyKicks.away, [true, false, true, true, true, true]);
});

test('applySofaScore: sincroniza disputa de pênaltis com game.penalties.rounds e ativa período PENALTIES', () => {
  const game = newGame('game_sofa_penalties', 'Palmeiras x Fluminense');
  const url = 'https://www.sofascore.com/pt/football/match/palmeiras-fluminense/lOsnO#id:17116882';
  game.sofascore.url = url;

  const payload = {
    provider: 'sofascore',
    url,
    eventId: '17116882',
    homeName: 'Palmeiras',
    awayName: 'Fluminense',
    scoreHome: 0,
    scoreAway: 1,
    period: 'Pênaltis',
    periodLabel: 'Pênaltis',
    penaltyShootoutDetected: true,
    penaltyShootoutActive: true,
    penaltyShootoutFinished: false,
    penaltyScoreHome: 3,
    penaltyScoreAway: 3,
    penaltyKicks: {
      home: [true, true, true],
      away: [true, true, true]
    }
  };

  const res = applySofaScore(payload, game);
  assert.equal(res.accepted, true);
  assert.equal(game.match.period, 'PENALTIES', 'Período deve mudar para PENALTIES');
  assert.equal(game.sofascore.penaltyShootoutDetected, true);
  assert.equal(game.sofascore.penaltyScoreHome, 3);
  assert.equal(game.sofascore.penaltyScoreAway, 3);

  // Verifica que os rounds foram preenchidos corretamente (5 slots por round)
  const round1 = game.penalties.rounds[0];
  assert.ok(round1, 'Primeira rodada deve existir');
  assert.deepEqual(round1.home, [true, true, true, null, null], 'Palmeiras deve ter 3 acertos e 2 vazios');
  assert.deepEqual(round1.away, [true, true, true, null, null], 'Fluminense deve ter 3 acertos e 2 vazios');

  // Verifica cálculo do placar total de pênaltis baseado nos rounds
  const totalHome = game.penalties.rounds.reduce((sum, r) => sum + (r.home || []).filter(v => v === true).length, 0);
  const totalAway = game.penalties.rounds.reduce((sum, r) => sum + (r.away || []).filter(v => v === true).length, 0);
  assert.equal(totalHome, 3);
  assert.equal(totalAway, 3);
});

test('applySofaScore: encerra disputa de pênaltis e respeita autoExit', () => {
  const game = newGame('game_sofa_penalties_exit', 'Palmeiras x Fluminense');
  const url = 'https://www.sofascore.com/pt/football/match/palmeiras-fluminense/lOsnO#id:17116882';
  game.sofascore.url = url;
  game.penalties.autoExit = true;

  const payload = {
    provider: 'sofascore',
    url,
    eventId: '17116882',
    homeName: 'Palmeiras',
    awayName: 'Fluminense',
    scoreHome: 0,
    scoreAway: 1,
    period: 'Terminado após pênaltis',
    status: 'Terminado após pênaltis',
    penaltyShootoutDetected: true,
    penaltyShootoutActive: false,
    penaltyShootoutFinished: true,
    penaltyScoreHome: 4,
    penaltyScoreAway: 5,
    penaltyKicks: {
      home: [true, true, true, true, false],
      away: [true, true, true, true, true]
    }
  };

  applySofaScore(payload, game);
  assert.equal(game.match.period, 'FINISHED', 'Com autoExit: true deve transicionar para FINISHED');
  assert.equal(game.sofascore.penaltyScoreHome, 4);
  assert.equal(game.sofascore.penaltyScoreAway, 5);
  assert.match(game.sofascore.lastStatus, /Encerrado após pênaltis · 4 × 5/);
});
