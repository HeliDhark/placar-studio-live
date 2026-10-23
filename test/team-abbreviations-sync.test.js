'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { applyTeamIdentities, newGame } = require('../server.js');

test('applyTeamIdentities: sincroniza siglas homeAbbr e awayAbbr enviadas pelo feeder', () => {
  const game = newGame('game_test', 'Jogo Teste');
  assert.equal(game.teams.home.abbr, 'CAS');
  assert.equal(game.teams.away.abbr, 'FOR');

  const payload = {
    homeName: 'Vasco (BRA)',
    awayName: 'Boca Juniors (ARG)',
    homeAbbr: 'VAS',
    awayAbbr: 'BOC'
  };

  applyTeamIdentities(game, payload);
  assert.equal(game.teams.home.abbr, 'VAS', 'Sigla da casa deve ser VAS');
  assert.equal(game.teams.away.abbr, 'BOC', 'Sigla do visitante deve ser BOC');
});

test('applyTeamIdentities: substitui CAS e FOR por abreviação gerada quando feeder não envia siglas explícitas', () => {
  const game = newGame('game_test_2', 'Jogo Teste 2');
  assert.equal(game.teams.home.abbr, 'CAS');
  assert.equal(game.teams.away.abbr, 'FOR');

  const payload = {
    homeName: 'Fluminense',
    awayName: 'Santos'
  };

  applyTeamIdentities(game, payload);
  assert.equal(game.teams.home.abbr, 'FLU', 'Sigla da casa deve ser FLU');
  assert.equal(game.teams.away.abbr, 'SAN', 'Sigla do visitante deve ser SAN');
});

test('applyTeamIdentities: preserva sigla manual quando sync.abbreviations === false e sigla não é CAS/FOR', () => {
  const game = newGame('game_test_3', 'Jogo Teste 3');
  game.teams.home.abbr = 'CRVG'; // sigla customizada
  game.flashscore.sync.abbreviations = false;

  const payload = {
    homeName: 'Vasco (BRA)',
    awayName: 'Boca Juniors (ARG)',
    homeAbbr: 'VAS',
    awayAbbr: 'BOC'
  };

  applyTeamIdentities(game, payload);
  assert.equal(game.teams.home.abbr, 'CRVG', 'Sigla manual deve ser preservada');
  assert.equal(game.teams.away.abbr, 'BOC', 'Sigla visitante padrão FOR deve ser substituída');
});

test('titleAbbrRegex: extrai siglas de títulos reais de jogos no Flashscore', () => {
  const extractAbbr = title => {
    const m = (title || '').match(/^([A-Z0-9]{2,5})\s+(?:\d+\s*[-–—:]\s*\d+|[-–—])\s+([A-Z0-9]{2,5})\b/i);
    return m ? { homeAbbr: m[1].toUpperCase(), awayAbbr: m[2].toUpperCase() } : { homeAbbr: '', awayAbbr: '' };
  };

  assert.deepEqual(
    extractAbbr('VAS 1-3 BOC | Vasco da Gama x Boca Juniors 21/10/2026 | Futebol - Flashscore | Estatísticas'),
    { homeAbbr: 'VAS', awayAbbr: 'BOC' }
  );
  assert.deepEqual(
    extractAbbr('VAS 0-2 BOC | Vasco da Gama x Boca Juniors 21/10/2026 | Futebol - Flashscore | Jogo'),
    { homeAbbr: 'VAS', awayAbbr: 'BOC' }
  );
  assert.deepEqual(
    extractAbbr('FLU 1-0 SAN | Fluminense x Santos 18/10/2026 | Futebol - Flashscore | Jogo'),
    { homeAbbr: 'FLU', awayAbbr: 'SAN' }
  );
  assert.deepEqual(
    extractAbbr('RMA - BAR | Real Madrid x Barcelona 25/10/2026 | Futebol - Flashscore | Jogo'),
    { homeAbbr: 'RMA', awayAbbr: 'BAR' }
  );
});

