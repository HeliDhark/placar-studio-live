'use strict';

// Modelo Linha (1ª entrega): o retrato do jogo que a barra desenha — formato 90/45 min (o mesmo do Ao vivo),
// acréscimo, períodos sem relógio, placar de dois dígitos — e as duas cores das faixas do gol.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
for (const file of ['public/js/common.js', 'public/js/overlay-linha.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
}
const { linhaSnapshot, goalColors } = window.PlacarLinhaRules;
const plain = value => JSON.parse(JSON.stringify(value));
const NOW = 1_800_000_000_000;
const game = (match = {}, teams = {}) => ({
  match: { scoreHome: 0, scoreAway: 0, period: 'FIRST_HALF', additionalTime: 0, clock: { seconds: 39 * 60 + 10, running: false, mode: 'countup', displayMode: 'continuous' }, ...match },
  teams: {
    home: { abbr: 'FLA', name: 'Flamengo', primary: '#ff0000', secondary: '#000000', textColor: '#ffffff', crest: '/fla.png', ...(teams.home || {}) },
    away: { abbr: 'PAL', name: 'Palmeiras', primary: '#00bf63', secondary: '#ffffff', textColor: '#ffffff', crest: '', ...(teams.away || {}) }
  }
});

test('formato 90 minutos: relógio corrido, sem período; times com sigla, cores, texto, placar e escudo', () => {
  const snap = plain(linhaSnapshot(game({ period: 'SECOND_HALF', clock: { seconds: 70 * 60 + 5, running: false, mode: 'countup', displayMode: 'continuous' } }), NOW));
  assert.deepEqual(snap.home, { abbr: 'FLA', primary: '#ff0000', secondary: '#000000', text: '#ffffff', score: 0, crest: '/fla.png', reds: 0 });
  assert.equal(snap.clockText, '70:05');
  assert.equal(snap.showPeriod, false);
  assert.equal(snap.contextual, false);
  assert.equal(snap.added, 0);
  const opened = plain(linhaSnapshot(game({ period: 'SECOND_HALF', clock: { seconds: 70 * 60 + 5, running: false, mode: 'countup', displayMode: 'continuous' } }), NOW, true));
  assert.equal(opened.home.abbr, 'FLAMENGO');
  assert.equal(opened.away.abbr, 'PALMEIRAS');
});

test('formato 45 minutos: período antes do relógio; acréscimo só com minutos e período com relógio', () => {
  const snap = linhaSnapshot(game({ additionalTime: 12, clock: { seconds: 39 * 60 + 10, running: false, mode: 'countup', displayMode: 'period' } }), NOW);
  assert.deepEqual([snap.showPeriod, snap.period, snap.clockText, snap.added], [true, '1ºT', '39:10', 12]);
  assert.deepEqual(['SECOND_HALF', 'EXTRA_FIRST', 'EXTRA_SECOND'].map(period => linhaSnapshot(game({ period, clock: { seconds: 0, running: false, mode: 'countup', displayMode: 'period' } }), NOW).period), ['2ºT', '1ºP', '2ºP']);
});

test('períodos sem relógio: o relógio mostra o nome; sem período e sem acréscimo', () => {
  const names = { PRE_GAME: 'PRÉ-JOGO', WARMUP: 'PRÉ-JOGO', HALF_TIME: 'INTERVALO', EXTRA_INTERVAL: 'INT. PRORROGAÇÃO', PENALTY_WAIT: 'PÊNALTIS', PENALTIES: 'PÊNALTIS', FINISHED: 'FINAL' };
  for (const [period, name] of Object.entries(names)) {
    const snap = linhaSnapshot(game({ period, additionalTime: 5, clock: { seconds: 45 * 60, running: false, mode: 'countup', displayMode: 'period' } }), NOW);
    assert.deepEqual([snap.contextual, snap.clockText, snap.showPeriod, snap.added], [true, name, false, 0], period);
  }
});

test('placar de dois dígitos, sigla padrão e cores padrão quando faltam', () => {
  const snap = linhaSnapshot(game({ scoreHome: 10, scoreAway: 3 }, { home: { abbr: '', primary: 'xx', textColor: '' } }), NOW);
  assert.deepEqual([snap.home.score, snap.away.score, snap.home.abbr, snap.home.primary, snap.home.text], [10, 3, 'CAS', '#e33b2f', '#ffffff']);
});

test('cores das faixas do gol: principal e secundária; secundária parecida ou ausente vira a principal escurecida', () => {
  assert.deepEqual(plain(goalColors('#ff0000', '#000000')), ['#ff0000', '#000000']);
  const [first, second] = goalColors('#ff0000', '#f80404');
  assert.equal(first, '#ff0000');
  assert.notEqual(second, '#f80404');
  assert.match(second, /^#[0-9a-f]{6}$/);
  assert.equal(goalColors('#00bf63', '')[1], goalColors('#00bf63', '#00bf63')[1]);
});

test('servidor: cena aceita Modelo 3 ou Modelo Linha; outro valor vira Modelo 3', () => {
  const { migrateState } = require('../server');
  const value = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'default-state.json'), 'utf8'));
  value.visuals.items[0].modules.scoreboard = { ...value.visuals.items[0].modules.scoreboard, template: 'linha', x: 12, y: 8, scale: 1.2 };
  value.visuals.items[1].modules.scoreboard = { ...value.visuals.items[1].modules.scoreboard, template: 'standard', x: 960, y: 36, scale: 0.55 };
  migrateState(value);
  const [linha, antigo] = value.visuals.items.map(item => item.modules.scoreboard);
  assert.deepEqual([linha.template, linha.x, linha.y, linha.scale], ['linha', 12, 8, 1.2]);
  assert.deepEqual([antigo.template, antigo.x, antigo.y, antigo.scale], ['tv', 0, 0, 1]);
});

test('GOOOOL legível: cor da letra pelo contraste com as duas faixas, com contorno na cor oposta', () => {
  const { goalTextColor } = window.PlacarLinhaRules;
  assert.deepEqual(plain(goalTextColor(['#6cabdd', '#ffffff'])), { fill: '#111111', stroke: '#ffffff' }, 'City: azul-claro e branco → letra escura');
  assert.deepEqual(plain(goalTextColor(['#ff0000', '#000000'])), { fill: '#ffffff', stroke: '#111111' }, 'Flamengo: vermelho e preto → letra branca');
  assert.deepEqual(plain(goalTextColor(['#670e36', '#95bfe5'])).fill, '#ffffff', 'Aston Villa: vinho e azul-claro → branca com contorno escuro');
  assert.equal(goalTextColor(['#ffff00', '#ffffff']).fill, '#111111', 'amarelo e branco → escura');
});

test('sigla legível: texto da mesma cor (ou parecida) do quadro vira a secundária ou branco/escuro', () => {
  const text = (primary, textColor, secondary) => linhaSnapshot(game({}, { home: { primary, textColor, secondary } }), NOW).home.text;
  assert.equal(text('#ff0000', '#ffffff', '#000000'), '#ffffff', 'contraste bom: fica a cor escolhida');
  assert.equal(text('#ffffff', '#ffffff', '#000000'), '#000000', 'branco no branco: usa a secundária, que contrasta');
  assert.equal(text('#ffffff', '#ffffff', '#f2f2f2'), '#111111', 'secundária também clara: escuro');
  assert.equal(text('#0033cc', '#0033cc', ''), '#ffffff', 'azul no azul sem secundária: branco');
  assert.equal(text('#ffd400', '#ffffff', ''), '#111111', 'branco no amarelo: escuro');
});
