'use strict';

// Placar lendo a central de acontecimentos (navegador de verdade): a cena toca só o que é do jogo dela (e o teste de
// gol dela), com as mesmas chamadas do Modelo 3; reabrir a fonte não repete nada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 48900 + Math.floor(Math.random() * 500);
const debugPort = port + 600;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-overlay-acontecimentos-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-overlay-perfil-'));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const call = async (pathname, body) => (await fetch(`${origin}${pathname}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
let server;
let browser;

// No Windows, matar só o processo principal deixa os filhos do navegador vivos: fecha a árvore inteira.
const killTree = child => {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
  else child.kill();
};
test.after(() => {
  killTree(browser);
  killTree(server);
});

test('a cena toca só os acontecimentos do jogo dela e reabrir não repete', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) { try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {} await wait(100); }
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1920,1080', 'about:blank'], { stdio: 'ignore' });
  let targets = [];
  for (let attempt = 0; attempt < 60 && !targets.length; attempt += 1) { try { targets = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).filter(item => item.type === 'page'); } catch {} await wait(100); }
  const ws = new WebSocket(targets[0].webSocketDebuggerUrl);
  await new Promise(resolve => ws.once('open', resolve));
  let id = 0;
  const pending = new Map();
  ws.on('message', message => { const data = JSON.parse(message); if (pending.has(data.id)) { pending.get(data.id)(data.result); pending.delete(data.id); } });
  const cdp = (method, params = {}) => new Promise(resolve => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  const run = async expression => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
  // Anota as chamadas do Modelo 3 sem tocar as animações.
  const spy = `(() => { window.__calls = []; const m = window.PlacarModel3; ['playGoal', 'playGoalWithScorer', 'playCard', 'playScorer', 'testGoal', 'cancelGoals', 'playSubstitution', 'varCheck'].forEach(name => { m[name] = (...args) => window.__calls.push([name, ...args.map(arg => (arg && typeof arg === 'object' ? (arg.name || arg.type || '') : arg))]); }); return true; })()`;
  const open = async () => {
    await cdp('Page.navigate', { url: `${origin}/overlay.html?visual=visual_1` });
    for (let attempt = 0; attempt < 60; attempt += 1) { if (await run('Boolean(window.PlacarModel3 && window.PlacarModel3.debug().snapshot)')) break; await wait(100); }
    await run(spy);
  };
  await open();

  const state = await call('/api/state');
  const items = state.games.items.map(game => game.id === 'game_1' ? { ...game, match: { ...game.match, scoreHome: 1 } } : game.id === 'game_2' ? { ...game, match: { ...game.match, scoreAway: 4 } } : game);
  await call('/api/patch', { games: { ...state.games, items } });
  await call('/api/patch', { visual: { cardShow: { id: Date.now(), side: 'away', type: 'yellow', number: '8', name: 'Gerson' } } });
  const scenes = (await call('/api/state')).visuals.items.map(scene => scene.id === 'visual_1'
    ? { ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, goalTest: { id: Date.now(), side: 'away' } } } } : scene);
  await call('/api/patch', { visuals: { items: scenes } });
  await wait(1200);
  assert.deepEqual(await run('window.__calls'), [['playCard', 'away', 'Gerson'], ['playGoal', 'home', 0, 1], ['testGoal', 'away']], 'chegando juntos, o cartão entra antes do gol (como antes)');

  await open();
  await wait(1200);
  assert.deepEqual(await run('window.__calls'), [], 'reabrir a fonte não repete nada');

  // Reiniciar o estado com a fonte aberta: o número da lista não volta e o próximo gol toca.
  const seqBefore = (await call('/api/state')).events.seq;
  const reset = await call('/api/reset', {});
  assert.ok(reset.events.seq >= seqBefore, 'o número da lista não volta depois de reiniciar');
  const fresh = await call('/api/state');
  const goalItems = fresh.games.items.map(game => game.id === 'game_1' ? { ...game, match: { ...game.match, scoreAway: 1 } } : game);
  await call('/api/patch', { games: { ...fresh.games, items: goalItems } });
  await wait(1200);
  assert.deepEqual(await run('window.__calls'), [['playGoal', 'away', 0, 1]], 'depois de reiniciar, o gol toca');
  ws.close();
});
