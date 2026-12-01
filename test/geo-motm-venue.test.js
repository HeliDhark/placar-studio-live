'use strict';

// Melhor em campo e Estádio e clima do Modelo Geométrico: regras (quem entra, números, linha do estádio) e as notas
// guardadas pelo servidor.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { applySofaScore, newGame } = require('../server');
const Reader = require('../windows-feeder/sofascore-reader');

function rules() {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl, document: undefined });
  for (const file of ['public/js/common.js', 'public/js/geo-motm-venue.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
  return window.PlacarGeoMotmVenueRules;
}

const ratings = [
  { side: 'home', externalId: '10', name: 'Arrascaeta', position: 'MF', rating: 8.7, goals: 1, assists: 1, shots: 2, passes: 40, accuratePasses: 36, photo: '/foto-sofa.png' },
  { side: 'away', externalId: '20', name: 'Estêvão', position: 'FW', rating: 7.4, goals: 0, assists: 0, shots: 0, passes: 0, accuratePasses: 0, photo: '' }
];

test('escolha manual funciona sem notas e conserva a escolha mesmo quando há um favorito automático', () => {
  for (const feed of [[], ratings]) {
    const view = rules().motmView({ teams: { away: { name: 'Azul' } }, ratings: feed }, { manual: true, name: 'Lia', side: 'away' });
    assert.deepEqual([view.name, view.team, view.rating], ['LIA', 'AZUL', '']);
  }
});
const game = { id: 'g', match: { stadium: 'Maracanã', city: 'Rio de Janeiro', attendance: '62418', weather: '24° nublado' },
  teams: { home: { name: 'Flamengo', abbr: 'FLA', primary: '#c3281e', secondary: '#000000', crest: '/fla.png' }, away: { name: 'Palmeiras', abbr: 'PAL', primary: '#006437', secondary: '#ffffff' } },
  lineups: { home: { starters: [{ externalId: '10', name: 'Arrascaeta', photo: '/foto-banco.png' }], bench: [] }, away: { starters: [], bench: [] } },
  ratings };

test('melhor em campo: maior nota por padrão, foto do Banco antes da do SofaScore, números do jogo em texto', () => {
  const view = rules().motmView(game, {});
  assert.deepEqual([view.name, view.rating, view.team, view.position, view.photo, view.side], ['ARRASCAETA', '8.7', 'FLAMENGO', 'MEIO-CAMPO', '/foto-banco.png', 'home']);
  assert.equal(view.stats, '1 GOL · 1 ASSISTÊNCIA · 2 FINALIZAÇÕES · 90% PASSES');
  const chosen = rules().motmView(game, { side: 'away', externalId: '20' });
  assert.deepEqual([chosen.name, chosen.rating, chosen.stats, chosen.team], ['ESTÊVÃO', '7.4', '', 'PALMEIRAS']);
  assert.equal(rules().motmView({ ...game, ratings: [] }, {}), null, 'sem notas, nada');
});

test('estádio: nome e a linha "cidade · público · clima" só com o que está preenchido', () => {
  const view = rules().venueView(game);
  assert.deepEqual([view.stadium, view.line], ['MARACANÃ', 'RIO DE JANEIRO · PÚBLICO 62.418 · 24° NUBLADO']);
  assert.equal(rules().venueView({ ...game, match: { stadium: 'Maracanã' } }).line, '');
  assert.equal(rules().venueView({ ...game, match: { city: 'Rio' } }), null, 'sem estádio, nada');
});

test('leitor e servidor: notas das escalações do SofaScore chegam ao jogo (a lista vazia não apaga a anterior)', () => {
  const list = Reader.extractRatings({ props: { pageProps: { lineups: { home: { players: [{ player: { id: 10, name: 'Arrascaeta', jerseyNumber: '14' }, position: 'M', statistics: { rating: 8.66, goals: 1, totalPass: 40, accuratePass: 36 } }, { player: { id: 11, name: 'Sem nota' }, statistics: {} }] }, away: { players: [] } } } } });
  assert.deepEqual(list.map(item => [item.name, item.rating, item.goals, item.position]), [['Arrascaeta', 8.7, 1, 'MF']]);
  const item = newGame('game_motm', 'Teste');
  item.sofascore.url = 'https://www.sofascore.com/pt/football/match/a-b/abc#id:777';
  item.sofascore.enabled = true;
  item.sofascore.lastPage = item.sofascore.url;
  applySofaScore({ provider: 'sofascore', url: item.sofascore.url, matchUrl: item.sofascore.url, ratings: list, targetGameId: item.id }, item);
  assert.deepEqual(item.ratings.map(entry => [entry.name, entry.rating]), [['Arrascaeta', 8.7]]);
  applySofaScore({ provider: 'sofascore', url: item.sofascore.url, matchUrl: item.sofascore.url, ratings: [], targetGameId: item.id }, item);
  assert.equal(item.ratings.length, 1, 'leitura sem notas não apaga');
});
