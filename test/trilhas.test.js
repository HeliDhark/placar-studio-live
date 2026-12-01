'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const port = 47000 + Math.floor(Math.random() * 1000);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-trilhas-test-'));
const tracksDir = path.join(dataRoot, 'trilhas');
let child;

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`${origin}/api/state`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 75));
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

// WAV mínimo gerado aqui: cabeçalho de 44 bytes e um décimo de segundo de silêncio.
function tinyWav() {
  const data = Buffer.alloc(800);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8); head.write('fmt ', 12);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(8000, 24);
  head.writeUInt32LE(8000, 28); head.writeUInt16LE(1, 32); head.writeUInt16LE(8, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

function upload(bytes, name, ext) {
  return fetch(`${origin}/api/tracks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'X-Track-Name': encodeURIComponent(name), 'X-Track-Ext': ext },
    body: bytes
  });
}

const trackFiles = () => (fs.existsSync(tracksDir) ? fs.readdirSync(tracksDir) : []);

test.before(async () => {
  child = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await waitForServer();
});

test.after(() => {
  if (child && !child.killed) child.kill('SIGTERM');
  fs.rmSync(dataRoot, { recursive: true, force: true });
});

test.beforeEach(async () => {
  await json('/api/reset', { method: 'POST' });
});

test('envia, serve e remove uma trilha', async () => {
  const wav = tinyWav();
  const response = await upload(wav, 'Gol do Flamengo é bom', '.wav');
  assert.equal(response.status, 200);
  const sent = await response.json();
  assert.match(sent.id, /^trk_[0-9a-f]+$/);
  assert.equal(sent.name, 'Gol do Flamengo é bom');
  assert.equal(sent.file, `${sent.id}.wav`);
  assert.deepEqual(trackFiles(), [sent.file]);
  assert.equal((await json('/api/state')).catalog.tracks.length, 0, 'o envio não mexe no Banco');

  const served = await fetch(`${origin}/trilhas/${sent.file}`);
  assert.equal(served.status, 200);
  assert.match(served.headers.get('content-type'), /audio\/(x-)?wav/);
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), wav);
  assert.equal((await fetch(`${origin}/trilhas/..%2Fstate.json`)).status, 404);

  const state = await json('/api/state');
  await patch({
    catalog: {
      ...state.catalog,
      tracks: [{ id: sent.id, name: sent.name, file: sent.file }],
      defaultTrackId: sent.id,
      teams: [{ id: 'time_a', name: 'Time A', goalTrack: { id: sent.id, file: sent.file } }]
    },
    games: { items: [{ id: 'game_1', teams: { home: { trackChoice: { mode: 'general', trackId: sent.id, teamId: '' } } } }] }
  });
  const before = await json('/api/state');
  assert.equal(before.catalog.defaultTrackId, sent.id);
  assert.equal(before.catalog.teams[0].goalTrack.id, sent.id);
  assert.equal(before.games.items[0].teams.home.trackChoice.mode, 'general');

  const removal = await fetch(`${origin}/api/tracks/${sent.id}`, { method: 'DELETE' });
  assert.equal(removal.status, 200);
  assert.deepEqual(trackFiles(), []);
  assert.equal((await fetch(`${origin}/trilhas/${sent.file}`)).status, 404);
  const after = await json('/api/state');
  assert.deepEqual(after.catalog.tracks, []);
  assert.equal(after.catalog.defaultTrackId, '');
  assert.equal(after.catalog.teams[0].goalTrack, undefined);
  assert.deepEqual(after.games.items[0].teams.home.trackChoice, { mode: 'team', trackId: '', teamId: '' });
});

test('recusa arquivo grande ou extensão estranha', async () => {
  const bad = await upload(Buffer.from('MZ-nada-de-audio'), 'programa', '.exe');
  assert.equal(bad.status, 400);
  assert.deepEqual(trackFiles(), []);

  const big = await upload(Buffer.alloc(30 * 1024 * 1024 + 1024), 'enorme', '.wav');
  assert.equal(big.status, 413);
  assert.deepEqual(trackFiles(), []);

  const empty = await upload(Buffer.alloc(0), 'vazio', '.wav');
  assert.equal(empty.status, 400);
  assert.deepEqual(trackFiles(), []);
});

test('normaliza dados das trilhas', async () => {
  await patch({
    catalog: {
      tracks: [
        { id: 'trk_ab12', name: 'n'.repeat(200), file: 'trk_ab12.wav' },
        { id: 'trk_ab12', name: 'repetida', file: 'trk_ab12.wav' },
        { id: 'x', name: 'sem prefixo', file: '../fora.exe' }
      ],
      defaultTrackId: 'trk_inexistente'
    },
    games: { items: [{ id: 'game_1', teams: { home: { trackChoice: { mode: 'invalido', trackId: 'trk_ab12' } }, away: { trackChoice: { mode: 'other', trackId: 'trk_ab12', teamId: 'time_b' } } } }] },
    visual: { trackVolume: 300 }
  });
  const state = await json('/api/state');
  assert.equal(state.catalog.tracks.length, 1);
  assert.equal(state.catalog.tracks[0].name.length, 60);
  assert.equal(state.catalog.defaultTrackId, '');
  assert.equal(state.games.items[0].teams.home.trackChoice.mode, 'team');
  assert.equal(state.games.items[0].teams.away.trackChoice.mode, 'other');
  assert.equal(state.games.items[0].teams.away.trackChoice.teamId, 'time_b');
  assert.equal(state.visual.trackVolume, 100);
  assert.equal(state.visuals.items[0].playTracks, true);
  assert.equal(state.visuals.items[1].playTracks, false);

  await patch({ catalog: { ...state.catalog, defaultTrackId: 'trk_ab12' }, visual: { trackVolume: 'abc' } });
  const second = await json('/api/state');
  assert.equal(second.catalog.defaultTrackId, 'trk_ab12');
  assert.equal(second.visual.trackVolume, 80);
  assert.equal(second.visual.trackAuto, true, 'sozinha no gol é o padrão');
  await patch({ visual: { trackAuto: false } });
  assert.equal((await json('/api/state')).visual.trackAuto, false);
});

test('regra: qual trilha toca', () => {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl, setTimeout, clearTimeout, performance: { now: () => 1000 } });
  vm.runInContext(fs.readFileSync(path.join(projectRoot, 'public/js/common.js'), 'utf8'), context);
  const { resolveGoalTrack } = window.Placar;
  const catalog = {
    tracks: [{ id: 'trk_geral', name: 'Geral', file: 'trk_geral.mp3' }, { id: 'trk_padrao', name: 'Padrão', file: 'trk_padrao.mp3' }],
    defaultTrackId: 'trk_padrao',
    teams: [
      { id: 'a', name: 'Time A', goalTrack: { id: 'trk_a', file: 'trk_a.ogg' } },
      { id: 'b', name: 'Time B', goalTrack: { id: 'trk_b', file: 'trk_b.wav' } },
      { id: 'c', name: 'Time C' }
    ]
  };
  const game = (home, away) => ({ teams: { home, away } });
  const plain = { catalogTeamId: 'a' };
  assert.deepEqual(JSON.parse(JSON.stringify(resolveGoalTrack(game(plain, { catalogTeamId: 'b' }), 'home', catalog))), { url: '/trilhas/trk_a.ogg', name: 'Time A' }, 'do time');
  assert.equal(resolveGoalTrack(game(plain, { catalogTeamId: 'b' }), 'away', catalog).url, '/trilhas/trk_b.wav');
  assert.equal(resolveGoalTrack(game({ catalogTeamId: 'a', trackChoice: { mode: 'general', trackId: 'trk_geral' } }, plain), 'home', catalog).url, '/trilhas/trk_geral.mp3', 'geral');
  assert.equal(resolveGoalTrack(game({ catalogTeamId: 'a', trackChoice: { mode: 'other', teamId: 'b' } }, plain), 'home', catalog).url, '/trilhas/trk_b.wav', 'de outro time');
  assert.equal(resolveGoalTrack(game({ catalogTeamId: 'a', trackChoice: { mode: 'none' } }, plain), 'home', catalog), null, 'nenhuma');
  assert.equal(resolveGoalTrack(game({ catalogTeamId: 'c' }, plain), 'home', catalog).url, '/trilhas/trk_padrao.mp3', 'time sem trilha usa o padrão');
  assert.equal(resolveGoalTrack(game({ catalogTeamId: '' }, plain), 'home', catalog).url, '/trilhas/trk_padrao.mp3', 'sem time no Banco usa o padrão');
  assert.equal(resolveGoalTrack(game({ catalogTeamId: 'c', trackChoice: { mode: 'general', trackId: 'sumiu' } }, plain), 'home', catalog).url, '/trilhas/trk_padrao.mp3', 'geral que sumiu usa o padrão');
  assert.equal(resolveGoalTrack(game({ catalogTeamId: 'c' }, plain), 'home', { ...catalog, defaultTrackId: '' }), null, 'sem padrão');
  assert.equal(resolveGoalTrack(null, 'home', catalog), null);
});

test('pedido de tocar vira acontecimento track', async () => {
  await patch({ visual: { trackShow: { id: 1, action: 'play', side: 'away' } } });
  let events = (await json('/api/state')).events.items.filter(item => item.type === 'track');
  assert.equal(events.length, 1);
  assert.equal(events[0].data.action, 'play');
  assert.equal(events[0].data.side, 'away');
  await patch({ visual: { trackShow: { id: 2, action: 'stop' } } });
  events = (await json('/api/state')).events.items.filter(item => item.type === 'track');
  assert.equal(events.length, 2);
  assert.equal(events[1].data.action, 'stop');
});
