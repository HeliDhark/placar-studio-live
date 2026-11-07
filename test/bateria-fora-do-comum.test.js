'use strict';

// Bateria fora do comum (PROPOSTAS seção 3): gol anulado depois de mostrado, autor corrigido, gol normal ↔ contra,
// técnico expulso, goleiro expulso com o reserva entrando e mais de 5 trocas. Servidor de teste em porta aleatória.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const port = 44100 + Math.floor(Math.random() * 900);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-bateria-test-'));
const URL1 = 'https://www.sofascore.com/pt/football/match/fluminense-EV9L3kU4-santos-n3QdnjFB/MF0OCIC6#id:MF0OCIC6';
let child;

const post = async (url, body) => {
  const response = await fetch(origin + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  assert.equal(response.ok, true, `${url} retornou ${response.status}`);
  return response.json();
};
const state = () => fetch(origin + '/api/state').then(response => response.json());
const P = (number, name, position) => ({ number, name, position });
const home = { formation: '4-3-3', coach: 'Marcão', starters: [P('1', 'Fábio', 'GK'), P('2', 'Samuel', 'DF'), P('4', 'Ignacio', 'DF'), P('21', 'Rabello', 'DF'), P('6', 'René', 'DF'), P('35', 'Hércules', 'MF'), P('16', 'Nonato', 'MF'), P('17', 'Canobbio', 'MF'), P('32', 'Acosta', 'MF'), P('30', 'Soteldo', 'FW'), P('19', 'Castillo', 'FW')],
  bench: [P('10', 'Ganso', 'MF'), P('9', 'Kennedy', 'FW'), P('8', 'Martinelli', 'MF'), P('3', 'Melo', 'DF'), P('14', 'Cano', 'FW'), P('22', 'Arias', 'MF'), P('12', 'Vitor', 'GK')] };
const away = { formation: '4-3-3', coach: 'Cuca', starters: [P('1', 'Diógenes', 'GK'), P('23', 'Rodinei', 'DF'), P('4', 'Veríssimo', 'DF'), P('14', 'Peres', 'DF'), P('22', 'Barreal', 'DF'), P('8', 'Bontempo', 'MF'), P('48', 'Henrique', 'MF'), P('11', 'Coutinho', 'MF'), P('7', 'Pituca', 'MF'), P('9', 'Guilherme', 'FW'), P('10', 'Neymar', 'FW')], bench: [P('12', 'Brazão', 'GK')] };
const base = { url: URL1, homeName: 'Fluminense', awayName: 'Santos', period: '2º tempo', clock: '60:00', lineups: { home, away }, substitutions: [], cards: [], redCardsHome: 0, redCardsAway: 0 };
const G1 = { key: 'sofa_goal_111_home_20', side: 'home', minute: "20'", playerName: 'Castillo', scoreText: '1 - 0' };
const send = reading => post('/api/sofascore', { ...base, scoreHome: 0, scoreAway: 0, goals: [], ...reading });

test.before(async () => {
  child = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { if ((await fetch(origin + '/api/state')).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  throw new Error('Servidor não iniciou para a bateria.');
});
test.after(() => {
  if (child && !child.killed) child.kill('SIGTERM');
  try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {}
});
test.beforeEach(async () => {
  await post('/api/reset');
  await post('/api/patch', { sofascore: { url: URL1 } });
  await send({});
});

test('gol anulado depois de mostrado: placar volta, faixa GOL ANULADO sozinha e o autor do Ao vivo sai', async () => {
  await send({ clock: '20:30', scoreHome: 1, goals: [G1] });
  const shown = await state();
  assert.equal(shown.match.scoreHome, 1);
  assert.equal(shown.sofascore.lastScorer.name, 'Castillo');
  const varBefore = shown.visual.varShow.id;
  await send({ clock: '23:00' });
  const after = await state();
  assert.equal(after.match.scoreHome, 0);
  assert.equal(after.visual.varShow.phase, 'decision');
  assert.equal(after.visual.varShow.decision, 'goalCancelled');
  assert.equal(after.visual.varShow.side, 'home');
  assert.ok(after.visual.varShow.id > varBefore);
  assert.equal(after.sofascore.lastScorer, null);
  assert.deepEqual(after.sofascore.goalList, []);
});

test('gol anulado com outro gol antes: o autor do Ao vivo volta para o gol que ficou', async () => {
  const G0 = { key: 'sofa_goal_100_home_5', side: 'home', minute: "5'", playerName: 'Canobbio', scoreText: '1 - 0' };
  await send({ clock: '10:00', scoreHome: 1, goals: [G0] });
  await send({ clock: '21:00', scoreHome: 2, goals: [G0, { ...G1, scoreText: '2 - 0' }] });
  await send({ clock: '24:00', scoreHome: 1, goals: [G0] });
  const after = await state();
  assert.equal(after.sofascore.lastScorer.name, 'Canobbio');
});

test('primeira leitura com placar menor não inventa GOL ANULADO', async () => {
  const before = (await state()).visual.varShow.id;
  await post('/api/reset');
  await post('/api/patch', { sofascore: { url: URL1 }, match: { scoreHome: 3 } });
  await send({});
  assert.equal((await state()).visual.varShow.id, before === 0 ? 0 : (await state()).visual.varShow.id);
  assert.notEqual((await state()).visual.varShow.decision === 'goalCancelled' && (await state()).visual.varShow.phase === 'decision', true);
});

test('autor corrigido e gol normal virando contra: Ao vivo acompanha, sem tocar o gol de novo', async () => {
  await send({ scoreHome: 1, goals: [G1] });
  const first = await state();
  const scorerId = first.visual.scorerShow.id;
  await send({ clock: '61:00', scoreHome: 1, goals: [{ ...G1, playerName: 'Soteldo' }] });
  const fixed = await state();
  assert.equal(fixed.sofascore.lastScorer.name, 'Soteldo');
  assert.equal(fixed.sofascore.goalList[0].name, 'Soteldo');
  assert.equal(fixed.visual.scorerShow.id, scorerId, 'não toca o autor de novo');
  await send({ clock: '62:00', scoreHome: 1, goals: [{ ...G1, playerName: 'Peres', type: 'ownGoal' }] });
  const own = await state();
  assert.equal(own.sofascore.lastScorer.name, 'Peres');
  assert.equal(own.sofascore.lastScorer.ownGoal, true);
  assert.equal(own.sofascore.lastScorer.side, 'home');
  assert.equal(own.visual.scorerShow.id, scorerId);
  assert.equal(own.match.scoreHome, 1);
});

test('técnico expulso: faixa com papel de técnico e o placar não perde jogador', async () => {
  await send({ clock: '75:00', cards: [{ id: 'c9', side: 'away', playerName: 'Cuca', cardType: 'red', minute: "75'", hasPlayer: false }] });
  const s = await state();
  assert.equal(s.teams.away.redCards, 0);
  assert.equal(s.visual.cardShow.role, 'coach');
  assert.equal(s.visual.cardShow.name, 'Cuca');
  // Jogador normal continua sem papel.
  await send({ clock: '76:00', cards: [{ id: 'c9', side: 'away', playerName: 'Cuca', cardType: 'red', minute: "75'", hasPlayer: false }, { id: 'c10', side: 'away', playerName: 'Neymar', number: '10', cardType: 'yellow', minute: "76'" }] });
  assert.equal((await state()).visual.cardShow.role, '');
});

test('técnico pelo nome da escalação (sem a marca do leitor) também é técnico', async () => {
  await send({ clock: '75:00', cards: [{ id: 'c11', side: 'home', playerName: 'Marcão', cardType: 'yellow', minute: "75'" }] });
  assert.equal((await state()).visual.cardShow.role, 'coach');
});

test('goleiro expulso e o reserva entra no lugar de um atacante: continua goleiro (marca GOL)', async () => {
  const red = [{ id: 'c1', side: 'home', playerName: 'Fábio', number: '1', cardType: 'red', minute: "70'" }];
  await send({ clock: '70:00', cards: red, redCardsHome: 1 });
  await send({ clock: '72:00', cards: red, redCardsHome: 1, substitutions: [{ key: 'gk', side: 'home', minute: '72', outNumber: '30', outName: 'Soteldo', inNumber: '12', inName: 'Vitor' }] });
  const s = await state();
  const vitor = s.lineups.home.starters.find(player => player.name === 'Vitor');
  assert.equal(vitor.position, 'GK');
  assert.equal(s.lineups.home.starters.find(player => player.name === 'Fábio').position, 'GK');
  assert.equal(s.teams.home.redCards, 1);
  // Um jogador de linha que entra continua herdando a posição de quem saiu.
  await send({ clock: '75:00', cards: red, redCardsHome: 1, substitutions: [{ key: 'gk', side: 'home', minute: '72', outNumber: '30', outName: 'Soteldo', inNumber: '12', inName: 'Vitor' }, { key: 'm2', side: 'home', minute: '75', outNumber: '17', outName: 'Canobbio', inNumber: '9', inName: 'Kennedy' }] });
  assert.equal((await state()).lineups.home.starters.find(player => player.name === 'Kennedy').position, 'MF');
});

test('seis trocas do mesmo time (concussão / prorrogação): todas entram', async () => {
  const outs = [['32', 'Acosta'], ['30', 'Soteldo'], ['19', 'Castillo'], ['17', 'Canobbio'], ['16', 'Nonato'], ['2', 'Samuel']];
  const ins = [['10', 'Ganso'], ['9', 'Kennedy'], ['14', 'Cano'], ['22', 'Arias'], ['8', 'Martinelli'], ['3', 'Melo']];
  const subs = outs.map((out, index) => ({ key: `sub${index}`, side: 'home', minute: String(60 + index * 5), outNumber: out[0], outName: out[1], inNumber: ins[index][0], inName: ins[index][1] }));
  for (let count = 1; count <= 6; count += 1) await send({ clock: `${60 + count * 5}:00`, substitutions: subs.slice(0, count) });
  const s = await state();
  const names = s.lineups.home.starters.map(player => player.name);
  ins.forEach(([, name]) => assert.ok(names.includes(name), `${name} em campo`));
  outs.forEach(([, name]) => assert.ok(!names.includes(name), `${name} fora`));
  assert.equal(s.visual.subShow.pairs[0].inName, 'Melo');
});

test('faixas do técnico nos modelos Geométrico e Linha', () => {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
  for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/overlay-linha.js', 'public/js/linha-strips.js', 'public/js/geo-strips.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
  }
  const game = { id: 'g', match: { scoreHome: 0, scoreAway: 0, period: 'SECOND_HALF' }, teams: { home: { abbr: 'FLU', name: 'Fluminense', primary: '#7a0026', secondary: '#006b3f', textColor: '#ffffff' }, away: { abbr: 'SAN', name: 'Santos', primary: '#ffffff', secondary: '#000000', textColor: '#000000' } } };
  const event = (type, role) => ({ id: 5, gameId: 'g', type: 'card', minute: "75'", data: { side: 'away', role, type, number: '', name: 'Cuca' } });
  const [geoRed] = JSON.parse(JSON.stringify(window.PlacarGeoStripRules.fromEvent(event('red', 'coach'), game, {})));
  assert.equal(geoRed.top, 'TÉCNICO EXPULSO');
  assert.equal(geoRed.line, 'CUCA');
  const [geoYellow] = JSON.parse(JSON.stringify(window.PlacarGeoStripRules.fromEvent(event('yellow', 'coach'), game, {})));
  assert.equal(geoYellow.top, 'TÉCNICO ADVERTIDO');
  const [linha] = JSON.parse(JSON.stringify(window.PlacarLinhaStripRules.fromEvent(event('red', 'coach'), game, {})));
  assert.ok(linha.lines[0].some(pill => pill.text === 'TÉCNICO EXPULSO'));
  const [player] = JSON.parse(JSON.stringify(window.PlacarGeoStripRules.fromEvent(event('red', ''), game, {})));
  assert.notEqual(player.top, 'TÉCNICO EXPULSO');
});

test('troca manual no painel: goleiro do banco continua goleiro', () => {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
  for (const file of ['public/js/common.js', 'public/js/control-rules.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
  const rules = window.PlacarRules;
  const lineup = { starters: home.starters.map(player => ({ ...player })), bench: home.bench.map(player => ({ ...player })), subbedOff: [], subLog: [] };
  const next = JSON.parse(JSON.stringify(rules.applySubstitutions(lineup, [{ slot: 9, benchIndex: 6, player: home.bench[6] }])));
  assert.equal(next.starters[9].name, 'Vitor');
  assert.equal(next.starters[9].position, 'GK');
  const field = JSON.parse(JSON.stringify(rules.applySubstitutions(lineup, [{ slot: 9, benchIndex: 0, player: home.bench[0] }])));
  assert.equal(field.starters[9].position, 'FW');
});

test('time sem sigla: a sigla sai do nome (não fica o CAS/FOR fixo)', async () => {
  await post('/api/patch', { teams: { home: { name: 'Corinthians Paulista', abbr: '' }, away: { name: 'Bahia', abbr: '' } } });
  const s = await state();
  assert.equal(s.teams.home.abbr, 'CP');
  assert.equal(s.teams.away.abbr, 'BAH');
  await post('/api/patch', { teams: { home: { abbr: 'COR' } } });
  assert.equal((await state()).teams.home.abbr, 'COR', 'a sigla digitada vale');
});
