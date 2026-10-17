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

test('lineupPitch: 4-2-3-1 igual ao pacote; 4-3-3 dentro do campo sem sobreposição', () => {
  assert.deepEqual(plain(lineupPitch(lineupLines(team('4-2-3-1')))), [
    { x: 0, y: 0 },
    { x: -220, y: -91 }, { x: -99, y: -85 }, { x: 72, y: -85 }, { x: 189, y: -91 },
    { x: -99, y: -266 }, { x: 72, y: -266 },
    { x: -208, y: -442 }, { x: -17, y: -411 }, { x: 179, y: -442 },
    { x: -17, y: -555 }
  ]);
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
