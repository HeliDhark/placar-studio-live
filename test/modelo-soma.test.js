'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
function load() {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/overlay-soma.js'), 'utf8'), vm.createContext({ window, Math, JSON, Number, String, Object, Array, parseInt }));
  return window.PlacarSomaRules;
}
const plain = value => JSON.parse(JSON.stringify(value));

test('Modelo Soma: quadro do escudo no degradê da cor do time; time branco no degradê branco→cinza da arte', () => {
  const R = load();
  assert.match(R.teamGradient('#d81414', 'home'), /^linear-gradient\(180deg,#[0-9a-f]{6},#[0-9a-f]{6}\)$/);
  assert.equal(R.teamGradient('#ffffff', 'home'), 'linear-gradient(180deg,#f2f2f2,#9a9a9a)');
  assert.match(R.teamGradient('', 'away'), /^linear-gradient/, 'sem cor: a padrão do lado');
});

test('Modelo Soma: blocos encostados (uma peça só), aberto mais largo; GOL esticando até seis Os', () => {
  const R = load();
  const closed = plain(R.layout(false));
  const open = plain(R.layout(true));
  assert.equal(closed.width, 2 * (36 + 84 + 150 + 92));
  assert.ok(open.width > closed.width);
  assert.equal(R.goalLetters(0).join(''), 'GOL');
  assert.equal(R.goalLetters(1).join(''), 'GOOOOOOL');
  assert.equal(R.goalLetters(2).join(''), 'GOOOOOOL', 'não passa de seis Os');
});

test('Modelo Soma: servidor aceita o modelo, painel tem a opção e o overlay carrega o placar, o CSS e a fonte', () => {
  assert.match(fs.readFileSync(path.join(root, 'server.js'), 'utf8'), /const SCOREBOARD_TEMPLATES = \['tv', 'linha', 'geometrico', 'soma'\];/);
  assert.match(fs.readFileSync(path.join(root, 'public/control.html'), 'utf8'), /<option value="soma">Modelo Soma<\/option>/);
  const overlay = fs.readFileSync(path.join(root, 'public/overlay.html'), 'utf8');
  for (const piece of ['overlay-soma.js', 'overlay-soma.css', 'id="somaRoot"']) assert.ok(overlay.includes(piece), piece);
  assert.ok(fs.existsSync(path.join(root, 'public/fonts/cocogoose-pro-bold-trial.ttf')));
  assert.match(fs.readFileSync(path.join(root, 'public/css/overlay-soma.css'), 'utf8'), /unicode-range:U\+0030-003A/, 'números e dois-pontos da trial vêm da League Spartan');
});
