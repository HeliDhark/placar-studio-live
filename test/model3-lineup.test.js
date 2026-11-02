'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Escalação do Modelo 3: linhas do esquema, campo e cena montada a partir do projeto do pacote.
const projectRoot = path.resolve(__dirname, '..');
const window = {};
const sandbox = { window, Date, Math, JSON, Number, String, Object, Array };
vm.createContext(sandbox);
for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-lineup-scene.js']) {
  vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
}
const { lineupLines, lineupPitch } = window.Placar;
const { buildLineupScene } = window.PlacarModel3LineupScene;
const base = window.PlacarModel3Timelines.escalacao;
const plain = value => JSON.parse(JSON.stringify(value));

const positions = { 'GK': 1, 'DF': 4, 'MF': 4, 'FW': 2 };
function team(formation, counts = null, extra = {}) {
  const roles = counts || Object.entries(positions);
  const starters = [];
  for (const [position, amount] of roles) for (let index = 0; index < amount; index += 1) starters.push({ number: String(starters.length + 1), name: `J${starters.length + 1}`, position, photo: '' });
  return { formation, starters, bench: [], ...extra };
}
const counts = lines => plain(lines.map(line => line.length));

test('lineupLines: 4-2-3-1, 4-3-3, 3-5-2, vazio por posições, 6 numa linha divide', () => {
  assert.deepEqual(counts(lineupLines(team('4-2-3-1'))), [1, 4, 2, 3, 1]);
  assert.deepEqual(counts(lineupLines(team('4-3-3'))), [1, 4, 3, 3]);
  assert.deepEqual(counts(lineupLines(team('3-5-2'))), [1, 3, 5, 2]);
  assert.deepEqual(counts(lineupLines(team(''))), [1, 4, 4, 2]);
  assert.deepEqual(counts(lineupLines(team('3-6-1'))), [1, 3, 3, 3, 1]);
  const missing = team('4-4-2');
  missing.starters[3].name = '';
  const lines = lineupLines(missing);
  assert.equal(lines.flat().length, 10);
  assert.ok(lines.flat().every(player => player.name));
  // Esquema que não soma 10 cai para as posições.
  assert.deepEqual(counts(lineupLines(team('4-4-3'))), [1, 4, 4, 2]);
});

test('lineupPitch: 4-2-3-1 do pacote centrado no campo; 4-3-3 dentro do campo sem sobreposição', () => {
  assert.deepEqual(plain(lineupPitch(lineupLines(team('4-2-3-1')))), [
    { x: -10, y: 0 },
    { x: -213, y: -91 }, { x: -92, y: -85 }, { x: 79, y: -85 }, { x: 196, y: -91 },
    { x: -92, y: -266 }, { x: 79, y: -266 },
    { x: -201, y: -442 }, { x: -10, y: -411 }, { x: 186, y: -442 },
    { x: -10, y: -555 }
  ]);
  // Goleiro na mesma coluna do jogador do meio das linhas ímpares (3 zagueiros, centroavante).
  for (const formation of ['3-4-2-1', '4-3-3', '5-3-2', '4-4-1-1']) {
    const lines = lineupLines(team(formation));
    const spots = lineupPitch(lines);
    let index = 1;
    lines.slice(1).forEach(line => {
      if (line.length % 2) assert.equal(spots[index + (line.length - 1) / 2].x, spots[0].x, formation);
      index += line.length;
    });
  }
  for (const formation of ['4-3-3', '3-5-2', '4-4-2', '5-3-2']) {
    const spots = lineupPitch(lineupLines(team(formation)));
    assert.equal(spots.length, 11, formation);
    assert.ok(spots.every(spot => Math.abs(spot.x) <= 278 && spot.y <= 0 && spot.y >= -555), formation);
    for (let a = 0; a < spots.length; a += 1) for (let b = a + 1; b < spots.length; b += 1) {
      assert.ok(Math.hypot(spots[a].x - spots[b].x, spots[a].y - spots[b].y) > 60, `${formation} ${a}-${b}`);
    }
  }
});

test('buildLineupScene: 4-2-3-1 mantém o tempo; 4-3-3 encurta uma linha; 5 linhas alongam', () => {
  const full = buildLineupScene(base, { lines: lineupLines(team('4-2-3-1')) });
  assert.equal(full.scene.duration, 34632);
  assert.deepEqual(plain(full.parts.map(part => part.kind)), ['gk', 'line', 'line', 'line', 'line', 'board']);
  const short = buildLineupScene(base, { lines: lineupLines(team('4-3-3')) });
  assert.equal(short.scene.duration, 34632 - 5233);
  assert.equal(short.parts[short.parts.length - 1].from, 27600 - 5233);
  const long = buildLineupScene(base, { lines: lineupLines(team('4-1-2-1-2')) });
  assert.equal(long.scene.duration, 34632 + 5233);
  assert.deepEqual(plain(long.parts.map(part => part.kind)), ['gk', 'line', 'line', 'line', 'line', 'line', 'board']);
  // As partes vêm em sequência, sem buraco: cada uma começa onde a anterior acaba.
  for (const built of [full, short, long]) built.parts.slice(1, -1).forEach((part, index) => assert.equal(part.from, built.parts[index].to));
});

test('buildLineupScene: versão de 5 na 2ª linha vem deslocada de outra janela', () => {
  const { scene } = buildLineupScene(base, { lines: lineupLines(team('3-5-2')) });
  const lineGroups = scene.layers.filter(layer => /^\d Jogador/.test(layer.label));
  assert.deepEqual(plain(lineGroups.map(layer => Number(layer.label[0]))), [3, 5, 2]);
  const second = lineGroups[1];
  assert.ok(Math.abs(second.start - 11866) <= 1, String(second.start));
  // O original vem da janela 1 (6633): todas as trilhas de topo andaram junto.
  const keys = Object.values(second.tracks).flat().map(key => key.t);
  assert.ok(keys.every(t => t >= second.start - 1));
});

test('buildLineupScene: foto do técnico dentro do painel e escudo no meio da faixa do nome', () => {
  const { scene } = buildLineupScene(base, { lines: lineupLines(team('4-3-3')) });
  const photo = scene.layers.find(layer => layer.lineupRole === 'coachPhoto');
  const crest = scene.layers.find(layer => layer.lineupRole === 'crest');
  const last = keys => keys[keys.length - 1].v;
  const width = 2 * photo.size[0] * last(photo.tracks.scale)[0];
  assert.ok(Math.abs(width - 418.6) < 1, String(width));
  const [x, y] = last(photo.tracks.location);
  assert.ok(Math.abs(x - 435.09) < 0.5 && Math.abs(y + width / 2 - 807.1) < 1, `${x} ${y}`);
  assert.ok(Math.abs(last(crest.tracks.location)[1] - 170.25) < 0.5, String(last(crest.tracks.location)[1]));
  const strips = scene.layers.filter(layer => layer.fill && String(layer.fill.from).toLowerCase() === '#ff11113b');
  assert.ok(strips.length >= 2);
  assert.ok(strips.flatMap(strip => strip.tracks.scale || []).every(key => !(key.v[0] > 2 && key.v[0] < 2.08)), 'faixa da largura do painel');
});

test('buildLineupScene: marca cada camada com o dado', () => {
  const lines = lineupLines(team('4-2-3-1'));
  const { scene } = buildLineupScene(base, { lines });
  const named = [];
  const roles = {};
  const walk = layers => layers.forEach(layer => {
    if (layer.lineupRole === 'name' && !layer.pitchSlotName) named.push(layer.player.name);
    if (layer.lineupRole) roles[layer.lineupRole] = (roles[layer.lineupRole] || 0) + 1;
    if (layer.scene) walk(layer.scene.layers);
  });
  walk(scene.layers.filter(layer => layer.label !== 'Escalação'));
  assert.deepEqual(named, ['J1', 'J2', 'J3', 'J4', 'J5', 'J6', 'J7', 'J8', 'J9', 'J10', 'J11']);
  for (const role of ['teamName', 'formation', 'crest', 'coachPhoto', 'coachName', 'pitch', 'benchTitle', 'benchPanel']) assert.equal(roles[role], 1, role);
  // Campo: 11 marcadores, cada um com o jogador e a posição calculada.
  const pitch = scene.layers.find(layer => layer.label === 'Escalação');
  const markers = pitch.scene.layers.filter(layer => layer.pitchSlot != null);
  assert.equal(markers.length, 11);
  const spots = lineupPitch(lines);
  markers.forEach(marker => {
    const spot = spots[marker.pitchSlot];
    assert.deepEqual(plain(marker.tracks.location[0].v.slice(0, 2)), [960 + spot.x, 540 + spot.y]);
  });
});

const { benchLayout, model3LineupSnapshot } = window.Placar;

test('fitBenchName: nome cabe na coluna (encolhe, depois só o sobrenome, depois corta com …)', () => {
  const { fitBenchName } = window.Placar;
  const measure = (text, size) => text.length * size * 0.5;
  assert.deepEqual(plain(fitBenchName('Dudu', 200, measure)), { text: 'DUDU', size: 20 });
  assert.deepEqual(plain(fitBenchName('Bryan Sant Ana', 120, measure)), { text: 'BRYAN SANT ANA', size: 17 });
  const long = fitBenchName('Marcelo Gabriel Leal Souza Búfalo', 120, measure);
  assert.equal(long.text, 'BÚFALO');
  const cut = fitBenchName('Wenderson Rodrigues do Nascimento Galenooooooooooooooo', 90, measure);
  assert.ok(cut.text.endsWith('…'));
  assert.ok(measure(long.text, long.size) <= 120);
  assert.ok(measure(cut.text, cut.size) <= 90, 'cortado cabe');
});

test('benchLayout: 1 coluna até 12, 2 colunas até 24, páginas acima', () => {
  assert.deepEqual(plain(benchLayout(12)), { columns: 1, pages: [[0, 12]] });
  assert.deepEqual(plain(benchLayout(13)), { columns: 2, pages: [[0, 13]] });
  assert.deepEqual(plain(benchLayout(24)), { columns: 2, pages: [[0, 24]] });
  assert.deepEqual(plain(benchLayout(25)), { columns: 2, pages: [[0, 24], [24, 25]] });
  assert.deepEqual(plain(benchLayout(0)), { columns: 1, pages: [] });
});

test('retrato da escalação: técnico e reservas obedecem às opções da cena', () => {
  const game = {
    teams: { home: { name: 'Flamengo', abbr: 'FLA', crest: 'data:escudo', primary: '#ff1e1e' }, away: { name: 'Palmeiras', abbr: 'PAL', crest: '', primary: '#0a9e2a' } },
    lineups: {
      home: { formation: '', coach: 'Filipe Luís', coachPhoto: 'data:tecnico', ...team('', null, { bench: [{ number: '12', name: 'Matheus Cunha' }, { number: '', name: '' }] }) },
      away: { formation: '4-3-3', coach: '', ...team('4-3-3') }
    }
  };
  const home = model3LineupSnapshot(game, 'home', {});
  assert.equal(home.name, 'FLAMENGO');
  assert.equal(home.abbr, 'FLA');
  assert.equal(home.crest, 'data:escudo');
  assert.equal(home.formation, '4-4-2');
  assert.deepEqual(counts(home.lines), [1, 4, 4, 2]);
  assert.deepEqual(plain(home.bench.map(player => player.name)), ['Matheus Cunha']);
  assert.deepEqual(plain(home.benchLayout), { columns: 1, pages: [[0, 1]] });
  assert.deepEqual(plain(home.coach), { name: 'Filipe Luís', photo: 'data:tecnico' });
  assert.equal(home.colors.light, window.Placar.model3TeamColors('#ff1e1e', 'home').light);
  const hidden = model3LineupSnapshot(game, 'home', { showCoach: false, showBench: false });
  assert.equal(hidden.coach, null);
  assert.deepEqual(plain(hidden.bench), []);
  assert.equal(model3LineupSnapshot(game, 'away', {}).coach, null);
  assert.equal(model3LineupSnapshot(game, 'away', {}).formation, '4-3-3');
});

// Controlador: canvas falso, imagens falsas (URL com "quebrada" falha) e tempo acelerado 100×.
function loadLineupController() {
  const context2d = new Proxy({}, { get: (target, name) => name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
    : name === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 7 })
      : name === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
  const canvas = () => ({ width: 0, height: 0, getContext: () => context2d });
  class FakeImage {
    set src(value) { this._src = value; setTimeout(() => { if (/quebrada/.test(value)) { if (this.onerror) this.onerror(); } else { this.width = 100; this.height = 120; this.naturalWidth = 100; this.complete = true; if (this.onload) this.onload(); } }, 1); }
    get src() { return this._src; }
  }
  const win = { PlacarModel3: { canvas: () => canvas(), fontHooks: { font: () => 'Arial', weight: () => '' } } };
  const box = { window: win, document: { createElement: canvas }, Image: FakeImage, performance, requestAnimationFrame: fn => setTimeout(fn, 4), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise, JSON, Date };
  vm.createContext(box);
  for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/model3-lineup-scene.js', 'public/js/overlay-model3-lineup.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), box, { filename: file });
  }
  win.PlacarModel3Lineup.setTimeScale(0.01);
  return win;
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function snapshotFor(win, formation = '4-2-3-1', bench = 0, photo = '') {
  const lineup = { ...team(formation), formation, coach: 'Técnico', coachPhoto: '', bench: Array.from({ length: bench }, (_, index) => ({ number: String(20 + index), name: `R${index + 1}` })) };
  lineup.starters.forEach(player => { player.photo = photo; });
  return win.Placar.model3LineupSnapshot({ teams: { home: { name: 'Casa', abbr: 'CAS', primary: '#ff1e1e' } }, lineups: { home: lineup } }, 'home', {});
}
async function watchParts(lineup, total) {
  const seen = [];
  for (let elapsed = 0; elapsed < total; elapsed += 4) {
    const state = lineup.debug();
    const key = state.active ? `${state.team}:${state.kind}` : 'fim';
    if (seen[seen.length - 1] !== key) seen.push(key);
    if (!state.active) break;
    await wait(4);
  }
  return seen;
}

test('controlador automático: goleiro, linhas e quadro; termina chamando onEnd', async () => {
  const win = loadLineupController();
  let ended = 0;
  win.PlacarModel3Lineup.start([snapshotFor(win)], 'sequence', true, () => { ended += 1; });
  assert.deepEqual(await watchParts(win.PlacarModel3Lineup, 900), ['0:gk', '0:line', '0:board', 'fim']);
  assert.equal(ended, 1);
});

test('controlador manual: para em cada parte e Avançar passa; no fim chama onEnd', async () => {
  const win = loadLineupController();
  const lineup = win.PlacarModel3Lineup;
  let ended = 0;
  lineup.start([snapshotFor(win, '4-3-3')], 'sequence', false, () => { ended += 1; });
  const kinds = [];
  for (let step = 0; step < 5; step += 1) {
    await wait(150);
    assert.equal(lineup.debug().paused, true, `parada ${step}`);
    kinds.push(`${lineup.debug().kind}${lineup.debug().part}`);
    lineup.advance();
  }
  await wait(150);
  assert.deepEqual(kinds, ['gk0', 'line1', 'line2', 'line3', 'board4']);
  assert.equal(lineup.debug().active, false);
  assert.equal(ended, 1);
});

test('controlador: dois times em sequência e apresentação só do quadro', async () => {
  const win = loadLineupController();
  win.PlacarModel3Lineup.start([snapshotFor(win), snapshotFor(win, '4-4-2')], 'board', true, () => {});
  assert.deepEqual(await watchParts(win.PlacarModel3Lineup, 600), ['0:board', '1:board', 'fim']);
});

test('controlador: Ocultar no meio de uma linha faz fade; no quadro toca a saída', async () => {
  const win = loadLineupController();
  const lineup = win.PlacarModel3Lineup;
  let ended = 0;
  lineup.start([snapshotFor(win)], 'sequence', false, () => { ended += 1; });
  await wait(120);
  lineup.advance();
  await wait(120);
  assert.equal(lineup.debug().kind, 'line');
  lineup.stop();
  assert.equal(lineup.debug().fading, true);
  await wait(60);
  assert.equal(ended, 1);
  assert.equal(lineup.debug().active, false);
  lineup.start([snapshotFor(win)], 'board', false, () => { ended += 1; });
  await wait(120);
  lineup.stop();
  assert.equal(lineup.debug().fading, false);
  assert.equal(lineup.debug().kind, 'board');
  await wait(60);
  assert.equal(ended, 2);
});

test('foto quebrada vira silhueta; sem foto também', async () => {
  const win = loadLineupController();
  const lineup = win.PlacarModel3Lineup;
  const silhouette = lineup.imageFor('');
  assert.ok(silhouette);
  assert.equal(lineup.imageFor('https://exemplo/quebrada.png'), silhouette);
  await wait(20);
  assert.equal(lineup.imageFor('https://exemplo/quebrada.png'), silhouette);
  lineup.imageFor('https://exemplo/boa.png');
  await wait(20);
  assert.notEqual(lineup.imageFor('https://exemplo/boa.png'), silhouette);
});

test('reservas com 25 nomes: duas páginas no quadro; Avançar troca a página antes de sair', async () => {
  const win = loadLineupController();
  const lineup = win.PlacarModel3Lineup;
  lineup.start([snapshotFor(win, '4-2-3-1', 25)], 'board', false, () => {});
  await wait(150);
  assert.equal(lineup.debug().benchPage, 0);
  lineup.advance();
  await wait(30);
  assert.equal(lineup.debug().benchPage, 1);
  assert.equal(lineup.debug().active, true);
  lineup.advance();
  await wait(150);
  assert.equal(lineup.debug().active, false);
});

// Ligação placar ↔ escalação (overlay), com placar e escalação falsos.
function loadLink(seed = true) {
  const calls = [];
  let lineupEnd = null;
  const model3 = {
    hide(done) { calls.push('hide'); if (done) done(); },
    suspend(on) { calls.push(`suspend:${on}`); },
    playGoal(side, before, after) { calls.push(`goal:${side}:${before}-${after}`); }
  };
  const lineup = {
    start(snapshots, presentation, auto, onEnd) { calls.push(`start:${snapshots.map(item => item.side).join('+')}:${presentation}:${auto}`); lineupEnd = onEnd; },
    stop(immediate) { calls.push(`stop:${Boolean(immediate)}`); const end = lineupEnd; lineupEnd = null; if (end) end(); },
    advance() { calls.push('advance'); },
    setAuto(auto) { calls.push(`auto:${auto}`); },
    finish() { const end = lineupEnd; lineupEnd = null; if (end) end(); }
  };
  const box = { window: { Placar: window.Placar, PlacarModel3: model3, PlacarModel3Lineup: lineup }, Math, Number, String, Object, Array, JSON };
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(projectRoot, 'public/js/model3-lineup-link.js'), 'utf8'), box);
  let done = 0;
  const link = box.window.PlacarModel3LineupLink.create({ onDone: () => { calls.push('done'); done += 1; } });
  const game = { id: 'game_1', teams: { home: { name: 'Casa' }, away: { name: 'Fora' } }, lineups: { home: team('4-4-2'), away: team('4-3-3') } };
  // Primeira leitura ao abrir o overlay: só anota o pedido que já estava no estado.
  if (seed) link.update({ enabled: false, playId: 0 }, game, 'tv');
  return { link, calls, lineup, game, doneCount: () => done };
}

test('ligação: escalação tira o placar e devolve no fim', () => {
  const { link, calls, lineup, game } = loadLink();
  link.update({ enabled: true, playId: 1, mode: 'both', presentation: 'starters' }, game, 'tv');
  assert.deepEqual(plain(calls), ['hide', 'suspend:true', 'start:home+away:sequence:true']);
  assert.equal(link.busy(), true);
  lineup.finish();
  assert.deepEqual(plain(calls.slice(3)), ['suspend:false', 'done']);
  assert.equal(link.busy(), false);
  // Mesmo playId não recomeça.
  link.update({ enabled: true, playId: 1, mode: 'both' }, game, 'tv');
  assert.equal(calls.length, 5);
});

test('ligação: gol durante a escalação toca depois que o placar volta', () => {
  const { link, calls, lineup, game } = loadLink();
  assert.equal(link.goal('home', 0, 1), false);
  link.update({ enabled: true, playId: 2, mode: 'home', presentation: 'bench', auto: false }, game, 'tv');
  assert.equal(calls[2], 'start:home:board:false');
  assert.equal(link.goal('away', 0, 1), true);
  lineup.finish();
  assert.deepEqual(plain(calls.slice(3)), ['suspend:false', 'done', 'goal:away:0-1']);
});

test('ligação: Ocultar sai com animação; Avançar e Automático repassam; trocar modelo ou jogo encerra sem animação', () => {
  const { link, calls, game } = loadLink();
  link.update({ enabled: true, playId: 3, mode: 'home', advanceId: 0, auto: true }, game, 'tv');
  link.update({ enabled: true, playId: 3, mode: 'home', advanceId: 7, auto: true }, game, 'tv');
  link.update({ enabled: true, playId: 3, mode: 'home', advanceId: 7, auto: false }, game, 'tv');
  link.update({ enabled: false, playId: 3, mode: 'home', advanceId: 7, auto: false }, game, 'tv');
  assert.deepEqual(plain(calls.slice(3)), ['advance', 'auto:false', 'stop:false', 'suspend:false', 'done']);
  link.update({ enabled: true, playId: 4, mode: 'home' }, game, 'tv');
  link.update({ enabled: true, playId: 4, mode: 'home' }, game, 'standard');
  assert.equal(calls[calls.length - 3], 'stop:true');
  link.update({ enabled: true, playId: 5, mode: 'home' }, game, 'tv');
  link.update({ enabled: true, playId: 5, mode: 'home' }, { ...game, id: 'game_2' }, 'tv');
  assert.equal(calls[calls.length - 3], 'stop:true');
});

test('ligação: ao abrir o overlay, a escalação já ligada não recomeça sozinha', () => {
  const { link, calls, game } = loadLink(false);
  link.update({ enabled: true, playId: 9, mode: 'home' }, game, 'tv');
  assert.deepEqual(plain(calls), []);
  link.update({ enabled: true, playId: 10, mode: 'home' }, game, 'tv');
  assert.equal(calls[2], 'start:home:sequence:true');
});

test('quadro final: número do campo centrado no quadradinho e "RESERVAS" na margem da lista', () => {
  const texts = [];
  const context2d = new Proxy({}, { get: (target, name) => name in target ? target[name] : name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
    : name === 'measureText' ? text => ({ width: 20, actualBoundingBoxLeft: 6, actualBoundingBoxRight: 14, actualBoundingBoxAscent: 7 })
      : name === 'createLinearGradient' ? () => ({ addColorStop() {} })
        : name === 'fillText' ? (text, x) => texts.push([String(text), x]) : () => {}, set: (target, name, value) => { target[name] = value; return true; } });
  const canvas = () => ({ width: 0, height: 0, getContext: () => context2d });
  const win = { PlacarModel3: { canvas: () => canvas(), fontHooks: { font: () => 'Arial', weight: () => '' } } };
  const box = { window: win, document: { createElement: canvas }, Image: class {}, performance, requestAnimationFrame: fn => setTimeout(fn, 4), cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, Math, Number, String, Object, Array, Map, Set, Promise, JSON, Date };
  vm.createContext(box);
  for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/model3-lineup-scene.js', 'public/js/overlay-model3-lineup.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), box, { filename: file });
  const snapshot = snapshotFor(win, '4-3-3', 2);
  snapshot.lines[0][0].number = '10';
  const parts = win.PlacarModel3Lineup.drawAt(snapshot, 1e9);
  texts.length = 0;
  win.PlacarModel3Lineup.drawAt(snapshot, parts[parts.length - 1].hold);
  // Quadradinho 1 px à esquerda do texto no pacote (968,9 × 969,9, texto em escala 0,139) e tinta 4 px à direita do ponto.
  const number = texts.find(([text]) => text === '10');
  assert.ok(number, texts.map(([text]) => text).join('|'));
  assert.ok(Math.abs(number[1] - (-1 / 0.139 - 4)) < 0.2, String(number[1]));
  const title = texts.find(([text]) => text === 'RESERVAS');
  assert.ok(Math.abs(title[1] - (-100 + 26)) < 0.01, String(title[1]));
});

test('quadro final: coluna dos reservas na mesma altura das outras (no pacote ela entra 5,3 px abaixo e vai subindo)', () => {
  const lines = lineupLines(team('4-3-3'));
  const { scene } = buildLineupScene(base, { lines });
  const panel = scene.layers.find(layer => layer.lineupRole === 'benchPanel');
  assert.deepEqual(plain(panel.liftKeys).map(key => key[1]), [-5.3, -0.9]);
  assert.equal(window.PlacarModel3LineupScene.liftAt(panel.liftKeys, panel.liftKeys[0][0] - 500), -5.3);
  assert.equal(window.PlacarModel3LineupScene.liftAt(panel.liftKeys, panel.liftKeys[1][0] + 500), -0.9);
  const lifted = scene.layers.filter(layer => layer.liftY);
  assert.deepEqual([...lifted].map(layer => layer.lineupRole || layer.label).sort(), ['benchBar', 'benchTitle'].sort());
  const bar = lifted.find(layer => layer.lineupRole === 'benchBar');
  const title = lifted.find(layer => layer.lineupRole === 'benchTitle');
  assert.equal(bar.liftY, -5.3);
  assert.equal(title.liftY, -20);
});
