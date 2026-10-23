'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sofascoreIdentity,
  detectFeederProvider,
  normalizeFeederMatchUrl,
  flashscoreIdentity,
  newGame
} = require('../server');

test('sofascoreIdentity: identifica e extrai metadados de links reais do SofaScore', () => {
  // 1. Link real fornecido pelo usuário com locale /pt/ e hash #id:16348620
  const url1 = 'https://www.sofascore.com/pt/football/match/urawa-red-diamonds-jef-united-chiba/UmbsVmb#id:16348620';
  const id1 = sofascoreIdentity(url1);
  assert.ok(id1, 'Deve identificar URL válida do SofaScore');
  assert.equal(id1.id, '16348620');
  assert.equal(id1.eventId, '16348620');
  assert.equal(id1.slug, 'urawa-red-diamonds-jef-united-chiba');
  assert.equal(id1.shortCode, 'UmbsVmb');

  // 2. Link em inglês sem prefixo de idioma
  const url2 = 'https://www.sofascore.com/football/match/boca-juniors-river-plate/cbsdb#id:1234567';
  const id2 = sofascoreIdentity(url2);
  assert.ok(id2);
  assert.equal(id2.id, '1234567');
  assert.equal(id2.slug, 'boca-juniors-river-plate');

  // 3. Link com ID direto na query string (?id=16348620)
  const url3 = 'https://www.sofascore.com/match/fluminense-santos?id=999988';
  const id3 = sofascoreIdentity(url3);
  assert.ok(id3);
  assert.equal(id3.id, '999988');

  // 4. Link sem hash mas com shortCode no path
  const url4 = 'https://www.sofascore.com/pt/football/match/vasco-flamengo/xyz123';
  const id4 = sofascoreIdentity(url4);
  assert.ok(id4);
  assert.equal(id4.shortCode, 'xyz123');
  assert.equal(id4.id, 'xyz123');
});

test('sofascoreIdentity: rejeita páginas que não são de jogos ou outros domínios', () => {
  assert.equal(sofascoreIdentity('https://www.sofascore.com/pt/team/football/flamengo/5981'), null, 'Página de time deve ser rejeitada');
  assert.equal(sofascoreIdentity('https://www.sofascore.com/pt/tournament/football/brazil/brasileirao-betano/325'), null, 'Página de torneio deve ser rejeitada');
  assert.equal(sofascoreIdentity('https://www.flashscore.com.br/jogo/vasco/boca/?mid=123'), null, 'Link do Flashscore deve retornar null em sofascoreIdentity');
  assert.equal(sofascoreIdentity(''), null);
  assert.equal(sofascoreIdentity(null), null);
  assert.equal(sofascoreIdentity('texto invalido'), null);
});

test('detectFeederProvider: detecta automaticamente o provedor do jogo pelo domínio', () => {
  const fsUrl = 'https://www.flashscore.com.br/jogo/futebol/boca-juniors-hMrWAFH0/vasco-2RABlYFn/?mid=0K5K2xoI';
  const ssUrl = 'https://www.sofascore.com/pt/football/match/urawa-red-diamonds-jef-united-chiba/UmbsVmb#id:16348620';

  assert.equal(detectFeederProvider(fsUrl), 'flashscore');
  assert.equal(detectFeederProvider(ssUrl), 'sofascore');
  assert.equal(detectFeederProvider('https://globoesporte.globo.com'), null);
  assert.equal(detectFeederProvider(''), null);
});

test('normalizeFeederMatchUrl: valida e formata links do Flashscore e do SofaScore', () => {
  const fsUrl = '  https://www.flashscore.com.br/jogo/boca/vasco/?mid=0K5K2xoI  ';
  const ssUrl = '  https://www.sofascore.com/pt/football/match/urawa-red-diamonds-jef-united-chiba/UmbsVmb#id:16348620  ';

  assert.equal(normalizeFeederMatchUrl(fsUrl), 'https://www.flashscore.com.br/jogo/boca/vasco/?mid=0K5K2xoI');
  assert.equal(normalizeFeederMatchUrl(ssUrl), 'https://www.sofascore.com/pt/football/match/urawa-red-diamonds-jef-united-chiba/UmbsVmb#id:16348620');
  assert.equal(normalizeFeederMatchUrl('link-invalido'), '');
});

test('newGame: inicializa estruturas com suporte ao SofaScore', () => {
  const game = newGame('game_sofa_1', 'Jogo Teste SofaScore');
  assert.ok(game.sofascore, 'Jogo deve ter objeto sofascore inicializado');
  assert.equal(game.sofascore.enabled, true);
  assert.equal(game.sofascore.lastStatus, 'Selecione o link do jogo');
  assert.deepEqual(game.sofascore.sync.score, true);
  assert.deepEqual(game.sofascore.sync.stats, true);
});

test('sameSofaScoreMatch: compara correspondência entre URLs do mesmo jogo no SofaScore', () => {
  const { sameSofaScoreMatch } = require('../server');
  const url1 = 'https://www.sofascore.com/pt/football/match/urawa-red-diamonds-jef-united-chiba/UmbsVmb#id:16348620';
  const url2 = 'https://www.sofascore.com/football/match/urawa-red-diamonds-jef-united-chiba/UmbsVmb#id:16348620';
  const url3 = 'https://www.sofascore.com/football/match/outra-coisa/xyz#id:999999';

  assert.equal(sameSofaScoreMatch(url1, url2), true, 'Mesmo jogo em idiomas diferentes deve dar match');
  assert.equal(sameSofaScoreMatch(url1, url3), false, 'Jogos com IDs diferentes não devem dar match');

  // Caso do bug: URL configurada no painel com hash (#id:17127428) vs URL retornada pelo navegador sem hash
  const urlComHash = 'https://www.sofascore.com/pt/football/match/montevideo-city-torque-atletico-mineiro/COsxZub#id:17127428';
  const urlSemHash = 'https://www.sofascore.com/pt/football/match/montevideo-city-torque-atletico-mineiro/COsxZub';
  const urlOutroIdioma = 'https://www.sofascore.com/football/match/montevideo-city-torque-atletico-mineiro/COsxZub';
  const urlOutroJogo = 'https://www.sofascore.com/pt/football/match/montevideo-city-torque-atletico-mineiro/DiffCode';

  assert.equal(sameSofaScoreMatch(urlComHash, urlSemHash), true, 'URL configurada com hash deve casar com URL navegada sem hash');
  assert.equal(sameSofaScoreMatch(urlComHash, urlOutroIdioma), true, 'Mesmo jogo sem hash e com idioma diferente deve casar');
  assert.equal(sameSofaScoreMatch(urlComHash, urlOutroJogo), false, 'Jogos diferentes com shortCode diferente não devem casar');
});
