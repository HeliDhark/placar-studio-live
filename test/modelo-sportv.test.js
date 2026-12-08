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
  const view = (clock, period) => plain(R.clockView(clock, period));
  assert.deepEqual(view({ text: '1T 20:53', added: '' }, 'FIRST_HALF'), { text: '1º 20:53', phase: '1º', extra: '', time: '20:53', added: '', word: false });
  assert.equal(view({ text: '2T 47:12', added: '+4' }, 'SECOND_HALF').added, '+4');
  assert.equal(view({ text: '10:20' }, 'FIRST_HALF').text, '1º 10:20', 'relógio corrido também mostra a fase');
  assert.equal(view({ text: '92:00', added: '+6' }, 'SECOND_HALF').text, '2º 92:00');
  assert.deepEqual([view({ text: '1P 03:00' }, 'EXTRA_FIRST').text, view({ text: '112:30', added: '+1' }, 'EXTRA_SECOND').text], ['1ºP 03:00', '2ºP 112:30']);
  assert.equal(view({ text: '112:30', added: '+1' }, 'EXTRA_SECOND').added, '+1');
  assert.deepEqual([view({ text: 'INTERVALO' }, 'HALF_TIME').text, view({ text: 'INTERVALO' }).word, view({ text: 'FINAL' }).text, view({ text: 'PÊN. 4 × 3' }).text], ['INTERVALO', true, 'FIM DE JOGO', 'PÊN 4 × 3']);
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
  const [yellow] = plain(R.fromEvent({ type: 'card', data: { side: 'home', type: 'secondYellow', number: '8', name: 'Noriega' } }, gcGame));
  assert.deepEqual([yellow.card, yellow.label, yellow.name], ['secondYellow', 'SEGUNDO AMARELO', '8 NORIEGA']);
  assert.equal(R.fromEvent({ type: 'card', data: { side: 'home', type: 'red', role: 'coach', number: '3', name: 'Renato' } }, gcGame)[0].name, 'RENATO');
  assert.equal(R.fromEvent({ type: 'card', data: { side: 'home', type: 'yellow' } }, gcGame)[0].name, 'GRÊMIO');
});

test('GCs do SporTV: substituição junta até cinco trocas, entra e depois sai; seis viram dois GCs', () => {
  const R = loadGcs();
  const pairs = n => Array.from({ length: n }, (_, i) => ({ inName: `E${i}`, inNumber: i + 1, outName: `S${i}` }));
  const list = { subStyle: 'list' };
  const [sub] = plain(R.fromEvent({ type: 'sub', data: { events: [{ side: 'away', pairs: pairs(2) }] } }, gcGame, list));
  assert.deepEqual([sub.team, sub.ins, sub.outs, sub.hold], ['ATLÉTICO-MG', ['1 E0', '2 E1'], ['S0', 'S1'], 4670]);
  assert.deepEqual(plain(R.fromEvent({ type: 'sub', data: { events: [{ side: 'home', pairs: pairs(6) }] } }, gcGame, list)).map(item => item.ins.length), [5, 1]);
  assert.equal(R.fromEvent({ type: 'sub', data: { events: [{ side: 'home', pairs: [{ inName: 'A' }] }] } }, gcGame, list)[0].hold, 3300);
});

test('GCs do SporTV: substituição de 2026 é uma caixa por troca (sai e entra)', () => {
  const R = loadGcs();
  const items = plain(R.fromEvent({ type: 'sub', data: { events: [{ side: 'home', pairs: [{ inName: 'Román Gómez', inNumber: '31', outName: 'Marcos Victor', outNumber: '44' }, { inName: 'B', outName: 'C' }] }] } }, gcGame, { subStyle: 'pairs' }));
  assert.deepEqual(items.map(item => [item.kind, item.inName, item.outName]), [['swap', '31 ROMÁN GÓMEZ', '44 MARCOS VICTOR'], ['swap', 'B', 'C']]);
  // Automático (padrão), como no ar: uma troca = caixa; duas ou mais juntas = lista (01/12, 21-37-15, 50:13).
  const one = plain(R.fromEvent({ type: 'sub', data: { events: [{ side: 'home', pairs: [{ inName: 'Román Gómez', outName: 'Marcos Victor' }] }] } }, gcGame));
  assert.deepEqual(one.map(item => item.kind), ['swap']);
  const two = plain(R.fromEvent({ type: 'sub', data: { events: [{ side: 'home', pairs: [{ inName: 'Román Gómez', outName: 'Marcos Victor' }, { inName: 'B', outName: 'C' }] }] } }, gcGame));
  assert.deepEqual(two.map(item => [item.kind, item.outs, item.hold]), [['sub', ['MARCOS VICTOR', 'C'], 4670]]);
  // Troca só com quem entra: cai na lista antiga.
  assert.equal(R.fromEvent({ type: 'sub', data: { events: [{ side: 'home', pairs: [{ inName: 'A' }] }] } }, gcGame)[0].kind, 'sub');
});

test('GCs do SporTV: placar do intervalo e do fim com os gols por tempo (anulado sai, autor depois, SofaScore manda) e pênaltis', () => {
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
  // Intervalo: os gols do 1º tempo; o 45+2 vira 47' e o mais recente fica em cima.
  assert.deepEqual([half.title, half.sections.map(s => [s.tag, s.rows.map(r => [r.side, r.name, r.minute])]), half.home.score],
    ['COPA DO BRASIL - INTERVALO', [['1T', [['away', 'Lyanco (contra)', "47'"], ['home', '95 Carlos', "10'"]]]], 1]);
  const ended = { ...gcGame, match: { ...gcGame.match, period: 'FINISHED' } };
  assert.equal(R.resultView(ended, events).title, 'ENCERRADO');
  // SofaScore: 2º tempo em cima do 1º; prorrogação ganha 1P e 2P.
  const feed = { ...ended, sofascore: { goalList: [{ side: 'away', number: '14', name: 'Vitor Hugo', minute: '51' }, { side: 'home', number: '9', name: 'Pedro', minute: '45+2' }, { side: 'home', number: '7', name: 'Luiz', minute: '98' }, { side: 'away', number: '11', name: 'Ana', minute: '118' }] } };
  assert.deepEqual(plain(R.resultView(feed, events).sections).map(s => [s.tag, s.rows.map(r => r.minute)]), [['2P', ["118'"]], ['1P', ["98'"]], ['2T', ["51'"]], ['1T', ["47'"]]]);
  // O tempo do lance decide: 47' com o jogo no 2º tempo fica no 2T.
  const second = [{ gameId: 'game_1', type: 'goal', minute: "47'", period: 'SECOND_HALF', data: { side: 'home', scorer: { name: 'B' } } }];
  assert.equal(plain(R.resultView(ended, second).sections)[0].tag, '2T');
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
  for (const piece of ['sportvGcRules.fromEvent(event, game, ', 'sportvGcs.stat(', 'sportvGcs.resultBusy()']) assert.ok(overlay.includes(piece), piece);
  const css = fs.readFileSync(path.join(root, 'public/css/overlay-sportv.css'), 'utf8');
  (css.match(/fonts\/[\w.-]+/g) || []).forEach(font => assert.ok(fs.existsSync(path.join(root, 'public', font)), font));
});

function loadLineup() {
  const window = {};
  const context = vm.createContext({ window, Math, JSON, Number, String, Object, Array, Date, parseInt, parseFloat, RegExp, encodeURIComponent });
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/common.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/sportv-lineup.js'), 'utf8'), context);
  return window.PlacarSportvLineupRules;
}
const lineupGame = extra => ({ teams: { away: { name: 'Flamengo', abbr: 'FLA' } }, lineups: { away: { formation: '4-3-3', coach: 'Leonardo Jardim', starters: Array.from({ length: 11 }, (_, i) => ({ number: i + 1, name: i === 4 ? 'Maximiliano Nome Bem Comprido' : `Jogador ${i}`, position: i ? 'MF' : 'GK', captain: i === 3 })), bench: [{ number: 12, name: 'Reserva' }, { name: ' ' }], ...extra } } });

test('Escalação do SporTV: retrato do time (linhas, capitão, nome curto só quando não cabe, reservas com nome)', () => {
  const R = loadLineup();
  const snap = plain(R.sportvLineupSnapshot(lineupGame(), 'away'));
  assert.deepEqual([snap.name, snap.formation, snap.coach, snap.lines.map(line => line.length), snap.bench.length], ['FLAMENGO', '4-3-3', 'LEONARDO JARDIM', [1, 4, 3, 3], 1]);
  assert.equal(snap.lines[1][2].captain, true);
  assert.deepEqual([snap.lines[1][3].card, snap.lines[1][3].list, snap.lines[0][0].card], ['COMPRIDO', 'COMPRIDO', 'JOGADOR 0']);
  assert.equal(R.sportvLineupSnapshot(lineupGame({ starters: [] }), 'away'), null);
  assert.deepEqual([plain(R.sportvLineupSnapshot(lineupGame(), 'away', { showBench: false, showCoach: false })).bench, R.sportvLineupSnapshot(lineupGame(), 'away', { showCoach: false }).coach], [[], '']);
});

test('Escalação do SporTV: telas na ordem, com e sem linhas, sem reservas e dois times', () => {
  const R = loadLineup();
  const snap = R.sportvLineupSnapshot(lineupGame(), 'away');
  assert.deepEqual(plain(R.lineupSteps([snap], 'sequence')).map(step => step.kind), ['line', 'line', 'line', 'line', 'field', 'lists']);
  assert.deepEqual(plain(R.lineupSteps([snap, { ...snap, bench: [] }], 'board')), [{ team: 0, kind: 'field' }, { team: 0, kind: 'lists' }, { team: 1, kind: 'field' }]);
});

test('Escalação do SporTV: cartões, campo e listas cabem na tela em qualquer esquema', () => {
  const R = loadLineup();
  for (let count = 1; count <= 7; count += 1) {
    const row = R.cardRow(count);
    assert.equal(row.xs.length, count);
    assert.ok(row.xs[0] - 154 * row.scale >= 166 && row.xs[count - 1] + 154 * row.scale <= 1754, `linha de ${count}`);
    if (count > 1) assert.ok(row.xs[1] - row.xs[0] >= 308 * row.scale, `sem encostar: ${count}`);
  }
  assert.equal(R.cardRow(4).xs[0], 361.5, 'passo do ar: 399');
  [[1, 4, 3, 3], [1, 5, 3, 2], [1, 4, 2, 3, 1], [1, 3, 1, 4, 2], [1, 4]].forEach(sizes => {
    R.fieldSpots(sizes.map(size => Array(size).fill({}))).flat().forEach(spot => assert.ok(spot.x >= 0 && spot.x + 122 <= 643 && spot.y >= 0 && spot.y + 130 <= 886, sizes.join('-')));
  });
  assert.deepEqual(plain(R.listRow(11, 256)), { step: 69, height: 64 });
  [12, 15, 23].forEach(count => { const row = R.listRow(count, 128); assert.ok(128 + count * row.step <= 1016.01, String(count)); });
});

test('Escalação do SporTV: ligada no módulo da cena; placar e GCs esperam', () => {
  const page = fs.readFileSync(path.join(root, 'public/overlay.html'), 'utf8');
  for (const piece of ['js/sportv-lineup.js', 'id="sportvLineupRoot"']) assert.ok(page.includes(piece), piece);
  const overlay = fs.readFileSync(path.join(root, 'public/js/overlay.js'), 'utf8');
  assert.match(overlay, /PlacarSportvLineup\.update\(module \|\| \{\}, game, Boolean\(scoreboardModule && scoreboardModule\.template === 'sportv'\)/);
  assert.equal((overlay.match(/!sportvLineupBusy\(\)/g) || []).length, 2);
});

test('Abertura do SporTV (medida no vídeo): linha → ciano → bloco da cor → siglas e números → relógio', () => {
  const R = load();
  const at = t => plain(R.entryAt(t));
  assert.equal(at(-1).line, null);
  assert.ok(at(25).line && !at(25).cyan && !at(25).block, 'só a linha');
  assert.ok(at(175).cyan.x1 === 157 && at(175).cyan.x0 === 33, 'ciano quase na linha toda');
  assert.ok(at(259).block.x1 === at(259).cyan.x0, 'o bloco empurra o ciano');
  assert.deepEqual([at(675).text, at(700).text, at(840).digit, at(842).digit], [false, true, false, true]);
  assert.ok(Math.abs(at(960).block.x1 - 12) < 0.01 && at(960).navy === 1, 'bloco recolhido na faixa de cor');
  assert.deepEqual([at(1100).clockAlpha, at(1200).clockAlpha, at(1200).sig, at(1600).sig, at(1600).clockX, at(1600).extras], [0, 1, 79, 91, 0, 1]);
  assert.deepEqual([at(1600).line, at(1600).cyan, at(1600).stack], [null, null, 1]);
  for (let t = 0; t <= 1600; t += 10) { const e = at(t); if (e.block) assert.ok(e.block.x1 >= e.block.x0 && e.half >= 0 && e.half <= 42.5, String(t)); }
});

test('Nomes e saída do SporTV: abre de 91 a 303 com fusão; a saída volta pela entrada, até no meio dela', () => {
  const R = load();
  assert.deepEqual(plain(R.openAt(0)), { width: 91, abbr: 1, name: 0 });
  assert.deepEqual(plain(R.openAt(R.OPEN_MS)), { width: 303, abbr: 0, name: 1 });
  assert.equal(R.leaveAt(0, 1600).entry, 1235);
  assert.ok(!R.leaveAt(1000, 1600).done && R.leaveAt(1300, 1600).done);
  assert.ok(R.leaveAt(700, 400).done, 'saiu antes de terminar de entrar: volta só do ponto em que estava');
  assert.equal(R.blockColor(['#1a78c2', '#000000']), '#000000');
  assert.equal(R.blockColor([]), '#130b44');
});

test('Gol do SporTV: as faixas ficam por cima das siglas (as linhas têm a própria pilha)', () => {
  const css = fs.readFileSync(path.join(root, 'public/css/overlay-sportv.css'), 'utf8');
  assert.match(css, /\.sptv-rows\{[^}]*isolation:isolate;z-index:1\}/);
  assert.match(css, /\.sptv-goal-row\{[^}]*z-index:3\}/);
  assert.match(css, /\.sptv-gol\{[^}]*z-index:3/);
});

test('Gol do SporTV (medido no vídeo): escudo, roxo, linha estica, azul sobe, onda, número troca e tudo recolhe', () => {
  const R = load();
  const at = t => plain(R.goalAt(t));
  assert.deepEqual([at(50).purple, at(50).blue, at(50).sig], [0, 0, 91], 'primeiro só o escudo');
  assert.ok(at(50).crest > 0 && at(120).purple > 100 && at(120).blue === 0, 'depois o roxo');
  assert.deepEqual([at(600).sig, at(600).purple, at(600).blue, at(600).crest], [244, 308, 41, 38]);
  assert.deepEqual([at(400).oldNum, at(600).oldNum, at(600).newNum, at(900).newNum], [0, null, null, 0], 'sai, vazio, entra');
  assert.deepEqual([at(R.GOAL_MS).sig, at(R.GOAL_MS).purple, at(R.GOAL_MS).blue, at(R.GOAL_MS).crest], [91, 0, 0, 0], 'volta inteiro');
  assert.deepEqual([R.waveAt(5, 5), R.waveAt(0, 8)], [1, 0]);
  assert.ok(at(150).spread < 0.7 && at(600).spread === 1, 'as letras nascem apertadas');
  for (let i = 0; i < 15; i += 1) assert.equal(R.waveAt(i, at(700).wave) < 0.1, true, 'a onda passou: ' + i);
});

function loadIntro() {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/sportv-intro.js'), 'utf8'), vm.createContext({ window, Math, JSON, Number, String, Object, Array }));
  return window.PlacarSportvIntroRules;
}
test('Pré-jogo do SporTV: título, times, linha de baixo e logos', () => {
  const R = loadIntro();
  const game = { match: { competition: 'Copa do Brasil', round: 'Semifinal (ida)' }, teams: { home: { name: 'Grêmio', crest: '/g.png' }, away: { abbr: 'CAM' } } };
  const view = plain(R.introView(game, {}));
  assert.deepEqual([view.title, view.home, view.away.name, view.line, view.logos], ['COPA DO BRASIL - SEMIFINAL (IDA)', { name: 'GRÊMIO', crest: '/g.png' }, 'CAM', 'AGORA', ['sportv', 'premiere']]);
  assert.deepEqual([R.introView({}, { line: '', logos: 'none' }).line, plain(R.introView({}, { logos: 'none' }).logos), R.introView({}, {}).title], ['', [], '']);
});
test('Pré-jogo do SporTV: movimento medido (quadro → barra → nomes → AGORA → título; saída em 0,3 s)', () => {
  const R = loadIntro();
  assert.ok(R.introAt(100).cyan > R.introAt(100).violet && R.introAt(100).bar === 0);
  assert.ok(R.introAt(1000).bar > 0 && R.introAt(1000).names === 0);
  assert.deepEqual([R.introAt(R.ENTER_MS).bar, R.introAt(R.ENTER_MS).names, R.introAt(R.ENTER_MS).now, R.introAt(R.ENTER_MS).boxH], [451, 1, 0, 0]);
  assert.deepEqual([R.outAt(0).alpha, R.outAt(R.OUT_MS).alpha, R.outAt(R.OUT_MS).done], [1, 0, true]);
});
test('Pré-jogo do SporTV: pedido antigo não toca, fixo volta, ocupado espera sem perder o pedido', () => {
  const R = loadIntro();
  assert.equal(R.introStep(null, { id: 5, action: 'show' }, false).action, '');
  assert.deepEqual(plain(R.introStep(null, { id: 5, action: 'show', fixed: true }, false)), { memory: 5, action: 'show', still: true });
  assert.deepEqual(plain(R.introStep(5, { id: 6, action: 'show' }, true)), { memory: 5, action: '', still: false });
  assert.equal(R.introStep(5, { id: 6, action: 'show' }, false).action, 'show');
  assert.equal(R.introStep(5, { id: 6, action: 'hide' }, true).action, 'hide');
  const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  assert.match(server, /value\.visual\.sportvIntro = \{/);
  const overlay = fs.readFileSync(path.join(root, 'public/js/overlay.js'), 'utf8');
  assert.equal((overlay.match(/!sportvIntroBusy\(\)/g) || []).length, 2);
  for (const file of ['assets/sportv-logo.png', 'assets/sportv-premiere.png']) assert.ok(fs.existsSync(path.join(root, 'public', file)), file);
});

test('Autor do gol do SporTV (medido no vídeo): violeta → ciano → azul → escudo → achata → estica → nome; sai em 0,2 s', () => {
  const R = loadGcs();
  const at = t => plain(R.gcAt(t));
  assert.ok(at(50).violet > at(50).cyan && at(50).navy === 95, 'primeiro o violeta, depois o ciano');
  assert.ok(at(300).navy < at(300).cyan && at(300).cyan < at(300).violet);
  assert.deepEqual([at(960).violet, at(960).cyan, at(960).navy], [224, 224, 224]);
  assert.ok(at(1060).bottom - at(1060).top < 75 && at(1060).right < 260, 'quadro achatado antes de esticar');
  assert.deepEqual([at(1900).right, at(1900).top, at(1900).bottom, at(1900).textX, at(1900).crestPad], [571, 920, 1004, 0, 0]);
  assert.deepEqual([R.gcOut(0).alpha, R.gcOut(190).alpha, R.AUTHOR_END], [1, 0, 4125]);
});

test('escalação do SporTV: movimentos medidos no vídeo (entrada, troca de linha, virada para o campo e listas)', () => {
  const R = loadLineup();
  // Entrada: só a barra, depois o painel abre até o lugar e o cabeçalho encosta em y 117.
  assert.equal(R.entryAt(200).panel.on, false);
  const entry = R.entryAt(1200);
  assert.deepEqual([entry.bar.alpha, entry.panel.top, entry.panel.height, entry.header.top, entry.header.height, entry.card, entry.world], [0, 258, 499, 117, 107, 1, 0]);
  // Troca: o goleiro sai inteiro; das outras linhas as cartas encolhem e somem antes de as novas nascerem.
  assert.deepEqual(plain(R.changeAt(120, 1, 4).out), { scale: 1, alpha: 1 });
  assert.equal(R.changeAt(140, 2, 4).out.alpha, 0);
  assert.equal(R.changeAt(140, 2, 4).in.alpha, 0);
  for (let line = 1; line < 4; line += 1) {
    const end = R.changeAt(2000, line, 4);
    assert.deepEqual([end.y, end.in.scale, end.in.alpha], [R.worldAt(line, 4), 1, 1]);
    assert.equal(R.changeAt(0, line, 4).y, R.worldAt(line - 1, 4));
  }
  // Virada: começa do tamanho do painel das linhas e para em 390,125 com a tarja em y 77.
  const from = R.fieldAt(0);
  assert.deepEqual([from.x, from.w, from.top, from.bottom], [166, 1588, 258, 757]);
  const to = R.fieldAt(5000);
  assert.deepEqual([to.x, to.w, to.top, to.bottom, to.stripTop, to.stripHeight], [390, 643, 125, 1011, 77, 39]);
  // Lista: a última linha sai depois e todas param no lugar.
  const delay = { skip: 3, step: 13 };
  assert.ok(R.rowShift(60, 10, delay, 300) < R.rowShift(60, 1, delay, 300));
  assert.equal(R.rowShift(2000, 10, delay, 853), 0);
});

test('Tabela do SporTV: telas de 10, título da rodada, cores da posição, times do jogo só ao vivo', () => {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/sportv-table.js'), 'utf8'), vm.createContext({ window, Math, JSON, Number, String, Object, Array, Set, parseInt, RegExp }));
  const R = window.PlacarSportvTableRules;
  const zones = [['Libertadores', '#3217ba'], ['Pré-Libertadores', '#1cbd8f'], ['Sul-Americana', '#0c70b3'], ['Rebaixamento', '#b6001b'], ['Outra', '#000033']].map(([name, color]) => ({ name, color }));
  assert.deepEqual(zones.slice(0, 4).map(zone => R.zoneColor(zone.color, zones)), ['#16f516', '#1fe9fa', '#fff500', '#f5183f']);
  assert.equal(R.zoneColor('', zones), '#ffffff');
  assert.notEqual(R.zoneColor('#000033', zones), '#000033', 'zona escura clareia');
  const row = i => ({ position: i + 1, teamId: `t${i}`, name: `Time ${i}`, p: 30, j: 37 - (i % 2), w: 9, sg: -3, gf: 20, color: i ? '' : '#3217ba', delta: i === 1 ? -2 : 0 });
  const base = { kind: 'full', title: 'BRASILEIRO', pageTitles: ['BRASILEIRO'], zones, pages: [Array.from({ length: 20 }, (_, i) => row(i))] };
  const game = { teams: { home: { catalogTeamId: 't1' }, away: {} } };
  const snap = plain(R.sportvTableSnapshot(base, game));
  assert.deepEqual(snap.pages.map(page => [page.title, page.rows.length]), [['BRASILEIRO - 37ª RODADA', 10], ['BRASILEIRO - 37ª RODADA', 10]]);
  assert.deepEqual([snap.pages[0].rows[1].playing, snap.pages[0].rows[1].delta, snap.pages[0].rows[1].stats], [false, 0, [36, 9, -3, 20]]);
  const live = plain(R.sportvTableSnapshot(base, game, true));
  assert.deepEqual([live.pages[0].title, live.pages[0].rows[1].playing, live.pages[0].rows[1].delta], ['BRASILEIRO - AO VIVO', true, -1]);
  assert.deepEqual([R.titleOf('COPA · GRUPO B · AO VIVO', 2, true), R.titleOf('COPA · GRUPO B', 2, false), R.titleOf('LIGA', 0, false)], ['COPA - GRUPO B - AO VIVO', 'COPA - GRUPO B', 'LIGA']);
  assert.deepEqual(plain(R.split(Array.from({ length: 18 }))).map(part => part.length), [9, 9]);
  assert.equal(R.sportvTableSnapshot({ pages: [] }, game), null);
  // Pedido: primeira leitura só anota (fixa volta parada); bloqueado é gasto; retirar sempre vale.
  const ask = (id, action, fixed) => ({ id, action, fixed });
  assert.deepEqual([R.tableStep(null, ask(5, 'show', false), false).action, R.tableStep(null, ask(5, 'show', true), false).action, R.tableStep(5, ask(6, 'show'), true).action, R.tableStep(5, ask(6, 'show'), false).action, R.tableStep(6, ask(7, 'hide'), true).action, R.tableStep(7, ask(7, 'show'), false).action], ['', 'still', '', 'show', 'hide', '']);
  // Movimentos medidos: abre de um risco, fecha num risco e para no lugar com qualquer número de linhas.
  for (const count of [1, 4, 10]) {
    const done = R.enterAt(R.ENTER_MS, count);
    assert.deepEqual([done.top, done.bottom, done.moved.every(move => Math.abs(move) < 1e-9)], [0, 1, true], String(count));
    assert.ok(R.enterAt(0, count).bottom - R.enterAt(0, count).top < 0.01);
    assert.equal(R.leaveAtShape(R.OUT_MS, count).bottom, R.leaveAtShape(R.OUT_MS, count).top);
  }
  assert.ok(R.enterAt(250, 10).moved[0] > R.enterAt(250, 10).moved[9], 'a primeira linha é a que mais anda');
  assert.deepEqual([R.titleRoll(0), R.titleRoll(R.SWAP_MS), R.titleRoll(55) < 0, R.titleRoll(150) > 0], [0, 0, true, true]);
});

test('Tabela do SporTV: ligada no overlay; placar espera; páginas pelo painel', () => {
  const page = fs.readFileSync(path.join(root, 'public/overlay.html'), 'utf8');
  for (const piece of ['js/sportv-table.js', 'id="sportvTableRoot"']) assert.ok(page.includes(piece), piece);
  const overlay = fs.readFileSync(path.join(root, 'public/js/overlay.js'), 'utf8');
  assert.equal((overlay.match(/!sportvTableBusy\(\) && !sportvRoundBusy\(\) && !sportvScreenBusy\(\)/g) || []).length, 2);
  assert.ok(overlay.includes('window.PlacarSportvTable, window.PlacarSportvRound, window.PlacarSportvScreens, window.PlacarSomaArt].find('));
});

test('Jogos da rodada do SporTV: ordem do dia, dia em palavras, placar só de quem começou, logos só no jogo da transmissão', () => {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/sportv-round.js'), 'utf8'), vm.createContext({ window, Math, JSON, Number, String, Object, Array, Date, RegExp, Infinity }));
  const R = window.PlacarSportvRoundRules;
  const now = new Date(2026, 10, 27, 12).getTime();
  const at = (day, hour = 21) => Math.floor(new Date(2026, 10, day, hour).getTime() / 1000);
  assert.deepEqual([26, 27, 28, 29, 24, 30].map(day => R.dayLabel(at(day), now)).concat(R.dayLabel(Math.floor(new Date(2026, 11, 20).getTime() / 1000), now), R.dayLabel(0, now)), ['ONTEM', 'HOJE', 'AMANHÃ', 'DOMINGO', 'TERÇA-FEIRA', 'SEGUNDA-FEIRA', '20/12', '']);
  const catalog = { competitions: [{ id: 'c', name: 'Campeonato Brasileiro' }], teams: [{ id: 'f', name: 'Fluminense', city: 'Rio de Janeiro', crest: 'x' }, { id: 'z', name: 'Cruzeiro' }] };
  const games = [{ homeId: 'f', awayId: 'z', status: 'pending', startAt: at(28) }, { homeName: 'Chapecoense', awayName: 'Palmeiras', status: 'finished', homeScore: 3, awayScore: 0, startAt: at(24) }, { homeName: 'A', awayName: 'B', status: 'live', homeScore: 1, startAt: at(27, 11) }, { homeName: 'C', awayName: 'D', status: 'pending' }];
  const view = plain(R.sportvRoundView(catalog, { c: { feed: { round: 37, games } } }, 'c', { teams: { home: { catalogTeamId: 'f' }, away: { catalogTeamId: 'z' } }, match: { stadium: 'Maracanã' } }, now, ['s', 'p']));
  assert.deepEqual([view.title, view.round, view.cards.map(card => card.home.name)], ['BRASILEIRÃO', '37ª RODADA', ['CHAPECOENSE', 'A', 'FLUMINENSE', 'C']]);
  assert.deepEqual(view.cards.map(card => [card.when, card.hour, card.score, card.logos.length]), [['TERÇA-FEIRA', '', [3, 0], 0], ['AGORA', '', [1, 0], 0], ['AMANHÃ', '21:00', null, 2], ['', '', null, 0]]);
  assert.deepEqual(view.cards[2].place, ['MARACANÃ', 'RIO DE JANEIRO']);
  assert.equal(R.sportvRoundView(catalog, {}, 'c', null, now), null);
  // Troca: começa e termina parada; o que estava à esquerda some e o próximo nasce à direita.
  const slots = list => plain(list).map(card => [card.index, Math.round(card.slot * 1000) / 1000]).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(slots(R.changeAt(0, 1, 2, 5)), [[0, -1], [1, 0], [2, 1]].map(([i, s]) => [i, s === 0 ? -0 + 0 : s]));
  assert.deepEqual(slots(R.changeAt(5000, 1, 2, 5)), slots(R.restAt(2, 5)));
  assert.deepEqual(slots(R.changeAt(5000, 2, 1, 5)), slots(R.restAt(1, 5)));
});

test('Som da troca do SporTV: só na cena que toca trilhas; jogos da rodada e escalação chamam', () => {
  const page = fs.readFileSync(path.join(root, 'public/overlay.html'), 'utf8');
  for (const piece of ['js/sportv-sound.js', 'js/sportv-round.js', 'id="sportvRoundRoot"']) assert.ok(page.includes(piece), piece);
  assert.ok(fs.existsSync(path.join(root, 'public/assets/sportv-troca.wav')));
  const window = {};
  const played = [];
  class Audio { constructor(src) { this.src = src; } play() { played.push([this.src, this.volume]); return Promise.resolve(); } }
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/sportv-sound.js'), 'utf8'), vm.createContext({ window, Audio, Number, Math, Boolean }));
  assert.equal(window.PlacarSportvSound.play(), false);
  window.PlacarSportvSound.set(true, 0.5);
  window.PlacarSportvSound.play();
  assert.deepEqual(played, [['assets/sportv-troca.wav', 0.5]]);
  for (const file of ['sportv-round.js', 'sportv-lineup.js']) assert.ok(fs.readFileSync(path.join(root, 'public/js', file), 'utf8').includes('PlacarSportvSound.play('), file);
});

test('Faixas e nomes do SporTV: cada pedido do painel vira a sua peça', () => {
  const window = {};
  const context = vm.createContext({ window, Math, JSON, Number, String, Object, Array, Set, Date, parseInt, parseFloat, RegExp, encodeURIComponent });
  for (const file of ['common', 'tv-texts', 'tv-officials', 'tv-lineup-bar', 'sportv-texts']) vm.runInContext(fs.readFileSync(path.join(root, `public/js/${file}.js`), 'utf8'), context);
  const R = window.PlacarSportvTextRules;
  const game = { teams: { home: { name: 'Fluminense', abbr: 'FLU', crest: 'f.png', catalogTeamId: 'f' }, away: { name: 'Cruzeiro', abbr: 'CRU', crest: 'c.png' } }, match: { competition: 'Campeonato Brasileiro', round: '37ª rodada', scoreHome: 1, scoreAway: 2, stadium: 'Maracanã', city: 'Rio de Janeiro', weather: '19º chuva', officials: { referee: 'Juiz', assistant1: 'Um', var: 'Vídeo' } } };
  assert.deepEqual(plain(R.slots(['auto'])), [0]);
  assert.deepEqual(plain(R.slots(['auto', 'auto'])), [-560, 560]);
  assert.deepEqual(plain(R.slots(['right', 'auto', 'auto'])), [560, -560, 0]);
  assert.deepEqual(plain(R.nameView({ name: 'Ricardo Lay', line: 'Rio' }, game)), { kind: 'reporter', people: [{ name: 'RICARDO LAY', line: 'RIO', x: 0 }] });
  assert.deepEqual(plain(R.nameView({ name: 'Luiz', line: 'Beira-Rio', style: 'narrator' }, game)), { kind: 'narrator', title: 'BRASILEIRÃO', people: [{ name: 'LUIZ', line: 'BEIRA-RIO', x: 0 }] });
  assert.equal(R.nameView({ name: ' ' }, game), null);
  assert.deepEqual(plain(R.interviewView({ name: 'Abel', role: 'Técnico', side: 'home' }, game)).people[0], { name: 'ABEL', line: 'TÉCNICO', crest: 'f.png', x: 0 });
  assert.deepEqual(plain(R.newsView({ topic: 'Marcão', body: 'Tem 11 vitórias', top: 'Após saída', side: 'home' }, game)), { kind: 'news', topic: 'MARCÃO', body: 'TEM 11 VITÓRIAS', top: 'APÓS SAÍDA', crest: 'f.png' });
  assert.equal(R.newsView({ topic: 'Só assunto' }, game), null);
  const catalog = { teams: [{ id: 'p', name: 'Palmeiras', abbr: 'PAL' }, { id: 'e', name: 'Estudiantes', abbr: 'ELP' }] };
  const next = plain(R.matchupView({ homeId: 'p', awayId: 'e', top: 'Final', when: 'Amanhã - 17:00', bottomMode: 'when' }, game, catalog));
  assert.deepEqual([next.kind, next.title, next.home.name, next.score, next.bottom], ['duel', ['FINAL'], 'PALMEIRAS', null, 'AMANHÃ - 17:00']);
  const nowOne = plain(R.matchupView({ homeId: 'p', awayId: 'e', top: 'Manchete', bottomMode: 'now' }, game, catalog));
  assert.deepEqual([nowOne.kind, nowOne.home.abbr, nowOne.top, nowOne.body], ['now', 'PAL', 'BRASILEIRÃO - 37ª RODADA', 'MANCHETE']);
  const result = plain(R.resultView({ mode: 'game', body: 'Encerrado' }, game, catalog));
  assert.deepEqual([result.title, result.home.name, result.score], [['BRASILEIRÃO - 37ª RODADA', 'ENCERRADO'], 'FLUMINENSE', ['1', '2']]);
  assert.deepEqual(plain(R.weatherView(game)), { kind: 'weather', title: 'Rio de Janeiro', weather: '19 °C CHUVA', icon: 'rain', line: 'MARACANÃ' });
  assert.equal(R.weatherView({ match: {} }), null);
  assert.deepEqual(plain(R.officialsView(game)).rows.map(row => [row.name, row.strong]), [['JUIZ', true], ['UM', false], ['VÍDEO', true]]);
  assert.equal(R.officialsView({ match: {} }), null);
  const lineup = plain(R.lineupView([{ name: 'CRUZEIRO', formation: '4-4-2', coach: { name: 'Artur' }, lines: [[{ number: 1, name: 'a' }], [{ number: 2, name: 'b' }], [{ number: 8, name: 'c' }], [{ number: 9, name: 'd' }]] }]));
  assert.deepEqual([lineup.teams[0].coach, lineup.teams[0].lines.map(item => item.label)], ['ARTUR', ['GOL', 'DEFESA', 'MEIO', 'ATAQUE']]);
  // Toda tabela de movimento anda para a frente no tempo.
  Object.entries(plain(R.M)).forEach(([key, points]) => points.forEach((point, i) => { if (i) assert.ok(point[0] > points[i - 1][0], `${key} ${point[0]}`); }));
});

test('Faixas do SporTV: ligadas no overlay, no painel e no servidor', () => {
  const read = file => fs.readFileSync(path.join(root, file), 'utf8');
  for (const piece of ['js/sportv-texts.js', 'id="sportvTextRoot"']) assert.ok(read('public/overlay.html').includes(piece), piece);
  assert.equal((read('public/js/overlay.js').match(/sportvTextRequests\(visual\)/g) || []).length, 2);
  for (const id of ['nameShowStyle', 'textShowTop', 'textShowSide']) { assert.ok(read('public/control.html').includes(`id="${id}"`), id); assert.ok(read('public/js/live.js').includes(`#${id}`), id); }
  (read('public/css/overlay-sportv.css').match(/fonts\/[\w.-]+/g) || []).forEach(font => assert.ok(fs.existsSync(path.join(root, 'public', font)), font));
});

test('Telas cheias do SporTV: estatísticas, ranking, duas colunas e tela dividida', () => {
  const window = {};
  const context = vm.createContext({ window, Math, JSON, Number, String, Object, Array, Set, Date, parseInt, parseFloat, RegExp, encodeURIComponent });
  for (const file of ['common', 'sportv-screens']) vm.runInContext(fs.readFileSync(path.join(root, `public/js/${file}.js`), 'utf8'), context);
  const R = window.PlacarSportvScreenRules;
  window.Placar.model3StatSnapshot = (game, { key }) => (key === 'posse' ? { label: 'Posse de bola', home: '55%', away: '45%' } : null);
  const game = { teams: { home: { name: 'Flamengo', crest: 'f', catalogTeamId: 't0' }, away: { name: 'Cruzeiro', crest: 'c' } }, match: { competition: 'Campeonato Brasileiro', scoreHome: 2, scoreAway: 1 } };
  assert.deepEqual(plain(R.statsView(game, ['posse', 'nada'])), { kind: 'stats', title: 'BRASILEIRÃO', home: { name: 'FLAMENGO', crest: 'f' }, away: { name: 'CRUZEIRO', crest: 'c' }, score: [2, 1], rows: [{ label: 'POSSE DE BOLA', home: '55%', away: '45%' }] });
  assert.equal(R.statsView(game, ['nada']), null);
  const ranking = plain(R.rankingView({ title: 'Posse de bola', rows: [{ name: 'fluminense', value: '57%' }, { name: 'Time livre', value: '50%' }, { name: ' ' }] }, game, { teams: [{ id: 'f', name: 'Fluminense', crest: 'x' }] }, 2026));
  assert.deepEqual([ranking.season, ranking.column, ranking.rows], ['Brasileirão 2026', 'MÉDIA', [{ name: 'Fluminense', crest: 'x', value: '57%' }, { name: 'Time livre', crest: '', value: '50%' }]]);
  assert.equal(R.rankingView({ title: '', rows: [{ name: 'a' }] }, game, {}, 2026), null);
  const row = i => ({ position: i + 1, teamId: `t${i}`, name: `Time ${i}`, p: 1, j: 2, w: 3, d: 4, l: 5 });
  const columns = plain(R.columnsView({ pages: [Array.from({ length: 20 }, (_, i) => row(i))], pageTitles: ['BRASILEIRO'] }, game, 'Campeonato Brasileiro', 2026));
  assert.deepEqual([columns.title, columns.columns.map(list => list.length), columns.columns[0][0].playing, columns.columns[1][0].stats], ['Classificação', [10, 10], true, [1, 2, 3, 4, 5]]);
  assert.deepEqual(plain(R.splitView({ leftPlace: 'a', rightName: 'b' })), { kind: 'split', left: { place: 'A', name: '' }, right: { place: '', name: 'B' } });
  Object.entries(plain(R.M)).forEach(([key, points]) => points.forEach((point, i) => { if (i) assert.ok(point[0] > points[i - 1][0], `${key} ${point[0]}`); }));
  const read = file => fs.readFileSync(path.join(root, file), 'utf8');
  for (const piece of ['js/sportv-screens.js', 'id="sportvScreenRoot"']) assert.ok(read('public/overlay.html').includes(piece), piece);
  for (const id of ['tableStyle', 'rankingShowButton', 'rankingRows', 'splitShowButton']) { assert.ok(read('public/control.html').includes(`id="${id}"`), id); assert.ok(read('public/js/live.js').includes(`#${id}`), id); }
});

test('Vinhetas e transição do SporTV: textos, movimentos, painel e vídeos do OBS', () => {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/sportv-vinheta.js'), 'utf8'), vm.createContext({ window, Math, Number, String, Object, Array, RegExp }));
  const R = window.PlacarSportvVinhetaRules;
  const half = plain(R.vinhetaView({ kind: 'halftime' }, 2026));
  assert.deepEqual([half.lines, half.color, half.sport, half.hold], [['Intervalo', 'Campeão'], '#6800ef', 'Futebol 2026', 1913]);
  for (const kind of Object.values(R.KINDS)) {
    assert.deepEqual([kind.squares.length, kind.blocks.length, kind.strips.length, kind.hide.length, kind.text.x.length], [3, 3, 2, 3, 2]);
    for (const key of ['color', 'band', 'outline', 'box', 'cyan', 'ground', 'grey', 'white', 'dark', 'red']) assert.match(kind[key], /^#[0-9a-f]{6}$/, key);
  }
  const source = file => fs.readFileSync(path.join(root, file), 'utf8');
  assert.ok(source('public/js/sportv-sound.js').includes('assets/sportv-vinheta.wav') && fs.existsSync(path.join(root, 'public/assets/sportv-vinheta.wav')));
  assert.match(source('server.js'), /\/api\/vinheta\/started/);
  assert.deepEqual(plain(R.vinhetaView({ kind: 'custom', text: 'Show do Intervalo' }, 2026)).lines, ['Show do', 'Intervalo']);
  assert.equal(R.vinhetaView({ kind: 'custom', text: ' ' }, 2026), null);
  // Texto de fundo escolhido no painel (vazio = Futebol e o ano).
  assert.equal(R.vinhetaView({ kind: 'highlights' }, 2026).sport, 'Futebol 2026');
  assert.equal(R.vinhetaView({ kind: 'highlights' }, 2026, 'Copa do Brasil').sport, 'Copa do Brasil');
  Object.entries(plain(R.M)).forEach(([key, points]) => points.forEach((point, i) => { if (i) assert.ok(point[0] > points[i - 1][0], `${key} ${point[0]}`); }));
  assert.equal(R.track(R.M.out, R.TOTAL_MS), 0);
  const read = file => fs.readFileSync(path.join(root, file), 'utf8');
  for (const piece of ['js/sportv-vinheta.js', 'id="sportvVinhetaRoot"']) assert.ok(read('public/overlay.html').includes(piece), piece);
  for (const id of ['vinhetaShowButton', 'obsSceneRefresh', 'transitionGo', 'transitionBack']) { assert.ok(read('public/control.html').includes(`id="${id}"`), id); assert.ok(read('public/js/live.js').includes(`#${id}`), id); }
  for (const name of ['ida', 'volta']) assert.ok(fs.statSync(path.join(root, `public/obs/sportv-transicao-${name}-2.webm`)).size > 10000, name);
});

test('VAR do SporTV: checagem fica, decisão puxa o cartão; fim de jogo só leva pênaltis decididos', () => {
  const window = {};
  const context = vm.createContext({ window, Math, JSON, Number, String, Object, Array, Set, Date, parseInt, parseFloat, RegExp, encodeURIComponent, Infinity });
  for (const file of ['common', 'sportv-more', 'sportv-gcs']) vm.runInContext(fs.readFileSync(path.join(root, `public/js/${file}.js`), 'utf8'), context);
  window.PlacarRules = { varChainedCard: ({ decision }) => (decision === 'redCard' ? 'red' : null) };
  const R = window.PlacarSportvGcRules;
  const [check] = R.fromEvent({ type: 'var', data: { phase: 'check', side: 'away', kind: 'monitor', motive: 'Possível pênalti' } }, {});
  assert.deepEqual([check.key, check.label, check.name, check.hold], ['varCheck', 'REVISÃO NO MONITOR', 'POSSÍVEL PÊNALTI', Infinity]);
  const decision = plain(R.fromEvent({ type: 'var', data: { phase: 'decision', side: 'away', decision: 'redCard', decisionText: 'Cartão vermelho', number: '6', name: 'Ayrton Lucas' } }, {}));
  assert.deepEqual(decision.map(item => [item.kind, item.name]), [['var', 'CARTÃO VERMELHO'], ['card', '6 AYRTON LUCAS']]);
  assert.deepEqual(plain(R.fromEvent({ type: 'var', data: { phase: 'clear' } }, {})), []);
  const game = kicks => ({ match: { period: 'FINISHED', scoreHome: 2, scoreAway: 2 }, teams: {}, penalties: { rounds: [{ id: 'r', home: kicks[0], away: kicks[1] }], activeRoundId: 'r' } });
  assert.equal(R.resultView(game([[true], []]), []).title, 'ENCERRADO');
  assert.match(R.resultView(game([[true, true, true, true], [false, false, true]]), []).title, /PÊNALTIS 4 X 1/);
});

test('Peças novas do SporTV: pênaltis, público, próximos, contagem e aviso de posição', () => {
  const window = {};
  const context = vm.createContext({ window, Math, JSON, Number, String, Object, Array, Set, Map, Date, parseInt, parseFloat, RegExp, encodeURIComponent, Infinity });
  for (const file of ['common', 'tv-texts', 'tv-next', 'tv-promo', 'geo-motm-venue', 'geo-scorers', 'geo-countdown', 'sportv-table', 'sportv-more']) vm.runInContext(fs.readFileSync(path.join(root, `public/js/${file}.js`), 'utf8'), context);
  const R = window.PlacarSportvMoreRules;
  const game = (period, rounds, activeRoundId = 'a') => ({ match: { period, scoreHome: 1, scoreAway: 1 }, teams: { home: { name: 'Casa' }, away: { name: 'Fora' } }, penalties: { rounds, activeRoundId } });
  const open = plain(R.penaltiesView(game('PENALTIES', [{ id: 'a', home: [true, false], away: [true] }])));
  assert.deepEqual([open.on, open.home.total, open.home.marks, open.away.marks.length, open.winner], [true, 1, [true, false, null, null, null], 5, '']);
  assert.equal(R.penaltiesView(game('FINISHED', [])).on, false);
  assert.equal(R.roundWinner({ home: [true], away: [false] }, true), 'home');
  assert.deepEqual(plain(R.crowdPiece({ number: '64718' }, { match: { stadium: 'Maracanã' } })), { kind: 'crowd', title: 'PÚBLICO NO ESTÁDIO', number: '64.718', line: 'PRESENTES' });
  assert.equal(R.nextPiece({ games: [] }, {}), null);
  assert.equal(R.countdownPiece({}, { match: {} }, 1000), null);
  assert.equal(plain(R.countdownPiece({ endsAt: 5000, pos: 'top' }, { match: {}, teams: {} }, 1000)).full, false);
  assert.deepEqual(plain(R.positionPiece({ pages: [[{ position: 1, name: 'Fla', p: 9, delta: 2 }]], zones: [] })).rows, [{ position: 1, name: 'Fla', p: 9, delta: 1, color: '#ffffff' }]);
  assert.deepEqual([R.glide(-5), R.glide(900), R.glide(100) > 0.4], [0, 1, true]);
});

test('Telas novas do SporTV: chave da copa, fase, confronto direto, artilharia, grupos e temperatura', () => {
  const window = {};
  const context = vm.createContext({ window, Math, JSON, Number, String, Object, Array, Set, Date, parseInt, parseFloat, RegExp, encodeURIComponent, Infinity });
  for (const file of ['common', 'sportv-screens', 'sportv-texts']) vm.runInContext(fs.readFileSync(path.join(root, `public/js/${file}.js`), 'utf8'), context);
  const R = window.PlacarSportvScreenRules;
  for (const counts of [[1], [2, 1], [4, 2, 1], [8, 4, 2, 1], [16, 8, 4, 2, 1]]) {
    const layout = R.bracketLayout(counts);
    assert.equal(layout.spots.length, counts.reduce((sum, n) => sum + n, 0), String(counts));
    layout.spots.forEach(spot => assert.ok(spot.x >= 20 && spot.x + layout.width <= 1900 && spot.y >= 200 && spot.y + layout.height <= 1060, `${counts} ${JSON.stringify(spot)}`));
  }
  const slot = name => ({ name, crest: '', score: '1' });
  const cup = plain(R.cupView({ kind: 'phase', phaseTitle: 'QUARTAS', pages: [Array.from({ length: 9 }, (_, i) => ({ home: slot(`t${i}`), away: null, winner: '' }))] }, 'Copa 2026', item => item.score, () => ''));
  assert.deepEqual([cup.kind, cup.pages.map(list => list.length)], ['phase', [8, 1]]);
  const decided = { kind: 'phase', phaseTitle: 'SEMI', pages: [[{ id: 's', home: { name: 'A', crest: '', aggregate: '2', penalties: '5' }, away: { name: 'B', crest: '', aggregate: '2', penalties: '4' }, winner: 'home' }]] };
  const score = item => `${item.aggregate}${item.penalties ? ` (${item.penalties})` : ''}`;
  assert.equal(R.cupView(decided, '', score, () => '').pages[0][0].home.score, '2', 'nas barras os pênaltis ficam só na linha de baixo');
  assert.equal(R.cupView(null), null);
  const pair = (winner, pens = ['', '']) => ({ winner, home: { penalties: pens[0] }, away: { penalties: pens[1] } });
  const when = () => 'VOLTA · QUI · 03/12 · 21:30';
  assert.equal(R.legsNote({ legs: 2, leg1: { home: 1, away: 1 }, leg2: { home: 0, away: 2 } }, pair('away'), when), 'IDA 1 x 1  |  VOLTA 0 x 2');
  assert.equal(R.legsNote({ legs: 2, leg1: { home: 1, away: 1 }, leg2: { home: 1, away: 1 } }, pair('home', ['5', '4']), when), 'IDA 1 x 1  |  VOLTA 1 x 1  |  PÊNALTIS 5 x 4');
  assert.equal(R.legsNote({ legs: 2, leg1: { home: 1, away: 0 }, leg2: null }, pair(''), when), 'IDA 1 x 0  |  VOLTA QUI · 03/12 · 21:30');
  assert.equal(R.legsNote({ legs: 2, leg1: { home: 1, away: 0 }, leg2: null }, pair(''), () => ''), 'IDA 1 x 0  |  VOLTA A DEFINIR');
  assert.equal(R.legsNote({ legs: 2, leg1: null, leg2: null }, pair(''), () => 'QUA · 02/12 · 19:00'), 'IDA QUA · 02/12 · 19:00');
  assert.equal(R.legsNote({ legs: 1, leg1: { home: 1, away: 0 } }, pair('home'), () => ''), '');
  const h2h = plain(R.h2hView({ label: 'HISTÓRICO · 3 JOGOS', draws: 1, home: { name: 'A' }, away: { name: 'B' }, rows: [['VITÓRIAS', '2', '0'], ['GOLS MARCADOS', '5', '1']], games: [] }));
  assert.deepEqual([h2h.score, h2h.rows.map(row => row.label)], [['2', '0'], ['VITÓRIAS', 'EMPATES', 'GOLS MARCADOS']]);
  assert.equal(plain(R.scorersView({ kind: 'full', players: [{ name: 'PEDRO', goals: 21, position: 1 }] }, 'x')).rows[0].value, '21');
  const T = window.PlacarSportvTextRules;
  assert.deepEqual([T.weatherText('24'), T.weatherText('24º nublado'), T.weatherText('75', 'F'), T.weatherText('18°C'), T.weatherText('Chuva')], ['24 °C', '24 °C NUBLADO', '75 °F', '18 °C', 'CHUVA']);
  assert.equal(T.weatherView({ match: { city: 'x', weather: '24', attendance: '1000' } }, { mode: 'crowd' }).weather, 'PÚBLICO 1.000');
  assert.equal(T.weatherView({ match: { city: 'x', weather: '24' } }, { icon: 'sun', unit: 'F' }).icon, 'sun');
});

test('Cena live do SporTV: montagens sem peças encavaladas, campo 16:9, janelas do fundo e lugar do placar', () => {
  const window = { Placar: { model3StatSnapshot: (game, { key }) => (key === 'shots' ? null : { label: key === 'possession' ? 'POSSE DE BOLA' : 'ESCANTEIOS', home: '1', away: '2' }) } };
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/sportv-live.js'), 'utf8'), vm.createContext({ window, Math, JSON, Number, String, Object, Array }));
  const R = window.PlacarSportvLiveRules;
  for (const [name, layout] of Object.entries(R.LAYOUTS)) {
    const pieces = ['camera', 'capture', 'field', 'qr', 'chat', 'stats'].map(key => layout[key]).filter(Boolean);
    pieces.forEach((a, i) => {
      assert.ok(a.x >= 20 && a.x + a.w <= 1900 && a.y >= 120 && a.y + a.h <= 1062, `${name} ${JSON.stringify(a)}`);
      pieces.slice(i + 1).forEach(b => assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${name}: ${JSON.stringify(a)} em cima de ${JSON.stringify(b)}`));
    });
    assert.ok(Math.abs((layout.field.h - R.BAR - 5) - layout.field.w * 9 / 16) < 1, 'campo 16:9');
    assert.equal(R.backdropPath(layout).split('M').length - 1, layout.capture ? 3 : 2, 'uma janela por fonte do OBS');
  }
  const board = R.boardPlacement();
  assert.equal(Math.round(board.x + board.scale * (87 + 77.5)), 960);
  assert.ok(board.y + board.scale * 182 <= 122 && board.y + board.scale * 54 >= 0, 'placar acima das janelas');
  assert.deepEqual([R.layoutOf({ layout: 'C' }), R.layoutOf({ layout: 'A' }), R.layoutOf({ layout: 'toString' }), R.layoutOf()], ['C', '', '', '']);
  assert.deepEqual(plain(R.places({ field: { x: 10, y: 20, width: 620 } }).field), { x: 10, y: 20, w: 620, h: 390 });
  assert.ok(R.benchRows(20, 338).step * 20 <= 338.01);
  assert.deepEqual(plain(R.statRows({})).map(row => row.label), ['POSSE', 'ESCANTEIOS']);
});

test('Página OBS: lugares das fontes, endereço do placar, modelos de recorte e CSS do LivePix', () => {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/obs-scene.js'), 'utf8'), vm.createContext({ window, Math, JSON, Number, String, Object, Array, decodeURIComponent }));
  const R = window.PlacarObsSceneRules;
  const layout = { camera: { x: 376, y: 130, w: 577, h: 361 }, alert: [550, 300] };
  const plan = plain(R.scenePlan(layout, { camera: 'Cam', capture: 'Jogo', board: 'Placar', alert: 'Pix' }, { w: 1280, h: 720 }));
  assert.deepEqual(plan.map(item => item.role), ['camera', 'board', 'alert'], 'sem janela de captura, a captura fica de fora');
  assert.equal(Math.round(plan[0].transform.positionX), 251);
  assert.equal(plan[1].transform.boundsWidth, 1280);
  assert.deepEqual(plain(R.scenePlan({ ...layout, capture: { x: 0, y: 0, w: 9, h: 9 } }, { capture: 'Jogo', board: 'Placar' })).map(item => item.role), ['capture', 'board']);
  const board = 'http://127.0.0.1:4567/overlay.html?visual=visual_1';
  assert.deepEqual(['http://localhost:4567/overlay.html?visual=visual_1', 'http://127.0.0.1:4567/overlay.html?visual=visual_2', 'https://widget.livepix.gg/embed/x', ''].map(url => R.isBoardUrl(url, board)), [true, false, false, false]);
  assert.deepEqual(['http://localhost:4567/vinheta.html', 'http://127.0.0.1:4568/vinheta.html', board].map(url => R.isVinhetaUrl(url, 'http://127.0.0.1:4567/vinheta.html')), [true, false, false]);
  assert.equal(R.isBoardUrl('http://192.168.0.9:4567/overlay.html?visual=visual_1', board), false, 'placar de outro computador');
  assert.equal(R.isBoardUrl('http://127.0.0.1:4568/overlay.html?visual=visual_1', board), false, 'outra instalação');
  const cut = { x: 100, y: 50, w: 200, h: 60, dx: 0, dy: 70, radius: 6, soft: 4, mode: 1 };
  assert.deepEqual(plain(R.modelToCuts(R.cutsToModel([cut], { w: 1000, h: 500 }), { w: 2000, h: 1000 })), [{ x: 200, y: 100, w: 400, h: 120, dx: 0, dy: 140, radius: 6, soft: 4, mode: 1 }]);
  const css = R.livepixCss({ home: '#111111', away: '#222222' });
  assert.match(css, /#111111 50%,#222222 50%/);
  assert.equal(css.includes('@font-face'), false);
  assert.equal(css.split('{').length, css.split('}').length);
});

test('Autor do gol do SporTV: "2 GOLS" no jogo a partir do segundo, ou os gols na competição', () => {
  const R = loadGcs();
  const game = { ...gcGame, match: { ...gcGame.match, catalogCompetitionId: 'br' } };
  const memphis = { name: 'Memphis Depay', number: '10' };
  const events = [
    { id: 1, gameId: 'game_1', type: 'goal', data: { side: 'home', scorer: memphis } },
    { id: 2, gameId: 'game_1', type: 'goal', data: { side: 'home', scorer: { name: 'Outro', number: '9' } } },
    { id: 3, gameId: 'game_1', type: 'goal', data: { side: 'home', scorer: memphis } }
  ];
  const label = (event, count, catalog = {}) => R.fromEvent(event, game, { events, catalog, count })[0].label;
  assert.equal(label(events[0], 'match'), '');
  assert.equal(label(events[2], 'match'), '2 GOLS');
  assert.equal(label(events[2], 'off'), '');
  const catalog = { competitions: [{ id: 'br', scorers: [{ name: 'Memphis Depay', goals: 12 }] }] };
  assert.equal(label(events[2], 'competition', catalog), '12 GOLS NO CAMPEONATO');
});

test('Apresentação grande (Premiere 2026): competição - rodada, os times e o estádio com a cidade', () => {
  const window = { Placar: {} };
  const ctx = require('vm').createContext({ window, console });
  require('vm').runInContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'js', 'sportv-texts.js'), 'utf8'), ctx);
  const R = window.PlacarSportvTextRules;
  const game = { match: { competition: 'Campeonato Brasileiro', round: '35ª Rodada', stadium: 'Neo Química Arena', city: 'São Paulo' }, teams: { home: { name: 'Corinthians' }, away: { name: 'Botafogo' } } };
  const view = R.presentationView(game, { teams: [] });
  assert.deepEqual(JSON.parse(JSON.stringify([view.big, view.title, view.home.name, view.away.name, view.bottom])), [true, ['BRASILEIRÃO - 35ª RODADA'], 'CORINTHIANS', 'BOTAFOGO', 'NEO QUÍMICA ARENA, SÃO PAULO']);
});
