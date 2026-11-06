'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const fixturePath = path.join(__dirname, 'fixtures', 'sofascore-urawa-jef.json');
const fixtureNextData = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

const {
  readSofaScoreData,
  extractNextData,
  normalizePeriod,
  calculateClock,
  extractGoals,
  extractCards,
  extractSubstitutions
} = require('../windows-feeder/sofascore-reader');

test('sofascore-reader: extrai corretamente os dados completos da fixture real Urawa x JEF United Chiba', () => {
  const mockDoc = {
    title: 'Urawa Red Diamonds vs JEF United Chiba placar ao vivo | SofaScore',
    getElementById: id => (id === '__NEXT_DATA__' ? { textContent: JSON.stringify(fixtureNextData) } : null),
    querySelector: () => null
  };
  const mockWin = {
    location: { href: 'https://www.sofascore.com/pt/football/match/urawa-red-diamonds-jef-united-chiba/UmbsVmb#id:16348620' }
  };

  const payload = readSofaScoreData(mockDoc, mockWin);
  assert.ok(payload, 'O extrator deve retornar um payload');
  assert.equal(payload.provider, 'sofascore');
  assert.equal(payload.source, 'windows-background-feeder');
  assert.equal(payload.eventId, '16348620');

  // Identificação e Siglas dos Times
  assert.equal(payload.homeName, 'Urawa Red Diamonds');
  assert.equal(payload.awayName, 'JEF United Chiba');
  assert.equal(payload.homeAbbr, 'URD');
  assert.equal(payload.awayAbbr, 'JEF');
  assert.equal(payload.homeExternalId, '3145');
  assert.equal(payload.awayExternalId, '3144');
  assert.equal(payload.homeCrest, 'https://img.sofascore.com/api/v1/team/3145/image');
  assert.equal(payload.awayCrest, 'https://img.sofascore.com/api/v1/team/3144/image');

  // Cores Oficiais
  assert.deepEqual(payload.homeColors, {
    primary: '#cc0033',
    secondary: '#cc0033',
    text: '#cc0033'
  });
  assert.deepEqual(payload.awayColors, {
    primary: '#eeff55',
    secondary: '#01b452',
    text: '#01b452'
  });

  // Placar do Jogo
  assert.equal(payload.scoreHome, 2);
  assert.equal(payload.scoreAway, 1);
  assert.equal(payload.scoreHomeP1, 1);
  assert.equal(payload.scoreAwayP1, 1);
  assert.equal(payload.scoreHomeP2, 1);
  assert.equal(payload.scoreAwayP2, 0);

  // Período e Status
  assert.equal(payload.period, '2º tempo');
  assert.equal(payload.status, '2º tempo');
  assert.equal(payload.statusCode, 7);
  assert.equal(payload.statusType, 'inprogress');

  // Apresentação do Jogo (Estádio, Cidade, Árbitro, Rodada e Competição)
  assert.equal(payload.stadium, 'Saitama Stadium 2002');
  assert.equal(payload.city, 'Saitama');
  assert.equal(payload.referee, 'Koji Takasaki');
  assert.equal(payload.round, 11);
  assert.equal(payload.roundName, '11ª rodada');
  assert.equal(payload.competition, 'J1 League');

  // Incidentes: Gols
  assert.equal(payload.goals.length, 3);
  const goal1 = payload.goals.find(g => g.minute === 19);
  assert.ok(goal1);
  assert.equal(goal1.playerName, 'Takuro Kaneko');
  assert.equal(goal1.isHome, true);
  assert.equal(goal1.homeScore, 1);
  assert.equal(goal1.awayScore, 0);

  const goal2 = payload.goals.find(g => g.minute === 31);
  assert.ok(goal2);
  assert.equal(goal2.playerName, 'Boniface Nduka');
  assert.equal(goal2.isHome, false);
  assert.equal(goal2.homeScore, 1);
  assert.equal(goal2.awayScore, 1);

  const goal3 = payload.goals.find(g => g.minute === 55);
  assert.ok(goal3);
  assert.equal(goal3.playerName, 'Kenta Nemoto');
  assert.equal(goal3.isHome, true);
  assert.equal(goal3.homeScore, 2);
  assert.equal(goal3.awayScore, 1);

  // Incidentes: Cartões
  assert.equal(payload.cards.length, 3);
  assert.ok(payload.cards.every(c => c.cardType === 'yellow'));
  assert.equal(payload.redCardsHome, 0);
  assert.equal(payload.redCardsAway, 0);

  // Incidentes: Substituições
  assert.equal(payload.substitutions.length, 3);
  const sub1 = payload.substitutions.find(s => s.minute === 61);
  assert.ok(sub1);
  assert.equal(sub1.playerIn.name, 'Indio');
  assert.equal(sub1.playerOut.name, 'Makoto Himeno');
  assert.equal(sub1.isHome, false);
});

test('sofascore-reader: normalização de períodos e estados do jogo', () => {
  assert.equal(normalizePeriod('1st half', 6), '1º tempo');
  assert.equal(normalizePeriod('2nd half', 7), '2º tempo');
  assert.equal(normalizePeriod('Halftime', 31), 'Intervalo');
  assert.equal(normalizePeriod('Ended', 100), 'Encerrado');
  assert.equal(normalizePeriod('Finished', 100), 'Encerrado');
  assert.equal(normalizePeriod('FT', 100), 'Encerrado');
  assert.equal(normalizePeriod('Not started', 0), 'Não iniciado');
  assert.equal(normalizePeriod('Extra time', 8), 'Prorrogação');
  assert.equal(normalizePeriod('Penalties', 9), 'Pênaltis');
  assert.equal(normalizePeriod('Postponed', 60), 'Adiado');
  assert.equal(normalizePeriod('Cancelled', 70), 'Cancelado');

  // Fallback por código numérico quando sem descrição
  assert.equal(normalizePeriod('', 6), '1º tempo');
  assert.equal(normalizePeriod('', 7), '2º tempo');
  assert.equal(normalizePeriod('', 31), 'Intervalo');
  assert.equal(normalizePeriod('', 100), 'Encerrado');
  assert.equal(normalizePeriod('', 0), 'Não iniciado');
});

test('sofascore-reader: cálculo de relógio em diferentes fases do jogo', () => {
  // Intervalo
  const clockHalftime = calculateClock({ status: { description: 'Halftime' } });
  assert.equal(clockHalftime.clock, '45:00');

  // Encerrado
  const clockEnded = calculateClock({ status: { description: 'Ended' } });
  assert.equal(clockEnded.clock, '90:00');

  // Não iniciado
  const clockNotStarted = calculateClock({ status: { description: 'Not started' } });
  assert.equal(clockNotStarted.clock, '00:00');

  // Jogo ao vivo em andamento
  const now = Math.floor(Date.now() / 1000);
  const clockLive = calculateClock({
    status: { type: 'inprogress', description: '1st half' },
    time: { currentPeriodStartTimestamp: now - 150, initial: 0 }
  });
  assert.equal(clockLive.clock, '2:30');
  assert.equal(clockLive.precision, 'seconds');
});

test('sofascore-reader: funciona injetado no ambiente do navegador (window.PlacarStudioSofaScoreReader)', () => {
  const readerSource = fs.readFileSync(path.join(__dirname, '..', 'windows-feeder', 'sofascore-reader.js'), 'utf8');

  const context = {
    window: {
      location: { href: 'https://www.sofascore.com/pt/football/match/urawa-red-diamonds-jef-united-chiba/UmbsVmb#id:16348620' },
      __NEXT_DATA__: fixtureNextData
    },
    document: {
      title: 'Urawa vs JEF United',
      getElementById: () => null,
      querySelector: () => null
    },
    Date
  };
  context.window.window = context.window;
  context.window.document = context.document;

  vm.runInNewContext(readerSource, context);

  assert.equal(typeof context.window.PlacarStudioSofaScoreReader, 'function');
  const result = context.window.PlacarStudioSofaScoreReader();
  assert.ok(result);
  assert.equal(result.homeName, 'Urawa Red Diamonds');
  assert.equal(result.awayName, 'JEF United Chiba');
  assert.equal(result.homeAbbr, 'URD');
  assert.equal(result.scoreHome, 2);
  assert.equal(result.scoreAway, 1);
});

test('sofascore-reader: extrai escalação completa via DOM quando NextData não inclui lineups no pageProps', () => {
  const domText = `
    Formações
    Torque
    4-3-3
    1F. Torgnascioli
    17E. Agüero
    3K. Silva
    24(c) G. Kagelmacher
    26F. Silvera
    20G. Montes
    8P. Siles
    19D. Guzmán
    5F. Pizzichillo
    9S. Rodríguez
    10E. Obregón
    1G. Delfim
    21A. Franco
    40V. F. C. Teixeira
    13Lyanco
    6R. Lodi
    8Maycon
    15K. Castaño
    28T. Cuello
    30V. Hugo
    11(c) Bernard
    19Reinier
    Atlético-MG
    4-2-3-1
    Treinadores
    Marcelo Mendez
    Treinador
    Eduardo Dominguez
    Treinador
    Substituições
    13Gastón Rodríguez
    15Ezequiel Busquets
    21Nicolás Pérez
    27José Tarán
    2Brian Gutierrez
    32Sebastián Cáceres
    23Lucas Duré
    30Juan Quintana
    11Nahuel Da Silva
    18Ramiro Lecchini
    16Ignacio Molina Cabrera
    7Luka Andrade
    31Robert Alves
    2Natanael
    23Ángelo Preciado
    3Léo Duarte
    14Vitor Hugo
    36Kauã Pascini
    17Igor Gomes
    5Alexsander
    25Tomás Pérez
    39Mamady Cissé
    92Dudu
    27Alan Minda
  `;

  const mockDoc = {
    title: 'Montevideo City Torque vs Atlético Mineiro',
    body: { innerText: domText },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => []
  };

  const nextWithoutLineups = {
    props: {
      pageProps: {
        event: {
          id: 17127428,
          homeTeam: { name: 'Montevideo City Torque', id: 174972 },
          awayTeam: { name: 'Atlético Mineiro', id: 1977 },
          homeScore: { current: 0 },
          awayScore: { current: 0 },
          status: { description: '1st half', type: 'inprogress' },
          tournament: { name: 'Copa Sul-Americana' }
        }
      }
    }
  };

  const payload = readSofaScoreData(mockDoc, { location: { href: 'https://www.sofascore.com/pt/football/match/a/b#id:17127428' } }, nextWithoutLineups);
  assert.ok(payload);
  assert.equal(payload.competition, 'Copa Sul-Americana');
  assert.equal(payload.homeCrest, 'https://img.sofascore.com/api/v1/team/174972/image');
  assert.equal(payload.awayCrest, 'https://img.sofascore.com/api/v1/team/1977/image');

  assert.ok(payload.lineups, 'Deve extrair escalação');
  assert.equal(payload.lineups.home.formation, '4-3-3');
  assert.equal(payload.lineups.away.formation, '4-2-3-1');
  assert.equal(payload.lineups.home.starters.length, 11);
  assert.equal(payload.lineups.away.starters.length, 11);
  assert.equal(payload.lineups.home.starters[0].name, 'F. Torgnascioli');
  assert.equal(payload.lineups.home.starters[0].number, '1');
  assert.equal(payload.lineups.home.starters[0].position, 'GK');
  assert.equal(payload.lineups.home.starters[3].name, 'G. Kagelmacher');
  assert.equal(payload.lineups.home.starters[3].captain, true);
  assert.equal(payload.lineups.away.starters[0].name, 'G. Delfim');
  assert.equal(payload.lineups.away.starters[9].name, 'Bernard');
  assert.equal(payload.lineups.away.starters[9].captain, true);

  assert.equal(payload.lineups.home.bench.length, 12);
  assert.equal(payload.lineups.away.bench.length, 12);
  assert.equal(payload.lineups.home.bench[0].name, 'Gastón Rodríguez');
  assert.equal(payload.lineups.away.bench[0].name, 'Robert Alves');
});

test('windows-feeder manager: isSofaScore detecta corretamente o provedor da aba/atribuição', () => {
  const { isSofaScore } = require('../windows-feeder/manager');
  assert.equal(isSofaScore({ provider: 'sofascore', url: '' }), true);
  assert.equal(isSofaScore({ provider: 'outro', url: 'https://www.exemplo.com/jogo/xyz' }), false);
  assert.equal(isSofaScore({ url: 'https://www.sofascore.com/pt/football/match/xyz' }), true);
  assert.equal(isSofaScore({ url: 'https://www.exemplo.com/jogo/xyz' }), false);
  assert.equal(isSofaScore(null), false);
});


// Jogo decidido nos pênaltis (Palmeiras x Fluminense, Libertadores 2026): o SofaScore soma as cobranças em "current"
// (5 × 4); o placar é o do jogo (0 × 1), os pênaltis ficam à parte (5 × 3) e o agregado não perde os gols da ida.
test('placar depois dos pênaltis: gols do jogo sem as cobranças; agregado também', () => {
  const doc = { title: 'Palmeiras vs Fluminense', body: { innerText: '' }, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
  const next = { props: { pageProps: { event: {
    id: 17116882, homeTeam: { name: 'Palmeiras', id: 1963 }, awayTeam: { name: 'Fluminense', id: 1961 },
    homeScore: { current: 5, display: 0, period1: 0, period2: 0, normaltime: 0, penalties: 5, aggregated: 2 },
    awayScore: { current: 4, display: 1, period1: 0, period2: 1, normaltime: 1, penalties: 3, aggregated: 2 },
    status: { code: 120, description: 'AP', type: 'finished' }, previousLegEventId: 17116828, tournament: { name: 'CONMEBOL Libertadores' }
  } } } };
  const payload = readSofaScoreData(doc, { location: { href: 'https://www.sofascore.com/pt/football/match/palmeiras-fluminense/x#id:17116882' } }, next);
  assert.deepEqual([payload.scoreHome, payload.scoreAway], [0, 1]);
  assert.deepEqual([payload.penaltyScoreHome, payload.penaltyScoreAway], [5, 3]);
  assert.deepEqual([payload.aggregateHomeBase, payload.aggregateAwayBase], [2, 1]);
});

test('sofascore-reader: escalação pelo link já traz a foto do jogador e do técnico (proxy de imagens)', () => {
  const { extractLineups } = require('../windows-feeder/sofascore-reader');
  const proxy = (kind, id) => `/api/image-proxy?url=${encodeURIComponent(`https://img.sofascore.com/api/v1/${kind}/${id}/image`)}`;
  const players = [{ player: { id: 11, name: 'Dani Martín', jerseyNumber: '1' }, position: 'G', substitute: false }, { player: { id: 22, name: 'Marc Mateu', jerseyNumber: '21' }, position: 'M', substitute: true }, { player: { name: 'Sem ID', jerseyNumber: '9' }, position: 'F', substitute: true }];
  const nextData = { props: { pageProps: { lineups: { home: { formation: '4-4-2', players }, away: { formation: '4-3-3', players: [] } } } } };
  const event = { homeTeam: { manager: { id: 77, name: 'Alvaro Cervera' } }, awayTeam: { manager: { name: 'Sem ID' } } };
  const lineups = extractLineups(nextData, { querySelectorAll: () => [], querySelector: () => null }, event);
  assert.equal(lineups.home.starters[0].photo, proxy('player', 11));
  assert.equal(lineups.home.bench[0].photo, proxy('player', 22));
  assert.equal(lineups.home.bench[1].photo, '');
  assert.equal(lineups.home.coachPhoto, proxy('manager', 77));
  assert.equal(lineups.away.coachPhoto, '');
});

test('sofascore-reader: nome do reserva sem a nota que o SofaScore cola depois que ele entra', () => {
  const { cleanPlayerName } = require('../windows-feeder/sofascore-reader');
  assert.equal(cleanPlayerName('Mauricio6.5'), 'Mauricio');
  assert.equal(cleanPlayerName('Evangelista 6,8'), 'Evangelista');
  assert.equal(cleanPlayerName('Barboza7.1'), 'Barboza');
  assert.equal(cleanPlayerName('Felipe Anderson'), 'Felipe Anderson');
  assert.equal(cleanPlayerName('J. López'), 'J. López');
  assert.equal(cleanPlayerName('Luis Pacheco 10'), 'Luis Pacheco');
  assert.equal(cleanPlayerName("Arthur Gabriel71'Saiu: A. Barboza7.1"), 'Arthur Gabriel');
  assert.equal(cleanPlayerName("Erick Belé85'Saiu: A. Giay"), 'Erick Belé');
  assert.equal(cleanPlayerName("Andreas Pereira63'Saiu: L. Evangelista6.8"), 'Andreas Pereira');
  assert.equal(cleanPlayerName("Vitor Roque 90+2'"), 'Vitor Roque');
  // Ícones do lance com texto escondido ("Gol") colados no fim; o nome que começa com "Gol" fica.
  assert.equal(cleanPlayerName('Stefan GolubovicGol'), 'Stefan Golubovic');
  assert.equal(cleanPlayerName("Bruno Henrique7.4Gol"), 'Bruno Henrique');
  assert.equal(cleanPlayerName('Pedro Gol contra'), 'Pedro');
  assert.equal(cleanPlayerName('Golubovic'), 'Golubovic');
  assert.equal(cleanPlayerName('Marcelo Gol'), 'Marcelo');
});

test('sofascore-reader: vermelho de quem está no banco (e não entrou) não conta como expulsão no placar', () => {
  const { onPitchAtCard } = require('../windows-feeder/sofascore-reader');
  const lineups = {
    home: { starters: [{ externalId: '10' }, { externalId: '11' }], bench: [{ externalId: '20' }, { externalId: '21' }] },
    away: { starters: [{ externalId: '30' }], bench: [] }
  };
  const subs = [{ side: 'home', minute: 60, inExternalId: '21', outExternalId: '11' }];
  const card = (playerId, minute, isHome = true) => ({ playerId, minute, isHome });
  assert.equal(onPitchAtCard(card('10', 50), lineups, subs), true, 'titular');
  assert.equal(onPitchAtCard(card('20', 70), lineups, subs), false, 'reserva que não entrou');
  assert.equal(onPitchAtCard(card('21', 50), lineups, subs), false, 'ainda não tinha entrado');
  assert.equal(onPitchAtCard(card('21', 75), lineups, subs), true, 'entrou aos 60');
  assert.equal(onPitchAtCard(card('99', 75), lineups, subs), true, 'fora da escalação: conta como antes');
  assert.equal(onPitchAtCard(card('', 75), lineups, subs), true, 'sem id: conta como antes');
  assert.equal(onPitchAtCard(card('20', 70), null, subs), true, 'sem escalação: conta como antes');
});
