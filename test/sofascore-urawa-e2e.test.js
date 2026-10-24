'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  newGame,
  defaultFeedSources,
  applySofaScore,
  restoreGameStats
} = require('../server');

const { readSofaScoreData } = require('../windows-feeder/sofascore-reader');

const fixturePath = path.join(__dirname, 'fixtures', 'sofascore-urawa-jef.json');
const baseFixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

// Cria fixture enriquecida com estatísticas e escalações completas de jogo real
const fullFixture = JSON.parse(JSON.stringify(baseFixture));
fullFixture.props.pageProps.statistics = [
  {
    period: 'ALL',
    groups: [
      {
        groupName: 'Match overview',
        statisticsItems: [
          { name: 'Posse de bola', home: '57%', away: '43%' },
          { name: 'Total de finalizações', home: '15', away: '8' },
          { name: 'Finalizações no alvo', home: '7', away: '3' },
          { name: 'Escanteios', home: '8', away: '4' },
          { name: 'Faltas', home: '11', away: '14' },
          { name: 'Cartões amarelos', home: '1', away: '2' },
          { name: 'Impedimentos', home: '2', away: '1' },
          { name: 'Defesas do goleiro', home: '2', away: '5' }
        ]
      }
    ]
  }
];

test('sofascore-urawa-e2e: ciclo de vida completo com fixture real Urawa Red Diamonds x JEF United Chiba', () => {
  const game = newGame('game_urawa_e2e', 'Urawa Red Diamonds x JEF United Chiba');
  const url = 'https://www.sofascore.com/pt/football/match/urawa-red-diamonds-jef-united-chiba/UmbsVmb#id:16348620';
  game.sofascore.url = url;

  // Extração via extrator de segundo plano do Windows
  const payload = readSofaScoreData(null, { location: { href: url } }, fullFixture);
  assert.ok(payload, 'Payload deve ter sido extraído com sucesso');
  assert.equal(payload.provider, 'sofascore');

  // Aplicação inicial no servidor
  const res = applySofaScore(payload, game);
  assert.equal(res.accepted, true);
  assert.equal(res.applied, true);

  // 1. Identidade e Apresentação
  assert.equal(game.teams.home.name, 'Urawa Red Diamonds');
  assert.equal(game.teams.away.name, 'JEF United Chiba');
  assert.equal(game.teams.home.abbr, 'URD');
  assert.equal(game.teams.away.abbr, 'JEF');
  assert.equal(game.teams.home.primary, '#cc0033');
  assert.equal(game.teams.away.primary, '#eeff55');
  assert.equal(game.teams.away.secondary, '#01b452');
  assert.equal(game.match.stadium, 'Saitama Stadium 2002');
  assert.equal(game.match.city, 'Saitama');
  assert.equal(game.match.round, '11ª rodada');
  assert.equal(game.match.officials.referee, 'Koji Takasaki');

  // 2. Placar e Cronômetro
  assert.equal(game.match.scoreHome, 2);
  assert.equal(game.match.scoreAway, 1);
  assert.equal(game.match.period, 'SECOND_HALF');

  // 3. Escalações e Técnicos Oficiais
  assert.equal(game.lineups.home.coach, 'Gwi-jae Jo');
  assert.equal(game.lineups.away.coach, 'Yoshiyuki Kobayashi');
  assert.equal(game.lineups.home.starters.length, 11);
  assert.equal(game.lineups.away.starters.length, 11);

  // 4. Estatísticas estruturadas
  assert.equal(game.stats.possession.home, 57);
  assert.equal(game.stats.possession.away, 43);
  assert.equal(game.stats.shots.home, 15);
  assert.equal(game.stats.shots.away, 8);
  assert.equal(game.stats.corners.home, 8);
  assert.equal(game.stats.corners.away, 4);

  // 5. Deduplicação e eventos
  assert.ok(game.sofascore.seenGoalKeys.length >= 3);
  assert.ok(game.sofascore.seenCardKeys.length >= 3);
  assert.ok(game.sofascore.seenSubKeys.length >= 3);
});
