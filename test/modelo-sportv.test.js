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
  for (const font of ['sportv-poppins-bold.otf', 'sportv-cronometro.ttf', 'sportv-galeana-condensed-blackit.otf']) assert.ok(fs.existsSync(path.join(root, 'public/fonts', font)), font);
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

function loadGcs(Placar = {}) {
  const window = { Placar };
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/sportv-gcs.js'), 'utf8'), vm.createContext({ window, Math, JSON, Number, String, Object, Array }));
  return window.PlacarSportvGcRules;
}
const gcGame = { id: 'game_1', match: { competition: 'Copa do Brasil', period: 'HALF_TIME', scoreHome: 1, scoreAway: 1 }, teams: { home: { abbr: 'GRE', name: 'Grêmio' }, away: { abbr: 'CAM', name: 'Atlético-MG' } } };

test('GCs do SporTV: autor, gol contra, cartões, técnico; gol sem autor não abre GC', () => {
  const R = loadGcs();
  const [goal] = plain(R.fromEvent({ type: 'goal', data: { side: 'away', scorer: { number: 95, name: 'Carlos Vinícius' } } }, gcGame));
  assert.deepEqual([goal.kind, goal.key, goal.side, goal.name, goal.label], ['author', 'goal', 'away', '95 CARLOS VINÍCIUS', '']);
  assert.equal(R.fromEvent({ type: 'scorer', data: { side: 'home', name: 'Lyanco', ownGoal: true } }, gcGame)[0].label, 'GOL CONTRA');
  assert.deepEqual(plain(R.fromEvent({ type: 'goal', data: { side: 'home' } }, gcGame)), []);
  assert.deepEqual(plain(R.fromEvent({ type: 'var', data: { phase: 'check' } }, gcGame)), [], 'VAR fica para depois');
  const [yellow] = plain(R.fromEvent({ type: 'card', data: { side: 'home', type: 'secondYellow', number: '8', name: 'Noriega' } }, gcGame));
  assert.deepEqual([yellow.card, yellow.label, yellow.name], ['secondYellow', 'SEGUNDO AMARELO', '8 NORIEGA']);
  assert.equal(R.fromEvent({ type: 'card', data: { side: 'home', type: 'red', role: 'coach', number: '3', name: 'Renato' } }, gcGame)[0].name, 'RENATO');
  assert.equal(R.fromEvent({ type: 'card', data: { side: 'home', type: 'yellow' } }, gcGame)[0].name, 'GRÊMIO');
});

test('GCs do SporTV: substituição junta até cinco trocas, entra e depois sai; seis viram dois GCs', () => {
  const R = loadGcs();
  const pairs = n => Array.from({ length: n }, (_, i) => ({ inName: `E${i}`, inNumber: i + 1, outName: `S${i}` }));
  const [sub] = plain(R.fromEvent({ type: 'sub', data: { events: [{ side: 'away', pairs: pairs(2) }] } }, gcGame));
  assert.deepEqual([sub.team, sub.ins, sub.outs, sub.hold], ['ATLÉTICO-MG', ['1 E0', '2 E1'], ['S0', 'S1'], 7200]);
  assert.deepEqual(plain(R.fromEvent({ type: 'sub', data: { events: [{ side: 'home', pairs: pairs(6) }] } }, gcGame)).map(item => item.ins.length), [5, 1]);
  assert.equal(R.fromEvent({ type: 'sub', data: { events: [{ side: 'home', pairs: [{ inName: 'A' }] }] } }, gcGame)[0].hold, 3600);
});

test('GCs do SporTV: placar do intervalo sem autores; fim com os gols (anulado sai, autor depois, SofaScore manda) e pênaltis', () => {
  const R = loadGcs();
  const events = [
    { gameId: 'game_1', type: 'goal', minute: "10'", data: { side: 'home' } },
    { gameId: 'game_1', type: 'scorer', data: { side: 'home', number: '95', name: 'Carlos' } },
    { gameId: 'outro', type: 'goal', data: { side: 'home', scorer: { name: 'X' } } },
    { gameId: 'game_1', type: 'goal', minute: '30', data: { side: 'away', scorer: { name: 'Anulado' } } },
    { gameId: 'game_1', type: 'goalCancel', data: { side: 'away' } },
    { gameId: 'game_1', type: 'goal', minute: '45+2', data: { side: 'away', scorer: { name: 'Lyanco', ownGoal: true } } }
  ];
  const half = plain(R.resultView(gcGame, events));
  assert.deepEqual([half.title, half.rows, half.home.score], ['COPA DO BRASIL - INTERVALO', [], 1]);
  const ended = { ...gcGame, match: { ...gcGame.match, period: 'FINISHED' } };
  assert.deepEqual(plain(R.resultView(ended, events).rows), [["95 CARLOS 10'", "LYANCO (CONTRA) 45+2'"]]);
  const feed = { ...ended, sofascore: { goalList: [{ side: 'away', number: '14', name: 'Vitor Hugo', minute: '51' }] } };
  assert.deepEqual(plain(R.resultView(feed, events).rows), [['', "14 VITOR HUGO 51'"]]);
  assert.equal(loadGcs({ shootoutOutcome: () => ({ home: 4, away: 3 }) }).resultView(ended, []).title, 'FIM DE JOGO - PÊNALTIS 4 X 3');
});

test('GCs do SporTV: pedido do placar embaixo — antigo não toca ao abrir, fixo volta, automático no intervalo e no fim', () => {
  const R = loadGcs();
  assert.equal(R.resultStep(null, { id: 5, action: 'show' }, '').action, '');
  assert.equal(R.resultStep(null, { id: 5, action: 'show', fixed: true }, '').action, 'show');
  assert.equal(R.resultStep(5, { id: 5, action: 'show' }, '').action, '');
  assert.deepEqual([R.resultStep(5, { id: 6, action: 'show', seconds: 20 }, '').action, R.resultStep(5, { id: 6, action: 'hide' }, '').action], ['show', 'hide']);
  assert.equal(R.resultStep(5, { id: 5 }, 'HALF_TIME').action, 'show');
  assert.equal(R.resultStep(5, { id: 5 }, 'SECOND_HALF').action, '');
});

test('GCs do SporTV: ligados no overlay, na mesma fila da estatística', () => {
  const page = fs.readFileSync(path.join(root, 'public/overlay.html'), 'utf8');
  for (const piece of ['js/sportv-gcs.js', 'id="sportvGcRoot"']) assert.ok(page.includes(piece), piece);
  const overlay = fs.readFileSync(path.join(root, 'public/js/overlay.js'), 'utf8');
  for (const piece of ['sportvGcRules.fromEvent(event, game)', 'sportvGcs.stat(', 'sportvGcs.resultBusy()']) assert.ok(overlay.includes(piece), piece);
  const css = fs.readFileSync(path.join(root, 'public/css/overlay-sportv.css'), 'utf8');
  (css.match(/fonts\/[\w.-]+/g) || []).forEach(font => assert.ok(fs.existsSync(path.join(root, 'public', font)), font));
});
