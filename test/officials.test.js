'use strict';

// Arbitragem (1.0.55): equipe do jogo por jogo (árbitro, assistentes, 4º árbitro, VAR e AVAR). O árbitro vem do
// SofaScore (com país, jogos e cartões) sem passar por cima do que foi digitado; os nomes usados viram sugestão.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { newGame, applyOfficials, migrateState } = require('../server');
const { extractReferee } = require('../windows-feeder/sofascore-reader');

const sofaEvent = { referee: { name: 'Esteban Ostojich', games: 324, yellowCards: 2150, redCards: 82, yellowRedCards: 83, country: { alpha2: 'UY', name: 'Uruguay' } } };

test('leitura: árbitro do evento com país, jogos e cartões (vermelho direto + segundo amarelo)', () => {
  assert.deepEqual(extractReferee(sofaEvent), { name: 'Esteban Ostojich', country: 'UY', games: 324, yellowCards: 2150, redCards: 165 });
  assert.equal(extractReferee({}), null);
});

test('jogo: equipe de arbitragem normalizada; o árbitro antigo (match.referee) passa para a equipe', () => {
  const game = newGame('g', 'Jogo', { match: { referee: 'Anderson Daronco', officials: { assistant1: '  Bruno  Boschilia ', var: 'X'.repeat(200), refereeGames: 'abc' } } });
  const officials = game.match.officials;
  assert.equal(officials.referee, 'Anderson Daronco');
  assert.equal(officials.refereeSource, 'sofascore');
  assert.equal(officials.assistant1, 'Bruno Boschilia');
  assert.equal(officials.var.length, 80);
  assert.equal(officials.refereeGames, 0);
  for (const key of ['assistant2', 'fourth', 'avar', 'refereeCountry']) assert.equal(officials[key], '', key);
  assert.equal(game.match.referee, undefined);
});

test('SofaScore preenche o árbitro; o que foi digitado à mão fica', () => {
  const game = newGame('g', 'Jogo', {});
  assert.equal(applyOfficials(game, { refereeInfo: extractReferee(sofaEvent) }), true);
  assert.deepEqual({ ...game.match.officials, assistant1: undefined, assistant2: undefined, fourth: undefined, var: undefined, avar: undefined },
    { referee: 'Esteban Ostojich', refereeSource: 'sofascore', refereeCountry: 'UY', refereeGames: 324, refereeYellow: 2150, refereeRed: 165, assistant1: undefined, assistant2: undefined, fourth: undefined, var: undefined, avar: undefined });
  game.match.officials = { ...game.match.officials, referee: 'Raphael Claus', refereeSource: 'manual' };
  assert.equal(applyOfficials(game, { refereeInfo: extractReferee(sofaEvent) }), false);
  assert.equal(game.match.officials.referee, 'Raphael Claus');
  assert.equal(applyOfficials(game, { referee: 'Só o nome' }), false);
  const plain = newGame('h', 'Outro', {});
  applyOfficials(plain, { referee: 'Só o nome' });
  assert.equal(plain.match.officials.referee, 'Só o nome');
});

test('memória dos nomes: todos os nomes dos jogos entram na lista, sem repetir, e a lista guarda os antigos', () => {
  const state = { officialNames: ['Antigo da Silva'], games: { activeId: 'a', items: [
    newGame('a', 'A', { match: { officials: { referee: 'Wilton Sampaio', assistant1: 'Bruno Pires', var: 'Rodolpho Toski' } } }),
    newGame('b', 'B', { match: { officials: { referee: 'wilton sampaio', fourth: 'Paulo Zanovelli' } } })
  ] } };
  migrateState(state);
  assert.deepEqual(state.officialNames, ['Antigo da Silva', 'Bruno Pires', 'Paulo Zanovelli', 'Rodolpho Toski', 'Wilton Sampaio']);
});

test('painel: cartão Arbitragem no Preparar jogo com os seis campos e as sugestões', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'control.html'), 'utf8');
  for (const key of ['referee', 'assistant1', 'assistant2', 'fourth', 'var', 'avar']) {
    assert.match(html, new RegExp(`data-bind="match\\.officials\\.${key}" list="officialNamesList"`), key);
  }
  assert.match(html, /<datalist id="officialNamesList"><\/datalist>/);
  assert.match(html, /id="officialsRefereeInfo"/);
});
