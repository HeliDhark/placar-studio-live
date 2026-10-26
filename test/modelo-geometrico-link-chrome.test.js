'use strict';

// Modelo Geométrico ligado ao overlay: entrada pela cena, botão abrir (campo open da cena), reabrir aberto parado,
// gol trocando o número e a cena voltando ao Modelo 3 — tudo pelo servidor, como o painel faz.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 55200 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-link-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-link-perfil-'));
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

const connect = async url => {
  const ws = new WebSocket(url);
  await new Promise(resolve => ws.once('open', resolve));
  let id = 0;
  const pending = new Map();
  ws.on('message', message => { const data = JSON.parse(message); if (pending.has(data.id)) { pending.get(data.id)(data.result); pending.delete(data.id); } });
  const cdp = (method, params = {}) => new Promise(resolve => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  return { ws, cdp, run: async expression => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value };
};
// Sobe o servidor de teste (porta própria) com a cena 1 no Modelo Geométrico e o placar no ar; abre a cena no navegador.
async function open() {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) { try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {} await wait(100); }
  await patchScene({ template: 'geometrico', gameId: 'game_1' });
  await call('/api/patch', { visual: { scoreboardVisible: true } });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1920,1080', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) { try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {} await wait(100); }
  const geo = await connect(page.webSocketDebuggerUrl);
  await geo.cdp('Page.navigate', { url: `${origin}/overlay.html?visual=visual_1` });
  return geo;
}

// Muda campos do placar da cena 1.
async function patchScene(change) {
  const state = await call('/api/state');
  await call('/api/patch', { visuals: { ...state.visuals, items: state.visuals.items.map((scene, index) => index === 0 ? { ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, ...change } } } : scene) } });
}
const debug = geo => geo.run('window.PlacarGeometrico.debug()');

test('cena → Geométrico: entrada, abrir pelo botão, reabrir aberto parado, gol e troca de modelo', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const geo = await open();
  await wait(4500);
  let state = await debug(geo);
  assert.deepEqual([state.shown, state.phase, state.open], [true, 'idle', false], 'entrou compacto');
  assert.equal(await geo.run('Boolean(window.PlacarModel3.debug().active)'), false, 'Modelo 3 fora');

  // Botão "Abrir placar": o campo open do placar da cena.
  await patchScene({ open: true });
  await wait(600);
  assert.deepEqual([(await debug(geo)).open, (await debug(geo)).phase], [true, 'opening']);
  await wait(1200);
  assert.equal((await debug(geo)).phase, 'idle');

  // Reabrir a cena (OBS): aparece aberto, parado, sem a entrada.
  await geo.cdp('Page.reload');
  await wait(1500);
  state = await debug(geo);
  assert.deepEqual([state.shown, state.open, state.phase], [true, true, 'idle'], 'aberto parado');
  assert.equal(await geo.run("document.querySelectorAll('.geo-crest-wrap:not([hidden]) .geo-ring').length"), 0, 'sem os contornos da entrada');

  // Gol: número novo.
  state = await call('/api/state');
  const before = state.games.items.find(game => game.id === 'game_1').match.scoreHome || 0;
  await call('/api/patch', { games: { ...state.games, items: state.games.items.map(game => game.id === 'game_1' ? { ...game, match: { ...game.match, scoreHome: before + 1 } } : game) } });
  await wait(1000);
  assert.equal((await debug(geo)).home, before + 1);

  // Cena trocada para o Modelo 3: o Geométrico some.
  await patchScene({ template: 'tv' });
  await wait(1500);
  assert.equal((await debug(geo)).shown, false);
  assert.equal(await geo.run('Boolean(window.PlacarModel3.debug().active)'), true, 'Modelo 3 de volta');
  geo.ws.close();
});
