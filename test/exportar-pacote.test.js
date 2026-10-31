'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { readZip } = require('./zip-reader');

const projectRoot = path.resolve(__dirname, '..');
const port = 47000 + Math.floor(Math.random() * 1000);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-pacote-test-'));
const ROOT = 'Placar-Studio-Live/';
let child;
let download;
let files;

function serverEnv(serverPort, extra = {}) {
  return { ...process.env, PORT: String(serverPort), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DISCOVERY_PORT: String(serverPort + 1), ...extra };
}

async function waitFor(base) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const response = await fetch(`${base}/api/state`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Servidor não iniciou para os testes.');
}

async function json(url, options) {
  const response = await fetch(`${origin}${url}`, options);
  assert.equal(response.ok, true, `${url} retornou ${response.status}`);
  return response.json();
}

function patch(body) {
  return json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

function tinyWav() {
  const data = Buffer.alloc(800);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8); head.write('fmt ', 12);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(8000, 24);
  head.writeUInt32LE(8000, 28); head.writeUInt16LE(1, 32); head.writeUInt16LE(8, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

test.before(async () => {
  child = spawn(process.execPath, ['server.js'], { cwd: projectRoot, env: serverEnv(port, { PLACAR_DATA_ROOT: dataRoot }), stdio: ['ignore', 'pipe', 'pipe'] });
  await waitFor(origin);
  await json('/api/reset', { method: 'POST' });
  const sent = await (await fetch(`${origin}/api/tracks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'X-Track-Name': encodeURIComponent('Trilha Pacote'), 'X-Track-Ext': '.wav' },
    body: tinyWav()
  })).json();
  const state = await json('/api/state');
  await patch({
    catalog: { ...state.catalog, tracks: [{ id: sent.id, name: sent.name, file: sent.file }], defaultTrackId: sent.id, teams: [{ id: 'time_pacote', name: 'Time Pacote' }] },
    officialNames: ['Árbitro Pacote']
  });
  download = await fetch(`${origin}/api/export/package`);
  files = readZip(Buffer.from(await download.arrayBuffer()));
});

test.after(() => {
  if (child && !child.killed) child.kill('SIGTERM');
  fs.rmSync(dataRoot, { recursive: true, force: true });
});

test('cabeçalhos do download', () => {
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-type'), /^application\/zip/);
  assert.match(download.headers.get('content-disposition'), /attachment; filename="Placar-Studio-Live-\d+\.\d+\.\d+-pacote-\d{4}-\d{2}-\d{2}\.zip"/);
});

test('arquivos que entram', () => {
  for (const name of ['server.js', 'zip-export.js', 'remote-panel-tunnel.js', 'public/control.html', 'runtime/node.exe', 'node_modules/ws/package.json', 'data/default-state.json', 'data/state.json', 'LEIA-ME.txt', 'INICIAR-PLACAR.bat']) {
    assert.ok(files.has(ROOT + name), `falta ${name}`);
  }
  assert.ok([...files.keys()].some(name => name.startsWith(`${ROOT}data/trilhas/`)), 'falta a trilha');
});

test('arquivos que não entram', () => {
  const names = [...files.keys()];
  for (const name of names) {
    assert.ok(name.startsWith(ROOT), name);
    for (const blocked of ['test/', 'docs/', 'android-app/', '.git', '.superpowers/', 'data/windows-feeder-profile/']) {
      assert.ok(!name.startsWith(ROOT + blocked), `não devia ter ${name}`);
    }
    assert.ok(!name.endsWith('server.pid') && !name.endsWith('state.json.tmp'), name);
  }
});

test('state.json limpo', () => {
  const packaged = JSON.parse(files.get(`${ROOT}data/state.json`).toString('utf8'));
  const defaults = JSON.parse(fs.readFileSync(path.join(projectRoot, 'data', 'default-state.json'), 'utf8'));
  assert.ok(packaged.catalog.teams.some(team => team.name === 'Time Pacote'));
  assert.ok(packaged.catalog.tracks.length >= 1);
  assert.ok(packaged.officialNames.includes('Árbitro Pacote'));
  assert.deepEqual(packaged.remote.devices, []);
  assert.equal(packaged.remote.enabled, false);
  assert.equal(packaged.events, undefined);
  assert.deepEqual(packaged.games, defaults.games);
});

test('pedido do túnel recusado', async () => {
  const response = await fetch(`${origin}/api/export/package`, { headers: { 'x-placar-remote-panel': '1' } });
  assert.equal(response.status, 403);
});

test('programa extraído abre sozinho', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-pacote-extraido-'));
  const otherPort = 48000 + Math.floor(Math.random() * 1000);
  let extracted;
  try {
    for (const [name, data] of files) {
      const target = path.join(dir, ...name.split('/'));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, data);
    }
    const programRoot = path.join(dir, 'Placar-Studio-Live');
    const env = serverEnv(otherPort);
    delete env.PLACAR_DATA_ROOT;
    extracted = spawn(path.join(programRoot, 'runtime', 'node.exe'), ['server.js'], { cwd: programRoot, env, stdio: ['ignore', 'pipe', 'pipe'] });
    await waitFor(`http://127.0.0.1:${otherPort}`);
    const state = await (await fetch(`http://127.0.0.1:${otherPort}/api/state`)).json();
    assert.ok(state.catalog.teams.some(team => team.name === 'Time Pacote'));
  } finally {
    if (extracted && !extracted.killed) {
      extracted.kill('SIGTERM');
      await new Promise(resolve => extracted.once('exit', resolve));
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
