'use strict';

// Trilhas de gol no OBS: o overlay toca a trilha do lado no gol (só acontecimentos novos, só cenas com playTracks).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 55700 + Math.floor(Math.random() * 300);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-trilhas-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-trilhas-perfil-'));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const call = async (pathname, body) => (await fetch(`${origin}${pathname}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
let server;
let browser;
const killTree = child => {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
  else child.kill();
};
test.after(() => { killTree(browser); killTree(server); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {} });

// WAV mínimo de 20 s (silêncio, 8 kHz mono 8 bits): longo o bastante para continuar tocando durante o teste.
function wav() {
  const rate = 8000;
  const data = Buffer.alloc(rate * 20, 128);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate, 28); head.writeUInt16LE(1, 32); head.writeUInt16LE(8, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
const upload = async name => (await fetch(`${origin}/api/tracks`, { method: 'POST', headers: { 'X-Track-Name': encodeURIComponent(name), 'X-Track-Ext': 'wav' }, body: wav() })).json();

const connect = async url => {
  const ws = new WebSocket(url);
  await new Promise(resolve => ws.once('open', resolve));
  let id = 0;
  const pending = new Map();
  ws.on('message', message => { const data = JSON.parse(message); if (pending.has(data.id)) { pending.get(data.id)(data.result); pending.delete(data.id); } });
  const cdp = (method, params = {}) => new Promise(resolve => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  return { ws, cdp, run: async expression => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value };
};

let page;
let homeFile;
let awayFile;
async function setGame(change) {
  const state = await call('/api/state');
  await call('/api/patch', { games: { ...state.games, items: state.games.items.map(game => game.id === 'game_1' ? change(game) : game) } });
}
const scoreKey = side => (side === 'home' ? 'scoreHome' : 'scoreAway');
const addGoal = (side, delta) => setGame(game => ({ ...game, match: { ...game.match, [scoreKey(side)]: Math.max(0, (game.match[scoreKey(side)] || 0) + delta) } }));
const debug = () => page.run('window.PlacarTracks.debug()');
let showId = 100;
const trackShow = async (action, side) => { showId += 1; await call('/api/patch', { visual: { trackShow: { id: showId, action, side } } }); };
const setScenePlay = async value => {
  const state = await call('/api/state');
  await call('/api/patch', { visuals: { ...state.visuals, items: state.visuals.items.map((scene, index) => index === 0 ? { ...scene, playTracks: value } : scene) } });
};

async function open(url) {
  await page.cdp('Page.navigate', { url });
  await wait(1500);
}

test('prepara servidor, trilhas e navegador', { skip: !browserPath && 'sem Chrome/Edge', timeout: 60000 }, async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) { try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {} await wait(100); }
  const home = await upload('Casa');
  const away = await upload('Visitante');
  homeFile = home.file;
  awayFile = away.file;
  const state = await call('/api/state');
  // Dois times no catálogo, cada um com a sua trilha; o jogo 1 usa os dois (modo padrão: trilha do time).
  const teams = [
    { id: 'team_casa', name: 'Casa', abbr: 'CAS', goalTrack: { id: home.id, file: home.file } },
    { id: 'team_fora', name: 'Fora', abbr: 'FOR', goalTrack: { id: away.id, file: away.file } }
  ];
  await call('/api/patch', { catalog: { ...state.catalog, teams } });
  await setGame(game => ({ ...game, teams: { home: { ...game.teams.home, catalogTeamId: 'team_casa', trackChoice: { mode: 'team' } }, away: { ...game.teams.away, catalogTeamId: 'team_fora', trackChoice: { mode: 'team' } } } }));
  await call('/api/patch', { visual: { scoreboardVisible: true, trackVolume: 80 } });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--autoplay-policy=no-user-gesture-required', '--no-first-run', '--window-size=1920,1080', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: 'ignore' });
  let target = null;
  for (let attempt = 0; attempt < 60 && !target; attempt += 1) { try { target = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {} await wait(100); }
  page = await connect(target.webSocketDebuggerUrl);
  const check = await call('/api/state');
  assert.equal(check.catalog.teams.find(team => team.id === 'team_casa').goalTrack.file, homeFile, 'catálogo guardou a trilha do time');
  assert.equal(check.visuals.items[0].playTracks, true, 'cena 1 com a chave ligada');
});

test('gol toca a trilha do lado na cena com a chave', { skip: !browserPath && 'sem Chrome/Edge', timeout: 60000 }, async () => {
  await open(`${origin}/overlay.html?visual=visual_1`);
  assert.equal((await debug()).playing, false, 'nada tocando ao abrir');
  await addGoal('home', 1);
  await wait(1200);
  const state = await debug();
  assert.ok(state.src.endsWith(homeFile), `tocou a da casa (${state.src})`);
  assert.equal(state.playing, true);
  assert.ok(Math.abs(state.volume - 0.8) < 0.01, `volume ${state.volume}`);
});

test('gol anulado e ■ param; ▶ toca a do lado', { skip: !browserPath && 'sem Chrome/Edge', timeout: 60000 }, async () => {
  await addGoal('home', -1);
  await wait(1200);
  assert.equal((await debug()).playing, false, 'gol anulado parou');
  await trackShow('play', 'away');
  await wait(1200);
  const state = await debug();
  assert.ok(state.src.endsWith(awayFile), `tocou a do visitante (${state.src})`);
  assert.equal(state.playing, true);
  await trackShow('stop', 'away');
  await wait(1200);
  assert.equal((await debug()).playing, false, '■ parou');
});

test('trilha só pelos botões: o gol não toca, o ▶ toca', { skip: !browserPath && 'sem Chrome/Edge', timeout: 60000 }, async () => {
  await call('/api/patch', { visual: { trackAuto: false } });
  await wait(600);
  await addGoal('home', 1);
  await wait(1200);
  assert.equal((await debug()).playing, false, 'gol em silêncio');
  await trackShow('play', 'home');
  await wait(1200);
  assert.ok((await debug()).playing && (await debug()).src.endsWith(homeFile), '▶ tocou');
  await trackShow('stop', 'home');
  await call('/api/patch', { visual: { trackAuto: true } });
  await addGoal('home', -1);
  await wait(1200);
});

test('cena sem a chave não toca', { skip: !browserPath && 'sem Chrome/Edge', timeout: 60000 }, async () => {
  await setScenePlay(false);
  await wait(800);
  await addGoal('home', 1);
  await wait(1200);
  assert.equal((await debug()).playing, false);
  await trackShow('play', 'home');
  await wait(1200);
  assert.equal((await debug()).playing, false, 'nem o ▶ do painel');
});

test('não toca gol antigo ao abrir', { skip: !browserPath && 'sem Chrome/Edge', timeout: 60000 }, async () => {
  await setScenePlay(true);
  await addGoal('away', 1); // gol feito antes de abrir
  await wait(500);
  await open(`${origin}/overlay.html?visual=visual_1`);
  await wait(800);
  assert.equal((await debug()).playing, false, 'gol antigo não toca');
});
