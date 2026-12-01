'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const os = require('node:os');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const deckIcons = require(path.join(root, 'deck-icons'));
const streamDeckPlugin = require(path.join(root, 'stream-deck-plugin'));
const botoes = require(path.join(root, 'botoes'));

function loadDeckRules() {
  const window = {};
  const ctx = vm.createContext({ window, Math, Date, Number, String, Object, Array, Set, Map, JSON });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'deck.js'), 'utf8'), ctx, { filename: 'deck.js' });
  return window.PlacarDeckRules;
}

test('deck-icons gera PNG 144x144 válido no tema SporTV e pasta Ampligame 6 teclas', () => {
  const png = deckIcons.renderIconForCommand(
    { id: 'gol-casa', label: 'Gol casa' },
    { game: { homeAbbr: 'FLA', homeName: 'Flamengo', homeColor: '#e6233f', scoreHome: 2 } }
  );
  assert.equal(png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), true);
  assert.equal(png.readUInt32BE(16), 144);
  assert.equal(png.readUInt32BE(20), 144);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-icons-'));
  try {
    const out = deckIcons.writeAmpligameIcons(tmp, botoes.COMMANDS);
    assert.equal(out.count, botoes.COMMANDS.length);
    assert.equal(fs.existsSync(path.join(out.quickFolder, '01-Gol-Casa.png')), true);
    assert.equal(fs.existsSync(path.join(out.quickFolder, '06-Salvar-Replay.png')), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('stream-deck-plugin gera pasta .sdPlugin completa sem dependências externas', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-sd-'));
  try {
    const out = streamDeckPlugin.writeStreamDeckPlugin({
      folder: tmp,
      port: 4567,
      key: '0123456789abcdef0123456789abcdef',
      commands: botoes.COMMANDS
    });
    assert.equal(fs.existsSync(path.join(out.folder, 'manifest.json')), true);
    assert.equal(fs.existsSync(path.join(out.folder, 'plugin.js')), true);
    assert.equal(fs.existsSync(path.join(out.folder, 'pi.html')), true);
    assert.equal(fs.existsSync(path.join(out.folder, 'imgs', 'plugin-icon.png')), true);
    const manifest = JSON.parse(fs.readFileSync(path.join(out.folder, 'manifest.json'), 'utf8'));
    assert.equal(manifest.CodePath, 'plugin.js');
    assert.equal(manifest.Nodejs.Version, '20');
    assert.ok(manifest.Actions.length >= 4);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('PlacarDeckRules: layouts, troca de teclas e apresentação ao vivo', () => {
  const rules = loadDeckRules();
  const def = rules.defaultDeck();
  assert.equal(def.layout, '5x3');
  assert.equal(rules.visibleKeys(def.pages[0], '3x2', botoes.COMMANDS).length, 6);
  assert.equal(rules.visibleKeys(def.pages[0], '5x3', botoes.COMMANDS).length, 15);
  assert.equal(rules.visibleKeys(def.pages[0], '8x4', botoes.COMMANDS).length, 32);

  const swapped = rules.swapKeys(def.pages[0].keys, 0, 1);
  assert.equal(swapped[0].command, 'gol-fora');
  assert.equal(swapped[1].command, 'gol-casa');

  const artOnAir = rules.keyPresentation(
    { command: 'arte-table', label: 'Tabela', accent: '' },
    { id: 'arte-table', label: 'Arte Tabela', key: 'tableShow' },
    { onAir: ['tableShow'], scoreboardVisible: true, game: {} }
  );
  assert.equal(artOnAir.cls, 'is-air');
  assert.equal(artOnAir.badge, 'NO AR');
});

test('servidor: endpoints de deck, ícones, plugin e persistência de mesa.deck mantendo .vbs', async () => {
  const port = 48321;
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-deck-srv-'));
  const srv = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      NO_OPEN: '1',
      NO_WINDOWS_FEEDER: '1',
      PLACAR_DISCOVERY_PORT: String(port + 1),
      PLACAR_DATA_ROOT: dataRoot
    },
    stdio: 'ignore'
  });
  const base = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let i = 0; i < 60 && !ready; i += 1) {
      await new Promise(r => setTimeout(r, 150));
      try { ready = (await fetch(`${base}/api/state`)).ok; } catch {}
    }
    assert.equal(ready, true);

    // 1. Mantém criação dos arquivos .vbs funcionando
    const filesRes = await (await fetch(`${base}/api/botoes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'files' })
    })).json();
    assert.ok(filesRes.count >= 40);

    // 2. Gera ícones SporTV e plugin Stream Deck
    const iconsRes = await (await fetch(`${base}/api/botoes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'icons' })
    })).json();
    assert.equal(iconsRes.count, botoes.COMMANDS.length);

    const pluginRes = await (await fetch(`${base}/api/botoes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'plugin' })
    })).json();
    assert.equal(pluginRes.uuid, 'com.placarstudio.live');

    // 3. Consulta chave via address e valida /api/botoes/estado e /api/botoes/icone/:id
    const addrRes = await (await fetch(`${base}/api/botoes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'address', id: 'gol-casa' })
    })).json();
    const key = new URL(addrRes.address).searchParams.get('chave');

    const badIcon = await fetch(`${base}/api/botoes/icone/gol-casa?chave=errada`);
    assert.equal(badIcon.status, 403);

    const okIcon = await fetch(`${base}/api/botoes/icone/gol-casa?chave=${key}`);
    assert.equal(okIcon.status, 200);
    assert.equal(okIcon.headers.get('content-type'), 'image/png');
    const iconBuf = Buffer.from(await okIcon.arrayBuffer());
    assert.equal(iconBuf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), true);

    // 4. /api/deck/run dispara gol-casa e /api/deck/estado reflete 1 x 0
    const runRes = await (await fetch(`${base}/api/deck/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'gol-casa' })
    })).json();
    assert.equal(runRes.ok, true);

    const deckState = await (await fetch(`${base}/api/deck/estado`)).json();
    assert.equal(deckState.game.scoreHome, 1);

    // 5. Persistência de mesa.deck via /api/patch
    const patchRes = await fetch(`${base}/api/patch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mesa: {
          deck: {
            layout: '3x2',
            pages: [{ id: 'p1', name: 'D6', keys: [{ id: 'k1', command: 'gol-casa', label: 'Gol!', accent: '#4fe3ec' }] }]
          }
        }
      })
    });
    assert.equal(patchRes.ok, true);
    const saved = await (await fetch(`${base}/api/deck/estado`)).json();
    assert.equal(saved.deck.layout, '3x2');
    assert.equal(saved.deck.pages[0].name, 'D6');
    assert.equal(saved.deck.pages[0].keys[0].label, 'Gol!');
  } finally {
    srv.kill();
    await new Promise(r => setTimeout(r, 250));
    fs.rmSync(dataRoot, { recursive: true, force: true });
  }
});
