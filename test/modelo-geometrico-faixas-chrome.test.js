'use strict';

// Faixas do Modelo Geométrico no navegador: entrada do gol (barras, primeira barra que sobe e estica, texto), medidas
// do SVG, posição pelas Cenas, gol da central virando faixa (depois da animação do placar), VAR parado até a decisão
// e saída com o placar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 56000 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-faixa-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-faixa-perfil-'));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const call = async (pathname, body) => (await fetch(`${origin}${pathname}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
let server;
let browser;
const killTree = child => {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
  else child.kill();
};
test.after(() => { killTree(browser); killTree(server); });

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
const strips = geo => geo.run('window.PlacarGeoStrips.debug()');
const box = (geo, selector) => geo.run(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(v => Math.round(v * 10) / 10); })()`);
const near = (actual, expected, label) => actual.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) <= 2, `${label}: ${actual} ≈ ${expected}`));
// Faixa feita pelas regras com o jogo do estado (no navegador).
const play = (type, data) => `(async () => { const st = await (await fetch('/api/state')).json(); const g = st.games.items.find(item => item.id === 'game_1'); window.PlacarGeoStripRules.fromEvent({ id: 1, gameId: g.id, type: '${type}', minute: "21'", data: ${JSON.stringify(data)} }, g, {}).forEach(window.PlacarGeoStrips.play); return true; })()`;

test('Geométrico: faixa do gol, posição, gol da central, VAR parado e saída', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const geo = await open();
  await wait(4500);
  await geo.run(play('goal', { side: 'home', scorer: { number: '9', name: 'Pedro' } }));
  await wait(300);
  assert.equal((await strips(geo)).showing, 'goal');
  assert.equal(await geo.run("document.querySelectorAll('.gs-bar').length"), 15, '16 barras com a primeira');
  await wait(2100);
  near(await box(geo, '.gs-lead'), [60.3, 895.8, 764.5, 184.2], 'primeira barra subiu e esticou');
  near(await box(geo, '.gs-bar'), [108.05, 940.6, 48.25, 139.4], 'segunda barra');
  assert.equal(await geo.run("getComputedStyle(document.querySelector('.gs-bar')).backgroundColor"), await geo.run("(async () => { const st = await (await fetch('/api/state')).json(); const c = window.PlacarGeoStripRules.teamColors(st.games.items.find(i => i.id === 'game_1').teams.home)[1]; const d = document.createElement('div'); d.style.color = c; document.body.appendChild(d); const v = getComputedStyle(d).color; d.remove(); return v; })()"), 'cor do time');
  assert.equal(await geo.run("document.querySelector('.gs-text').textContent"), "PEDRO 21'");
  const text = await box(geo, '.gs-text');
  assert.ok(text[0] + text[2] <= 60.3 + 764.5, `texto cabe (${text})`);
  assert.ok((await geo.run("document.querySelector('.gs-top-text').textContent")).length > 0, 'nome do time em cima');

  // Time de cor clara (branco): o texto por cima das barras ganha contorno preto para aparecer no branco.
  await geo.run("(() => { window.PlacarGeoStrips.clear(); window.PlacarGeoStrips.play({ key: 'goal', kind: 'goal', colors: ['#000000', '#ffffff'], top: 'REAL MADRID', line: 'MBAPPÉ 58', lines: [], card: '', photo: '', hold: 6000 }); return true; })()");
  await wait(2300);
  assert.notEqual(await geo.run("getComputedStyle(document.querySelector('.gs-text')).webkitTextStrokeWidth"), '0px', 'contorno no time claro');
  await geo.run("(() => { window.PlacarGeoStrips.clear(); window.PlacarGeoStrips.play({ key: 'goal', kind: 'goal', colors: ['#000000', '#c3281e'], top: 'FLAMENGO', line: 'PEDRO 21', lines: [], card: '', photo: '', hold: 6000 }); return true; })()");
  await wait(300);
  assert.equal(await geo.run("getComputedStyle(document.querySelector('.gs-text')).webkitTextStrokeWidth"), '0px', 'cor viva: sem contorno');
  await wait(2000);

  // Posição pelas Cenas.
  await patchScene({ stripX: 100, stripY: -50 });
  await wait(700);
  near(await box(geo, '.gs-lead'), [160.3, 845.8, 764.5, 184.2], 'faixa deslocada');
  await geo.run('window.PlacarGeoStrips.clear()');
  await patchScene({ stripX: 0, stripY: 0 });

  // Gol pela central (autor no painel): vira faixa.
  let state = await call('/api/state');
  await call('/api/patch', { visual: { scorerShow: { id: Date.now(), side: 'home', withGoal: true, number: '9', name: 'Pedro' } }, games: { ...state.games, items: state.games.items.map(game => game.id === 'game_1' ? { ...game, match: { ...game.match, scoreHome: (Number(game.match.scoreHome) || 0) + 1 } } : game) } });
  await wait(1200);
  // Primeiro a animação do gol no placar; a faixa do autor espera e entra depois.
  assert.equal(await geo.run('window.PlacarGeometrico.debug().phase'), 'goal', 'gol no placar');
  assert.deepEqual([(await strips(geo)).showing, (await strips(geo)).queue], [null, 1], 'faixa espera');
  await wait(5300);
  assert.equal((await strips(geo)).showing, 'goal', 'gol da central vira faixa depois');
  await geo.run('window.PlacarGeoStrips.clear()');

  // VAR checando fica no ar; a decisão tira.
  await geo.run(play('var', { phase: 'check', kind: 'check', motive: 'Possível pênalti', side: 'home' }));
  await wait(8500);
  assert.equal((await strips(geo)).showing, 'varCheck', 'checagem continua');
  assert.equal(await geo.run("document.querySelector('.gs-text').textContent"), 'CHECANDO POSSÍVEL PÊNALTI');
  await geo.run(play('var', { phase: 'decision', side: 'home', decision: 'penaltyAwarded' }));
  await wait(1000);
  assert.equal((await strips(geo)).showing, 'varDecision');

  // Placar retirado: a faixa sai.
  await call('/api/patch', { visual: { scoreboardVisible: false } });
  await wait(1500);
  assert.deepEqual([(await strips(geo)).showing, (await strips(geo)).live], [null, false]);
  geo.ws.close();
});
