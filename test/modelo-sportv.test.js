'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
function load() {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/overlay-sportv.js'), 'utf8'), vm.createContext({ window, Math, JSON, Number, String, Object, Array, parseInt, Date }));
  return window.PlacarSportvRules;
}
const plain = value => JSON.parse(JSON.stringify(value));

test('Modelo SporTV: relógio como na transmissão ("1º 20:53"), prorrogação, palavras e pênaltis', () => {
  const R = load();
  assert.deepEqual(plain(R.clockView({ text: '1T 20:53', added: '' })), { text: '1º  20:53', added: '', word: false });
  assert.equal(R.clockView({ text: '2T 47:12', added: '+4' }).added, '+4');
  assert.equal(R.clockView({ text: '1P 03:00' }).text, '1ºP  03:00');
  assert.equal(R.clockView({ text: '92:00' }).text, '92:00', 'relógio corrido: só o tempo');
  assert.deepEqual(plain(R.clockView({ text: 'INTERVALO' })), { text: 'INTERVALO', added: '', word: true });
  assert.equal(R.clockView({ text: 'FINAL' }).text, 'FIM DE JOGO');
  assert.equal(R.clockView({ text: 'PÊN. 4 × 3' }).text, 'PÊN 4 × 3');
  assert.equal(R.shootText({ penalties: { rounds: [{ home: [true, false, true], away: [true] }] } }), 'PÊN 2 × 1');
});

test('Modelo SporTV: faixa de cor com uma, duas ou três cores empilhadas (pacote: metades ou terços)', () => {
  const R = load();
  assert.equal(R.stripPaint(['#0d80bf']), '#0d80bf');
  assert.equal(R.stripPaint(['#000000', '#ffffff']), 'linear-gradient(180deg,#000000 0.00% 50.00%,#ffffff 50.00% 100.00%)');
  assert.match(R.stripPaint(['#0d80bf', '#000000', '#ffffff', '#ff0000']), /33\.33%.*66\.67%/, 'no máximo três');
  assert.equal(R.stripPaint([]), '#130b44');
});

test('Modelo SporTV: estatística do Ao vivo com rótulo em maiúsculas', () => {
  const R = load();
  assert.deepEqual(plain(R.statView({ label: 'Posse de bola', home: '43%', away: '57%' })), { label: 'POSSE DE BOLA', home: '43%', away: '57%' });
  assert.equal(R.statView(null), null);
});

test('Modelo SporTV: medidas do pacote (vertical 2022)', () => {
  const { SIZES } = load();
  assert.deepEqual(plain(SIZES), { X0: 87, Y0: 54, STRIP: 12, SIG: 91, SIG_OPEN: 303, SIG_GOAL: 244, NUM: 52, ROW_H: 41, GAP: 3 });
});

test('Modelo SporTV: servidor aceita, painel tem a opção, overlay carrega placar, CSS, fontes e o ramo', () => {
  assert.match(fs.readFileSync(path.join(root, 'server.js'), 'utf8'), /const SCOREBOARD_TEMPLATES = \['tv', 'linha', 'geometrico', 'soma', 'sportv'\];/);
  assert.match(fs.readFileSync(path.join(root, 'public/control.html'), 'utf8'), /<option value="sportv">Modelo SporTV<\/option>/);
  const page = fs.readFileSync(path.join(root, 'public/overlay.html'), 'utf8');
  for (const piece of ['overlay-sportv.js', 'overlay-sportv.css', 'id="sportvRoot"']) assert.ok(page.includes(piece), piece);
  for (const font of ['sportv-poppins-bold.otf', 'sportv-cronometro.ttf', 'sportv-galeana-condensed-bold.otf', 'sportv-galeana-condensed-blackit.otf']) assert.ok(fs.existsSync(path.join(root, 'public/fonts', font)), font);
  const overlay = fs.readFileSync(path.join(root, 'public/js/overlay.js'), 'utf8');
  assert.match(overlay, /scoreboardModule\.template === 'sportv' && window\.PlacarSportv/);
  assert.match(overlay, /template !== 'sportv' && window\.PlacarSportv\) window\.PlacarSportv\.hide\(\)/);
  assert.match(fs.readFileSync(path.join(root, 'public/js/scenes.js'), 'utf8'), /\['linha', 'geometrico', 'soma', 'sportv'\]\.includes/);
});

test('Modelo SporTV: cores da faixa — as do Banco (2 ou 3), senão principal + secundária, senão só a principal; preto fica preto', () => {
  const R = load();
  assert.deepEqual(plain(R.teamColors({ stripColors: ['#0D80BF', '#000000', '#ffffff', '#ff0000'] })), ['#0d80bf', '#000000', '#ffffff']);
  assert.deepEqual(plain(R.teamColors({ primary: '#000000', secondary: '#ffffff', stripColors: [] })), ['#000000', '#ffffff']);
  assert.deepEqual(plain(R.teamColors({ primary: '#c8102e', secondary: '' })), ['#c8102e']);
  assert.deepEqual(plain(R.teamColors({ primary: '#006437', secondary: '#006437' })), ['#006437'], 'secundária igual: uma cor');
  assert.deepEqual(plain(R.teamColors({}, 'away')), ['#1769d2']);
});
