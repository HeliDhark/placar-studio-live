'use strict';

// Escalação do Modelo Linha pelo módulo da cena (auto): telas por linha com fotos/silhueta, luva no goleiro e cartões
// do jogo, depois a lista com o campo; a barra sai e volta.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 53300 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-escalacao-auto-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-escalacao-auto-perfil-'));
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


// Sobe o servidor de teste (porta própria) com a cena 1 no Modelo Linha e a barra no ar; abre a cena no navegador.
async function open() {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) { try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {} await wait(100); }
  const state = await call('/api/state');
  const visuals = state.visuals.items.map((scene, index) => index === 0 ? { ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, template: 'linha', gameId: 'game_1' } } } : scene);
  await call('/api/patch', { visuals: { ...state.visuals, items: visuals }, visual: { scoreboardVisible: true } });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1920,1080', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) { try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {} await wait(100); }
  const linha = await connect(page.webSocketDebuggerUrl);
  await linha.cdp('Page.navigate', { url: `${origin}/overlay.html?visual=visual_1` });
  await wait(3500);
  return linha;
}

// Faixa feita pelas regras, com o jogo do estado (no navegador).
const make = (type, data) => `(async () => { const st = await (await fetch('/api/state')).json(); const g = st.games.items.find(item => item.id === 'game_1'); return window.PlacarLinhaStripRules.fromEvent({ id: 1, gameId: g.id, type: '${type}', minute: "10'", data: ${JSON.stringify(data)} }, g, { events: [] }); })()`;
const play = (type, data) => `(async () => { (await ${make(type, data)}).forEach(strip => window.PlacarLinhaStrips.play(strip)); return true; })()`;
const debug = linha => linha.run('window.PlacarLinhaStrips.debug()');

const patchVisual = visual => call('/api/patch', { visual });
const lineupStep = linha => linha.run('window.PlacarLinhaLineup.debug().step');
const starters = [['1', 'Rossi', 'GK'], ['2', 'Varela', 'DF'], ['4', 'Léo Ortiz', 'DF'], ['3', 'Léo Pereira', 'DF'], ['6', 'Ayrton Lucas', 'DF'], ['13', 'Wesley', 'DF'], ['5', 'Pulgar', 'MF'], ['8', 'Gerson', 'MF'], ['10', 'Arrascaeta', 'MF'], ['9', 'Pedro', 'FW'], ['11', 'Cebolinha', 'FW']]
  .map(([number, name, position]) => ({ catalogPlayerId: '', number, name, position, photo: '', captain: false, yellowCards: 0 }));
// Esquema 5-5: goleiro, defesa e ataque (três telas), para o teste caber no tempo.
async function setup(linha, module) {
  let state = await call('/api/state');
  await call('/api/patch', { games: { ...state.games, items: state.games.items.map(game => game.id === 'game_1' ? { ...game, lineups: { ...game.lineups, home: { ...game.lineups.home, formation: '5-5', starters, bench: [], coach: 'Filipe Luís' } } } : game) } });
  await patchVisual({ cardShow: { id: Date.now(), side: 'home', type: 'yellow', number: '3', name: 'Léo Pereira' } });
  await wait(800);
  state = await call('/api/state');
  await call('/api/patch', { visuals: { ...state.visuals, items: state.visuals.items.map((item, index) => index === 0 ? { ...item, modules: { ...item.modules, lineup: { ...(item.modules.lineup || {}), enabled: true, gameId: 'game_1', mode: 'home', presentation: 'board', showBench: false, showCoach: false, auto: true, advanceId: 0, ...module, playId: Date.now() } } } : item) } });
}
const patchLineup = async change => {
  const state = await call('/api/state');
  await call('/api/patch', { visuals: { ...state.visuals, items: state.visuals.items.map((item, index) => index === 0 ? { ...item, modules: { ...item.modules, lineup: { ...item.modules.lineup, ...change } } } : item) } });
};

test('escalação automática: goleiro com luva, defesa com cartão, ataque, lista com campo; a barra volta', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const linha = await open();
  await setup(linha, { auto: true });
  await wait(2200);
  assert.equal(await linha.run('window.PlacarLinha.debug().shown'), false, 'barra fora');
  assert.equal(await lineupStep(linha), 'GOLEIRO');
  assert.equal(await linha.run("document.querySelectorAll('.linha-screen .ll-glove').length"), 1);
  assert.equal(await linha.run("document.querySelectorAll('.linha-screen .ll-silhouette').length"), 1, 'sem foto: silhueta');
  await wait(6200);
  assert.equal(await lineupStep(linha), 'DEFESA');
  assert.equal(await linha.run("document.querySelectorAll('.linha-screen .ll-photo-card').length"), 5);
  const bounds = await linha.run("(() => { const r = [...document.querySelectorAll('.linha-screen .ll-photo-card')].map(n => n.getBoundingClientRect()); return [Math.min(...r.map(x => x.left)), Math.max(...r.map(x => x.right))]; })()");
  assert.ok(bounds[0] >= 0 && bounds[1] <= 1920, `linha de 5 cabe na tela (${bounds})`);
  assert.equal(await linha.run("document.querySelectorAll('.linha-screen .ll-card').length"), 1, 'cartão do Léo Pereira');
  await wait(5600);
  assert.equal(await lineupStep(linha), 'ATAQUE');
  await wait(5500);
  assert.equal(await lineupStep(linha), 'LISTA');
  assert.equal(await linha.run("document.querySelectorAll('.linha-screen .ll-dot').length"), 11);
  const offCenter = await linha.run("(() => { const field = document.querySelector('.ll-field').getBoundingClientRect(); return Math.max(...[...document.querySelectorAll('.ll-player')].map(p => { const d = p.querySelector('.ll-dot').getBoundingClientRect(); return Math.abs(d.left + d.width / 2 - field.left - parseFloat(p.style.left)); })); })()");
  assert.ok(offCenter <= 2, `número no centro do lugar (desvio ${offCenter})`);
  assert.equal(await linha.run("document.querySelectorAll('.linha-screen .ll-row').length"), 11);
  await wait(11500);
  assert.equal(await lineupStep(linha), null);
  assert.equal(await linha.run('window.PlacarLinha.debug().shown'), true, 'barra de volta');
  linha.ws.close();
});
