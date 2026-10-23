'use strict';

// Nomes longos na escalação: cada nome do campo cabe no espaço até o vizinho da mesma linha e, quando o nome
// completo precisaria encolher demais, entra só o sobrenome (como nos gráficos da TV).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const window = {};
const sandbox = { window, Date, Math, JSON, Number, String, Object, Array, Set, Map };
vm.createContext(sandbox);
for (const file of ['public/js/common.js', 'public/js/model3-timelines.js', 'public/js/model3-render.js', 'public/js/model3-lineup-scene.js']) {
  vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
}
const { lineupLines, shortPlayerName } = window.Placar;
const { buildLineupScene } = window.PlacarModel3LineupScene;
const { drawScene } = window.PlacarModel3Render;
const base = window.PlacarModel3Timelines.escalacao;

function team(formation, counts) {
  const starters = [];
  for (const [position, amount] of counts) for (let i = 0; i < amount; i += 1) starters.push({ number: String(starters.length + 1), name: `Jogador ${starters.length + 1}`, position, photo: '' });
  return { formation, starters, bench: [] };
}

function pitchNames(scene) {
  const names = [];
  const walk = layers => layers.forEach(layer => {
    if (layer.lineupRole === 'name' && layer.pitchSlotName) names.push(layer);
    if (layer.scene) walk(layer.scene.layers);
  });
  walk(scene.layers);
  return names;
}

test('campo: cada nome tem o espaço até o vizinho da mesma linha (linha de 5 é mais apertada)', () => {
  const { scene } = buildLineupScene(base, { lines: lineupLines(team('5-3-2', [['GK', 1], ['DF', 5], ['MF', 3], ['FW', 2]])) });
  const names = pitchNames(scene);
  assert.equal(names.length, 11);
  const defenders = names.filter(layer => layer.player && layer.player.position === 'DF');
  const forwards = names.filter(layer => layer.player && layer.player.position === 'FW');
  assert.ok(defenders.every(layer => layer.slotSpan === 102), 'linha de 5: 102 px entre centros (menos que os 110 px do nome)');
  assert.ok(forwards.every(layer => layer.slotSpan > defenders[0].slotSpan), 'dupla de ataque tem mais espaço');
  const keeper = names.find(layer => layer.player && layer.player.position === 'GK');
  assert.equal(keeper.slotSpan, null, 'goleiro sozinho na linha: sem vizinho');
});

test('sobrenome: nome curto para a TV, com partículas e sufixos', () => {
  assert.equal(shortPlayerName('NAHUEL TENAGLIA'), 'TENAGLIA');
  assert.equal(shortPlayerName('YOUSSEF ENRIQUEZ'), 'ENRIQUEZ');
  assert.equal(shortPlayerName('VIRGIL VAN DIJK'), 'VAN DIJK');
  assert.equal(shortPlayerName('VINÍCIUS JÚNIOR'), 'VINÍCIUS JÚNIOR');
  assert.equal(shortPlayerName('ROGÉRIO CENI FILHO'), 'CENI FILHO');
  assert.equal(shortPlayerName('NEYMAR'), 'NEYMAR');
});

test('desenho: nome que encolheria demais vira o nome curto, no tamanho normal', () => {
  const texts = [];
  const ctx = new Proxy({}, { get: (target, name) => name in target ? target[name]
    : name === 'measureText' ? text => ({ width: String(text).length * 10, actualBoundingBoxAscent: 7 })
      : name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
        : name === 'fillText' ? text => texts.push({ text: String(text), font: target.font }) : () => {},
  set: (target, name, value) => { target[name] = value; return true; } });
  const layer = { id: 1, kind: 'text', start: 0, end: 1000, tracks: {}, text: { content: 'NOME', size: 10, align: 'center', wrap: 300 } };
  const scene = { width: 1920, height: 1080, duration: 1000, layers: [layer] };
  const bind = name => ({ text: () => name, fitWidth: () => 100, shortText: (item, content) => shortPlayerName(content), font: () => 'Arial', weight: () => '' });
  drawScene(ctx, scene, 500, bind('NAHUEL TENAGLIA'));
  assert.equal(texts[0].text, 'TENAGLIA', 'nome longo: sobrenome');
  texts.length = 0;
  drawScene(ctx, scene, 500, bind('LUCAS BOYÉ'));
  assert.equal(texts[0].text, 'LUCAS BOYÉ', 'nome que cabe fica inteiro');
});
