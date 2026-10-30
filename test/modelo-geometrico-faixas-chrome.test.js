'use strict';

// Faixas do Modelo Geométrico coladas embaixo do placar no navegador:
// entrada (bloco branco desce, escudo/bola/VAR, barrinhas nas cores do time sobem, barra preta desliza da esquerda),
// medidas contra o SVG, posição pelas Cenas, gol da central virando faixa (depois da animação do placar),
// cartões (amarelo, vermelho, segundo amarelo), substituição, VAR parado até a decisão e saída reversa.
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
const strips = geo => geo.run('window.PlacarGeoStrips.debug()');
const box = (geo, selector) => geo.run(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(v => Math.round(v * 10) / 10); })()`);
const near = (actual, expected, label) => actual.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) <= 2, `${label}: ${actual} ≈ ${expected}`));
// Faixa feita pelas regras com o jogo do estado (no navegador).
const play = (type, data) => `(async () => { const st = await (await fetch('/api/state')).json(); const g = st.games.items.find(item => item.id === 'game_1'); window.PlacarGeoStripRules.fromEvent({ id: 1, gameId: g.id, type: '${type}', minute: "21'", data: ${JSON.stringify(data)} }, g, {}).forEach(window.PlacarGeoStrips.play); return true; })()`;

test('Geométrico: faixa colada no placar (gol, cartões, substituição, VAR, posição e saída)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const geo = await open();
  await wait(4500);
  await geo.run(play('goal', { side: 'home', scorer: { number: '9', name: 'Pedro' } }));
  await wait(250);
  assert.equal((await strips(geo)).showing, 'goal');
  assert.equal(await geo.run("document.querySelectorAll('.gs-bar').length"), 10, '10 barrinhas nas cores do time');
  await wait(1400);
  near(await box(geo, '.gs-strip'), [54.1, 171.9, 336.7, 84.5], 'faixa colada sob o relógio do placar');
  near(await box(geo, '.gs-white'), [54.1, 171.9, 84.6, 84.5], 'bloco branco à esquerda');
  near(await box(geo, '.gs-black'), [138.7, 171.9, 252.2, 84.5], 'barra preta à direita');
  assert.ok(await geo.run("Boolean(document.querySelector('.gs-ball svg'))"), 'bola no bloco branco no autor do gol');
  assert.equal(await geo.run("document.querySelector('.gs-top-text').textContent"), 'AUTOR');
  assert.equal(await geo.run("document.querySelector('.gs-text').textContent"), 'PEDRO - 9');
  const text = await box(geo, '.gs-text');
  assert.ok(text[0] + text[2] <= 54.13 + 336.74, `texto cabe (${text})`);

  // Segundo amarelo: dois cartões sobrepostos e NOME - Nº.
  await geo.run('window.PlacarGeoStrips.clear(); window.PlacarGeoStrips.setLive(true)');
  await geo.run(play('card', { side: 'home', type: 'secondYellow', number: '27', name: 'Bruno Henrique' }));
  await wait(1500);
  assert.equal(await geo.run("document.querySelector('.gs-top-text').textContent"), 'SEGUNDO AMARELO');
  assert.equal(await geo.run("document.querySelectorAll('.gs-card').length"), 2, 'dois cartões no segundo amarelo');
  assert.equal(await geo.run("document.querySelector('.gs-text').textContent"), 'BRUNO HENRIQUE - 27');

  // Substituição: duas setas SVG (entra verde, sai vermelho) e dois nomes.
  await geo.run('window.PlacarGeoStrips.clear(); window.PlacarGeoStrips.setLive(true)');
  await geo.run(play('sub', { events: [{ side: 'home', pairs: [{ inName: 'De Arrascaeta', outName: 'Bruno Henrique' }] }] }));
  await wait(1500);
  assert.equal(await geo.run("document.querySelector('.gs-top-text').textContent"), 'SUBSTITUIÇÃO');
  assert.deepEqual(await geo.run("[...document.querySelectorAll('.gs-text.is-sub')].map(n => n.textContent)"), ['DE ARRASCAETA', 'BRUNO HENRIQUE']);

  // Posição pelas Cenas (stripX / stripY).
  await patchScene({ stripX: 100, stripY: 30 });
  await wait(700);
  near(await box(geo, '.gs-strip'), [154.1, 201.9, 336.7, 84.5], 'faixa deslocada');
  await geo.run('window.PlacarGeoStrips.clear(); window.PlacarGeoStrips.setLive(true)');
  await patchScene({ stripX: 0, stripY: 0 });

  // Gol pela central (autor no painel): vira faixa depois da animação do placar.
  const state = await call('/api/state');
  await call('/api/patch', { visual: { scorerShow: { id: Date.now(), side: 'home', withGoal: true, number: '9', name: 'Pedro' } }, games: { ...state.games, items: state.games.items.map(game => game.id === 'game_1' ? { ...game, match: { ...game.match, scoreHome: (Number(game.match.scoreHome) || 0) + 1 } } : game) } });
  await wait(1200);
  assert.equal(await geo.run('window.PlacarGeometrico.debug().phase'), 'goal', 'gol no placar');
  assert.deepEqual([(await strips(geo)).showing, (await strips(geo)).queue], [null, 1], 'faixa espera');
  await wait(5300);
  assert.equal((await strips(geo)).showing, 'goal', 'gol da central vira faixa depois');
  await geo.run('window.PlacarGeoStrips.clear(); window.PlacarGeoStrips.setLive(true)');

  // VAR checando fica no ar (VAR no bloco branco); a decisão tira.
  await geo.run(play('var', { phase: 'check', kind: 'check', motive: 'Possível pênalti', side: 'home' }));
  await wait(8000);
  assert.equal((await strips(geo)).showing, 'varCheck', 'checagem continua');
  assert.equal(await geo.run("document.querySelector('.gs-var-label').textContent"), 'VAR');
  assert.equal(await geo.run("document.querySelector('.gs-top-text').textContent"), 'CHECAGEM');
  assert.equal(await geo.run("document.querySelector('.gs-text').textContent"), 'POSSÍVEL PÊNALTI');
  await geo.run(play('var', { phase: 'decision', side: 'home', decision: 'penaltyAwarded' }));
  await wait(1200);
  assert.equal((await strips(geo)).showing, 'varDecision');

  // Placar retirado: a faixa sai.
  await call('/api/patch', { visual: { scoreboardVisible: false } });
  await wait(1500);
  assert.deepEqual([(await strips(geo)).showing, (await strips(geo)).live], [null, false]);
  geo.ws.close();
});
