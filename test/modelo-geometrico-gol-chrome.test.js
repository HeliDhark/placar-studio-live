'use strict';

// Animação do gol do Modelo Geométrico: quadro gira e vira o escudo, escudo à esquerda, barra do time cobre o placar,
// GOL frenético, nome do time, fecha com o número novo; gol desfeito para; aberto só troca o número; faixa espera.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 57000 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-gol-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-gol-perfil-'));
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
  const visuals = state.visuals.items.map((scene, index) => index === 0 ? { ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, template: 'tv', gameId: 'game_1' } } } : scene);
  await call('/api/patch', { visuals: { ...state.visuals, items: visuals }, visual: { scoreboardVisible: false } });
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

// O placar é montado direto na página (a ligação com o overlay é outra etapa), com o jogo do estado.
const mount = "(async () => { const st = await (await fetch('/api/state')).json(); window.__game = st.games.items.find(i => i.id === 'game_1'); window.__game.teams.home = { ...window.__game.teams.home, abbr: 'FLA', name: 'Flamengo', primary: '#c3281e', secondary: '#000000', crest: '' }; window.__game.teams.away = { ...window.__game.teams.away, abbr: 'PAL', name: 'Palmeiras', primary: '#006437', secondary: '#ffffff', crest: '' }; window.__game.match = { ...window.__game.match, scoreHome: 2, scoreAway: 1, period: 'FIRST_HALF', clock: { seconds: 21 * 60 + 9, running: false, mode: 'countup', displayMode: 'continuous' } }; window.PlacarGeometrico.mount(document.getElementById('geoRoot')); window.PlacarGeometrico.render(window.PlacarGeometricoRules.geoSnapshot(window.__game), { x: 0, y: 0, scale: 1 }, true); return true; })()";
const rerender = (match, shown = true) => `(() => { window.__game.match = { ...window.__game.match, ...${JSON.stringify(match)} }; window.PlacarGeometrico.render(window.PlacarGeometricoRules.geoSnapshot(window.__game), { x: 0, y: 0, scale: 1 }, ${shown}); return true; })()`;
const box = (linha, selector) => linha.run(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(v => Math.round(v * 10) / 10); })()`);
const near = (actual, expected, label) => actual.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) <= 2, `${label}: ${actual} ≈ ${expected}`));

const phase = geo => geo.run('window.PlacarGeometrico.debug().phase');

test('Geométrico: animação do gol', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const geo = await open();
  await geo.run(mount);
  await wait(3600);
  assert.equal(await phase(geo), 'idle');
  // A faixa do autor espera o gol do placar terminar.
  await geo.run("(() => { window.PlacarGeoStrips.attach(document.getElementById('geoStripsRoot')); window.PlacarGeoStrips.setLive(true); return true; })()");

  // Gol da casa: o número muda por baixo, a animação mostra.
  await geo.run('window.PlacarGeometrico.goal("home")');
  await geo.run(rerender({ scoreHome: 3 }));
  await geo.run("(() => { window.PlacarGeoStrips.play({ key: 'goal', kind: 'goal', colors: ['#000000', '#c3281e'], top: 'FLAMENGO', line: 'PEDRO 21', lines: [], card: '', photo: '', hold: 1000 }); return true; })()");
  await wait(300);
  assert.equal(await phase(geo), 'goal');
  assert.equal((await geo.run('window.PlacarGeoStrips.debug()')).showing, null, 'faixa espera');
  // Barra preta atrás do quadro que gira (na altura dos blocos): sem vazio no meio.
  near(await box(geo, '.geo-goal-back'), [138.7, 52.53, 167.6, 74.4], 'barra atrás do giro');
  assert.equal(await geo.run("getComputedStyle(document.querySelector('.geo-goal-back')).visibility"), 'visible');
  await wait(1300);
  near(await box(geo, '.geo-goal-bar'), [54.13, 52.53, 336.74, 74.4], 'barra cobre o placar');
  const crest = await box(geo, '.geo-goal-crest');
  assert.ok(Math.abs(crest[0] - 54.13) <= 2, `escudo na ponta esquerda (${crest})`);
  const words = await geo.run("[...document.querySelectorAll('.geo-goal-word')].map(n => [n.textContent, n.getBoundingClientRect().left])");
  assert.ok(words.length >= 1 && words.every(([text]) => /GO+L/.test(text)), `GOL (${JSON.stringify(words)})`);
  assert.ok(Math.min(...words.map(([, left]) => left)) >= crest[0] + crest[2] + 10, `espaço entre escudo e texto (14 px, menos a tremida de até 3)`);
  await wait(2700);
  assert.match(await geo.run("[...document.querySelectorAll('.geo-goal-word')].map(n => n.textContent).join(' ')"), /FLAMENGO/, 'nome do time');
  const name = await geo.run("(() => { const bar = document.querySelector('.geo-goal-bar').getBoundingClientRect(); return [...document.querySelectorAll('.geo-goal-word')].every(n => n.getBoundingClientRect().right <= bar.right + 1); })()");
  // Texto centrado no espaço entre o escudo e o fim da barra (folga igual dos dois lados).
  const sides = await geo.run("(() => { const bar = document.querySelector('.geo-goal-bar').getBoundingClientRect(); const crest = document.querySelector('.geo-goal-crest').getBoundingClientRect(); const ws = [...document.querySelectorAll('.geo-goal-word')].map(n => n.getBoundingClientRect()); return [Math.min(...ws.map(r => r.left)) - crest.right, bar.right - Math.max(...ws.map(r => r.right))]; })()");
  assert.ok(Math.abs(sides[0] - sides[1]) <= 6 && sides[1] >= 10, `nome centrado (${sides})`);
  assert.ok(name, 'nome cabe na barra');
  await wait(2200);
  assert.deepEqual([await phase(geo), (await geo.run('window.PlacarGeometrico.debug()')).home], ['idle', 3]);
  assert.equal(await geo.run("getComputedStyle(document.querySelector('.geo-goal')).visibility"), 'hidden', 'camada do gol some');
  assert.equal(await geo.run("getComputedStyle(document.querySelector('.geo-goal-back')).visibility"), 'hidden', 'barra de trás some');
  assert.equal(await geo.run("document.querySelector('.geo-dig.home').textContent"), '3', 'número novo no quadro');
  await wait(300);
  assert.equal((await geo.run('window.PlacarGeoStrips.debug()')).showing, 'goal', 'faixa entra depois');
  await geo.run('window.PlacarGeoStrips.clear()');

  // Gol do visitante: escudo também à esquerda. Gol desfeito no meio: para e volta.
  await geo.run('window.PlacarGeometrico.goal("away")');
  await wait(1600);
  assert.ok(Math.abs((await box(geo, '.geo-goal-crest'))[0] - 54.13) <= 2, 'visitante: escudo à esquerda');
  await geo.run('window.PlacarGeometrico.cancelGoal()');
  await wait(900);
  assert.equal(await phase(geo), 'idle', 'gol desfeito volta');
  assert.equal(await geo.run("getComputedStyle(document.querySelector('.geo-goal')).visibility"), 'hidden');

  // Placar aberto: só troca o número.
  await geo.run('window.PlacarGeometrico.setOpen(true)');
  await wait(1500);
  await geo.run('window.PlacarGeometrico.goal("home")');
  await wait(200);
  assert.equal(await phase(geo), 'idle', 'aberto: sem animação');
  geo.ws.close();
});
