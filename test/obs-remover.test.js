'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
function load() {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/obs-remover.js'), 'utf8'), vm.createContext({ window, Math, JSON, Number, String, Object, Array, Set, Promise, TextEncoder, btoa, Uint8Array, crypto: globalThis.crypto }));
  return window.PlacarObsRemoverRules;
}
const plain = value => JSON.parse(JSON.stringify(value));

test('Remover placar: recorte fica dentro da foto e de onde copiar começa embaixo (ou em cima, ou do lado)', () => {
  const R = load();
  const size = { w: 1280, h: 720 };
  assert.deepEqual(plain(R.clampRect({ x: -20, y: 700, w: 300, h: 80 }, size)), { x: 0, y: 640, w: 300, h: 80 });
  assert.deepEqual(plain(R.clampRect({ x: 10, y: 10, w: 1, h: 2 }, size)), { x: 10, y: 10, w: 4, h: 4 });
  assert.deepEqual(plain(R.defaultOffset({ x: 104, y: 30, w: 218, h: 84 }, size)), { dx: 0, dy: 92 });
  assert.deepEqual(plain(R.defaultOffset({ x: 104, y: 600, w: 218, h: 84 }, size)), { dx: 0, dy: -92 });
  assert.deepEqual(plain(R.defaultOffset({ x: 1000, y: 10, w: 200, h: 700 }, size)), { dx: -208, dy: 0 });
});

test('Remover placar: configuração do filtro usa os nomes do shader e volta igual do OBS', () => {
  const R = load();
  const shader = fs.readFileSync(path.join(root, 'public/obs/remover-placar.shader'), 'utf8');
  for (const name of ['Esquerda', 'Topo', 'Largura', 'Altura', 'Arredondado', 'Suave', 'DeslocX', 'DeslocY', 'Modo']) assert.match(shader, new RegExp(`uniform (float|int) ${name}<`), name);
  const cut = { name: 'Remover placar 1', enabled: true, x: 104, y: 30, w: 218, h: 84, radius: 6, soft: 8, dx: 0, dy: 92, mode: 0 };
  const settings = plain(R.filterSettings(cut, 'SHADER'));
  assert.equal(settings.shader_text, 'SHADER');
  assert.equal(settings.from_file, false);
  assert.equal(settings.override_entire_effect, false);
  assert.equal(R.filterSettings(cut).shader_text, undefined, 'só números quando não manda o shader');
  assert.deepEqual(plain(R.cutFromFilter({ filterName: 'Remover placar 1', filterKind: 'shader_filter', filterEnabled: true, filterSettings: settings })), cut);
  assert.equal(R.cutFromFilter({ filterName: 'Cor', filterKind: 'color_filter_v2', filterSettings: {} }), null, 'filtros dos outros ficam de fora');
  assert.equal(R.nextName([{ name: 'Remover placar 1' }, { name: 'Remover placar 3' }]), 'Remover placar 2');
});

test('Remover placar: autenticação do obs-websocket v5', async () => {
  const R = load();
  const sha = text => crypto.createHash('sha256').update(text).digest('base64');
  const expected = sha(sha('senha123' + 'SALT') + 'CHALLENGE');
  assert.equal(await R.authString('senha123', 'SALT', 'CHALLENGE'), expected);
});

test('Remover placar: página no painel com o script, o CSS e o shader servido em public/obs', () => {
  const html = fs.readFileSync(path.join(root, 'public/control.html'), 'utf8');
  for (const piece of ['data-page-target="obsremove"', 'id="obsRemoverPage"', 'js/obs-remover.js', 'css/obs-remover.css', 'id="obsStage"']) assert.ok(html.includes(piece), piece);
  assert.ok(fs.existsSync(path.join(root, 'public/obs/remover-placar.shader')));
});
