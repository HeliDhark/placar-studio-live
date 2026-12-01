'use strict';

// Identidade do painel no navegador: Segoe UI semibold nos títulos/nomes/placar do Ao vivo, botão principal azul,
// Retirar vermelho, e nomes longos sem rolagem horizontal (computador e celular) em todas as áreas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 56100 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-identidade-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-identidade-perfil-'));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const call = async (pathname, body) => (await fetch(`${origin}${pathname}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
let server;
let browser;
let page;
const killTree = child => {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
  else child.kill();
};
test.after(() => { if (page) page.ws.close(); killTree(browser); killTree(server); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {} });

const connect = async url => {
  const ws = new WebSocket(url);
  await new Promise(resolve => ws.once('open', resolve));
  let id = 0;
  const pending = new Map();
  ws.on('message', message => { const data = JSON.parse(message); if (pending.has(data.id)) { pending.get(data.id)(data.result); pending.delete(data.id); } });
  const cdp = (method, params = {}) => new Promise(resolve => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  return { ws, cdp, run: async expression => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value };
};
const viewport = (width, height) => page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });

// Sobe o servidor de teste (porta própria, dados temporários) e abre o painel a 1600×900.
async function openPanel() {
  if (page) return page;
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) { try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {} await wait(100); }
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  let target = null;
  for (let attempt = 0; attempt < 60 && !target; attempt += 1) { try { target = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {} await wait(100); }
  page = await connect(target.webSocketDebuggerUrl);
  await viewport(1600, 900);
  await page.cdp('Page.navigate', { url: `${origin}/control.html` });
  await wait(3000);
  return page;
}

test('Ao vivo: Segoe UI semibold nos títulos, nomes e placar; botão principal azul', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  await openPanel();
  await page.run(`document.querySelector('[data-page-target="live"]').click()`);
  await wait(500);
  const styles = await page.run(`(() => {
    const read = selector => { const el = document.querySelector(selector); const s = getComputedStyle(el); return { family: s.fontFamily, weight: s.fontWeight, size: s.fontSize, numeric: s.fontVariantNumeric, background: s.backgroundColor }; };
    const danger = getComputedStyle(document.documentElement).getPropertyValue('--danger').trim();
    const probe = document.createElement('i'); probe.style.color = danger; document.body.appendChild(probe);
    const dangerRgb = getComputedStyle(probe).color; probe.remove();
    return { h1: read('.topbar h1'), name: read('.team-name'), score: read('.score-row b'), clock: read('.live-clock > b'), start: read('#clockStart'), hide: read('#hideScoreboard'), dangerRgb };
  })()`);
  for (const [key, size] of [['h1', '20px'], ['name', '20px'], ['score', '50px'], ['clock', '50px']]) {
    assert.match(styles[key].family, /^"?Segoe UI/, `${key} em Segoe UI`);
    assert.equal(styles[key].weight, '600', `${key} semibold`);
    assert.equal(styles[key].size, size, `${key} ${size}`);
  }
  assert.match(styles.clock.numeric, /tabular-nums/);
  assert.match(styles.score.numeric, /tabular-nums/);
  assert.equal(styles.start.background, 'rgb(76, 141, 255)', 'Iniciar azul');
  assert.equal(styles.hide.background, styles.dangerRgb, 'Retirar continua vermelho');
});

test('nomes longos não estouram e celular sem rolagem horizontal', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  await openPanel();
  const state = await call('/api/state');
  const items = state.games.items.map(game => ({ ...game, teams: { ...game.teams, home: { ...game.teams.home, name: 'SOCIEDADE ESPORTIVA PALMEIRAS' }, away: { ...game.teams.away, name: 'CLUB ATLÉTICO MINEIRO' } } }));
  await call('/api/patch', { games: { ...state.games, items } });
  await wait(1500);
  for (const [width, height] of [[1600, 900], [390, 844]]) {
    await viewport(width, height);
    for (const target of ['live', 'scenes', 'prepare', 'library', 'settings']) {
      const result = await page.run(`(async () => {
        document.querySelector('[data-page-target="${target}"]').click();
        await new Promise(r => setTimeout(r, 400));
        return { scroll: document.documentElement.scrollWidth, inner: innerWidth, name: document.querySelector('#liveHomeName').textContent };
      })()`);
      assert.equal(result.name, 'SOCIEDADE ESPORTIVA PALMEIRAS');
      assert.ok(result.scroll <= result.inner, `${target} a ${width}px: rolagem horizontal (${result.scroll} > ${result.inner})`);
    }
  }
  await viewport(1600, 900);
});
