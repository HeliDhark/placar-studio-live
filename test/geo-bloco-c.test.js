'use strict';

// Bloco C do Geométrico (2026-11-06): regras novas dos próximos jogos (até 4, dia/hora por jogo) e do resultado (título).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(file, key) {
  const window = {};
  const context = vm.createContext({ window, console, Math, JSON, Number, String, Object, Array, RegExp, setTimeout, clearTimeout });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js', file), 'utf8'), context);
  return window[key];
}
const plain = value => JSON.parse(JSON.stringify(value));
const catalog = { teams: [
  { id: 'a', name: 'Flamengo', abbr: 'FLA', primary: '#e10600', crest: '' },
  { id: 'b', name: 'Palmeiras', abbr: 'PAL', primary: '#0b8a3e', crest: '' }
] };

test('Próximos jogos: o Geométrico pede até 4 jogos, cada um com o seu dia e hora; o Modelo TV continua com 2', () => {
  const { nextSnapshot } = load('tv-next.js', 'PlacarTvNextRules');
  const games = [1, 2, 3, 4, 5].map(n => ({ homeId: 'a', awayId: 'b', when: n === 2 ? '' : `sábado ${n}:00` }));
  assert.equal(nextSnapshot({ games }, catalog).games.length, 2, 'Modelo TV: dois');
  const geo = plain(nextSnapshot({ games, when: 'Domingo 16h' }, catalog, 4));
  assert.equal(geo.games.length, 4, 'Geométrico: quatro');
  assert.equal(geo.games[0].when, 'SÁBADO 1:00');
  assert.equal(geo.games[1].when, '', 'sem dia/hora próprio fica vazio (o desenho usa o geral)');
});

test('Próximos jogos: dia e hora separados (hora grande na caixa branca, dia embaixo)', () => {
  const { whenParts } = load('tv-next.js', 'PlacarTvNextRules');
  assert.deepEqual(plain(whenParts('SÁBADO 16:00')), { time: '16:00', day: 'SÁBADO' });
  assert.deepEqual(plain(whenParts('QUARTA · 12/11 · 21H30')), { time: '21:30', day: 'QUARTA · 12/11' });
  assert.deepEqual(plain(whenParts('DOM 09/11 19H')), { time: '19:00', day: 'DOM 09/11' });
  assert.deepEqual(plain(whenParts('9:5')), { time: '', day: '9:5' }, 'hora inválida: tudo vai como texto');
  assert.deepEqual(plain(whenParts('HOJE')), { time: 'HOJE', day: '' }, 'sem hora: a palavra vai grande');
  assert.deepEqual(plain(whenParts('')), { time: '', day: '' });
});

test('Resultado: título com campeonato e rodada do jogo da cena; outro jogo usa o título digitado', () => {
  const { resultSnapshot } = load('tv-texts.js', 'PlacarTvTextsRules');
  const game = { match: { competition: 'Copa do Brasil', round: 'Oitavas', scoreHome: 2, scoreAway: 1 }, teams: { home: { abbr: 'CAP' }, away: { abbr: 'FLA' } } };
  assert.equal(resultSnapshot({ body: 'fim de jogo' }, game).title, 'COPA DO BRASIL · OITAVAS');
  assert.equal(resultSnapshot({ body: '' }, { match: {}, teams: {} }).title, '');
  assert.equal(resultSnapshot({ title: 'Final' }, game).title, 'FINAL', 'o título digitado vale mais que o automático');
  const other = resultSnapshot({ mode: 'other', homeId: 'a', awayId: 'b', homeScore: 1, awayScore: 0, title: 'Libertadores' }, game, catalog);
  assert.equal(other.title, 'LIBERTADORES');
});
