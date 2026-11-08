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

function loadWith(extra) {
  const window = { ...extra };
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/overlay-soma.js'), 'utf8'), vm.createContext({ window, Math, JSON, Number, String, Object, Array, parseInt, Date }));
  return window.PlacarSomaRules;
}

test('Modelo Soma: aba do relógio muda conforme o momento do jogo', () => {
  const R = loadWith({});
  const game = match => ({ match });
  assert.deepEqual(plain(R.somaState(game({ period: 'SECOND_HALF' }), { text: '2T 47:00', added: '+3' })), { tone: 'blue', text: '2T 47:00', added: '+3', empty: false, shoot: null });
  assert.equal(R.somaState(game({ period: 'SECOND_HALF' }), { text: '92:00', added: '' }).text, '92:00', 'relógio corrido: só o tempo');
  const extra = R.somaState(game({ period: 'EXTRA_FIRST' }), { text: '1P 03:12', added: '+1' });
  assert.equal(extra.tone, 'black'); assert.equal(extra.added, '+1');
  assert.equal(R.somaState(game({ period: 'HALF_TIME' }), { text: 'INTERVALO' }).tone, 'white');
  assert.deepEqual([R.somaState(game({ period: 'FINISHED' }), { text: 'FINAL' }).text, R.somaState(game({ period: 'FINISHED' }), { text: 'PÊN. 4 × 3' }).text], ['FIM DE JOGO', 'FIM · PÊN. 4 × 3']);
  const halt = R.somaState(game({ period: 'SECOND_HALF', halt: 'PARALISADO' }), { text: 'PARALISADO', added: '' });
  assert.equal(halt.tone, 'red'); assert.equal(halt.text, 'PARALISADO');
  const pre = R.somaState(game({ period: 'PRE_GAME' }), {});
  assert.equal(pre.empty, true); assert.equal(pre.text, 'PRÉ-JOGO', 'sem hora: PRÉ-JOGO');
});

test('Modelo Soma: pré-jogo com a hora do início (hoje, amanhã ou a data)', () => {
  const now = new Date(2026, 10, 8, 10, 0).getTime();
  const R = loadWith({ PlacarGeoCountdownRules: { kickoffAt: match => match.at } });
  assert.equal(R.somaState({ match: { period: 'PRE_GAME', at: new Date(2026, 10, 8, 16, 0).getTime() } }, {}, now).text, 'HOJE · 16:00');
  assert.equal(R.somaState({ match: { period: 'WARMUP', at: new Date(2026, 10, 9, 9, 5).getTime() } }, {}, now).text, 'AMANHÃ · 09:05');
  assert.equal(R.somaState({ match: { period: 'PRE_GAME', at: new Date(2026, 10, 12, 21, 30).getTime() } }, {}, now).text, '12/11 · 21:30');
});

test('Modelo Soma: pênaltis com as cobranças de cada lado e o placar da disputa', () => {
  const R = loadWith({});
  const state = R.somaState({ match: { period: 'PENALTIES' }, penalties: { activeRoundId: 'r1', rounds: [{ id: 'r1', home: [true, true, false, true], away: [true, false, true] }] } }, {});
  assert.deepEqual(plain(state.shoot), { home: ['hit', 'hit', 'miss', 'hit', null], away: ['hit', 'miss', 'hit', null, null], homeTotal: 3, awayTotal: 2, text: 'PÊN. 3 × 2' });
  assert.equal(R.somaState({ match: { period: 'PENALTY_WAIT' } }, {}).shoot.text, 'PÊN. 0 × 0');
});

test('Modelo Soma: expulsões são marquinhas na faixa azul (não cobrem o filete branco)', () => {
  const css = fs.readFileSync(path.join(root, 'public/css/overlay-soma.css'), 'utf8');
  assert.match(css, /\.soma-reds\{top:116px;height:10px/);
  assert.match(css, /\.soma-red\{display:block;width:26px;height:10px/);
});
