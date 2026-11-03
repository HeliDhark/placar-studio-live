'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const window = {};
  const context = vm.createContext({ window, console, Date, Math, JSON, Number, String, Object, Array, Set, Map, setTimeout, clearTimeout });
  ['common.js', 'overlay-linha.js', 'tv-lowscore.js'].forEach(file => vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js', file), 'utf8'), context));
  return window;
}

const plain = value => JSON.parse(JSON.stringify(value));
const game = (period, match = {}, teams = {}) => ({
  id: 'game_1',
  match: { period, competition: 'Copa do Brasil', round: 'Semifinal', scoreHome: 1, scoreAway: 0, ...match },
  teams: { home: { name: 'Palmeiras', abbr: 'PAL', primary: '#339966', crest: '/p.png' }, away: { name: 'Vasco da Gama', abbr: 'VAS', primary: '#ffffff', crest: '' }, ...teams }
});

test('Placar embaixo (Modelo TV): nomes, escudos, placar e a faixa competição · fase · momento', () => {
  const { PlacarTvLowScoreRules } = load();
  const snap = plain(PlacarTvLowScoreRules.lowScoreSnapshot(game('HALF_TIME')));
  assert.deepEqual(snap.label, ['COPA DO BRASIL', 'SEMIFINAL', 'INTERVALO']);
  assert.deepEqual([snap.home.name, snap.home.crest, snap.home.abbr, snap.home.score], ['PALMEIRAS', '/p.png', 'PAL', 1]);
  assert.deepEqual([snap.away.name, snap.away.crest, snap.away.score], ['VASCO DA GAMA', '', 0]);
  assert.equal(snap.home.colors.length, 2, 'faixa da casa em degradê na cor do time');
  assert.deepEqual(snap.away.colors, ['#1a1a1a', '#4a4a4a'], 'faixa do visitante escura');
  const moment = period => plain(PlacarTvLowScoreRules.lowScoreSnapshot(game(period))).label.slice(-1)[0];
  assert.equal(moment('FINISHED'), 'FIM DE JOGO');
  assert.equal(moment('FIRST_HALF'), '1º TEMPO');
  assert.equal(moment('SECOND_HALF'), '2º TEMPO');
  assert.equal(moment('EXTRA_FIRST'), 'PRORROGAÇÃO');
  assert.equal(moment('PENALTIES'), 'PÊNALTIS');
  // Só o que existe, sem separador sobrando.
  assert.deepEqual(plain(PlacarTvLowScoreRules.lowScoreSnapshot(game('PRE_GAME', { competition: '', round: '' }))).label, []);
  // Momentos do automático: intervalo e fim de jogo.
  assert.deepEqual(['HALF_TIME', 'FINISHED', 'SECOND_HALF'].map(PlacarTvLowScoreRules.autoMoment), [true, true, false]);
});

test('Placar embaixo (Modelo Geométrico — 3B): separa competição·fase do momento em degraus e clareia faixa preta', () => {
  const { PlacarTvLowScoreRules } = load();
  const snap = plain(PlacarTvLowScoreRules.geoLowScoreSnapshot(game('HALF_TIME', {}, { away: { name: 'Corinthians', abbr: 'COR', primary: '#000000', crest: '' } })));
  assert.deepEqual(snap.comp, ['COPA DO BRASIL', 'SEMIFINAL']);
  assert.equal(snap.moment, 'INTERVALO');
  assert.equal(snap.home.strip, '#339966');
  assert.equal(snap.away.strip, '#363636', 'preto puro vira cinza visível na faixa do bloco preto');
  const noComp = plain(PlacarTvLowScoreRules.geoLowScoreSnapshot(game('FINISHED', { competition: '', round: '' })));
  assert.deepEqual(noComp.comp, []);
  assert.equal(noComp.moment, 'FIM DE JOGO');
});
