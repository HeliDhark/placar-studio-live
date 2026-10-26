'use strict';

// Modelo Linha no navegador de verdade: duas cenas abertas ao mesmo tempo (Linha e Modelo 3) recebem o mesmo gol da
// central e cada uma toca o seu; a barra mostra as peças certas nos formatos 90/45 e com acréscimo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 49400 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-linha-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-linha-perfil-'));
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

test('duas cenas (Linha e Modelo 3) tocam o mesmo gol; a barra segue formato e acréscimo', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) { try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {} await wait(100); }
  const state = await call('/api/state');
  const visuals = state.visuals.items.map((scene, index) => ({ ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, template: index === 0 ? 'linha' : 'tv', gameId: 'game_1' } } }));
  const items = state.games.items.map(game => game.id === 'game_1' ? { ...game, match: { ...game.match, period: 'FIRST_HALF', additionalTime: 0, clock: { ...game.match.clock, seconds: 600, running: false, displayMode: 'continuous' } } } : game);
  await call('/api/patch', { visuals: { ...state.visuals, items: visuals }, games: { ...state.games, items }, visual: { scoreboardVisible: true } });

  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1920,1080', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: 'ignore' });
  let first = null;
  for (let attempt = 0; attempt < 60 && !first; attempt += 1) { try { first = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {} await wait(100); }
  const second = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(`${origin}/overlay.html?visual=visual_2`)}`, { method: 'PUT' })).json();
  const linha = await connect(first.webSocketDebuggerUrl);
  const tv = await connect(second.webSocketDebuggerUrl);
  await linha.cdp('Page.navigate', { url: `${origin}/overlay.html?visual=visual_1` });
  await wait(3500);
  const pieces = () => linha.run(`(() => { const on = sel => document.querySelector(sel).dataset.on === '1'; return { shown: window.PlacarLinha.debug().shown, period: on('.lp-period'), added: on('.lp-added'), clock: document.querySelector('.lp-clock .lp-text').textContent, model3: Boolean(window.PlacarModel3.debug().active) }; })()`);
  assert.deepEqual(await pieces(), { shown: true, period: false, added: false, clock: '10:00', model3: false });
  await tv.run(`(() => { window.__calls = []; const m = window.PlacarModel3; const original = m.playGoal.bind(m); m.playGoal = (...args) => { window.__calls.push(args.join(',')); return original(...args); }; return true; })()`);

  // Formato 45 minutos com acréscimo: período e acréscimo aparecem.
  let now = await call('/api/state');
  await call('/api/patch', { games: { ...now.games, items: now.games.items.map(game => game.id === 'game_1' ? { ...game, match: { ...game.match, additionalTime: 4, clock: { ...game.match.clock, displayMode: 'period' } } } : game) } });
  await wait(1200);
  const withPeriod = await pieces();
  assert.deepEqual([withPeriod.period, withPeriod.added], [true, true]);
  assert.equal(await linha.run("document.querySelector('.lp-added .lp-text').textContent"), '+4');

  // Gol: a barra do Linha toca as faixas e a cena do Modelo 3 toca o gol dela.
  now = await call('/api/state');
  await call('/api/patch', { games: { ...now.games, items: now.games.items.map(game => game.id === 'game_1' ? { ...game, match: { ...game.match, scoreHome: 1 } } : game) } });
  await wait(1200);
  assert.equal(await linha.run('window.PlacarLinha.debug().playing'), true, 'Linha tocando o gol');
  assert.ok(await linha.run("document.querySelectorAll('.linha-goal .lg-stripe').length") >= 16, 'faixas finas: muitas faixas');
  await wait(600);
  const word = await linha.run("(() => { const w = document.querySelector('.linha-goal .lg-word'); return w ? { text: w.textContent, transform: w.style.transform } : null; })()");
  assert.match(word.text, /^GO{3,}L$/, 'mais O até a ponta');
  assert.equal(word.transform, '', 'sem esticar a letra');
  assert.deepEqual(await tv.run('window.__calls'), ['home,0,1']);
  await wait(3600);
  assert.deepEqual(await linha.run('window.PlacarLinha.debug().displayed'), { home: 1, away: 0 }, 'placar novo depois do gol');

  // Relógio: a pílula não muda de largura conforme os números (o "1" da Anton é estreito).
  const clockWidth = async seconds => {
    const state = await call('/api/state');
    await call('/api/patch', { games: { ...state.games, items: state.games.items.map(game => game.id === 'game_1' ? { ...game, match: { ...game.match, clock: { ...game.match.clock, seconds } } } : game) } });
    await wait(900);
    return linha.run("[document.querySelector('.lp-clock .lp-text').textContent, document.querySelector('.lp-clock').style.width]");
  };
  const [narrow, wide] = [await clockWidth(11 * 60 + 11), await clockWidth(40 * 60 + 8)];
  assert.deepEqual([narrow[0], wide[0]], ['11:11', '40:08']);
  assert.equal(narrow[1], wide[1], 'mesma largura da pílula do relógio');

  // Ir para o Modelo Geométrico e voltar para o Modelo Linha: números e quadro do placar continuam visíveis.
  now = await call('/api/state');
  await call('/api/patch', { visuals: { ...now.visuals, items: now.visuals.items.map((scene, index) => index === 0 ? { ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, template: 'geometrico' } } } : scene) } });
  await wait(1200);
  now = await call('/api/state');
  await call('/api/patch', { visuals: { ...now.visuals, items: now.visuals.items.map((scene, index) => index === 0 ? { ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, template: 'linha' } } } : scene) } });
  await wait(1200);
  const backToLinha = await linha.run("(() => { const s = getComputedStyle(document.querySelector('.lp-score')); const h = getComputedStyle(document.querySelector('.lp-digit-home')); return { op: s.opacity, clip: s.clipPath, digitOp: h.opacity, text: document.querySelector('.lp-digit-home').textContent }; })()");
  assert.deepEqual(backToLinha, { op: '1', clip: 'none', digitOp: '1', text: '1' });

  // Nome no placar: abre os nomes completos também no Modelo Linha e volta para a sigla ao destravar.
  await call('/api/patch', { visual: { nameReveal: { id: Date.now(), sides: ['home', 'away'], locked: true } } });
  await wait(900);
  const openLinha = await linha.run("(() => ({ open: window.PlacarLinha.debug().open, home: document.querySelector('.lp-home .lp-abbr').textContent, homeW: window.PlacarLinha.debug().layout.homeW }))()");
  assert.equal(openLinha.open, true);
  assert.ok(openLinha.home.length > 3, 'mostra o nome completo em vez da sigla');
  assert.ok(openLinha.homeW > 127, 'alarga a pílula do time');
  await call('/api/patch', { visual: { nameReveal: { id: 0, sides: [], locked: false } } });
  await wait(900);
  assert.equal(await linha.run('window.PlacarLinha.debug().open'), false);

  linha.ws.close();
  tv.ws.close();
});
