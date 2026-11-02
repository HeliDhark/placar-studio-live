'use strict';

// Pênaltis no Modelo Geométrico: quadro preso embaixo do relógio, casas por cobrança, total e saída no fim da disputa.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 63000 + Math.floor(Math.random() * 200);
const debugPort = port + 300;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geopen-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geopen-perfil-'));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const call = async (pathname, body) => (await fetch(`${origin}${pathname}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();

let server;
let browser;
const killTree = child => {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
  else child.kill();
};
test.after(() => {
  killTree(browser);
  killTree(server);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {}
});

const connect = async url => {
  const ws = new WebSocket(url);
  await new Promise(resolve => ws.once('open', resolve));
  let id = 0;
  const pending = new Map();
  ws.on('message', message => {
    const data = JSON.parse(message);
    if (pending.has(data.id)) { pending.get(data.id)(data.result); pending.delete(data.id); }
  });
  const cdp = (method, params = {}) => new Promise(resolve => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  return {
    cdp,
    run: async expression => {
      const reply = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception ? reply.exceptionDetails.exception.description : reply.exceptionDetails.text);
      return reply.result.value;
    }
  };
};

test('Geométrico: disputa de pênaltis embaixo do placar', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {}
    await wait(100);
  }
  const state = await call('/api/state');
  const visuals = JSON.parse(JSON.stringify(state.visuals));
  visuals.items[0].modules.scoreboard = { ...visuals.items[0].modules.scoreboard, template: 'geometrico', gameId: 'game_1' };
  await call('/api/patch', {
    visuals, visual: { scoreboardVisible: true },
    teams: { home: { name: 'Cruzeiro', abbr: 'CRU', primary: '#2f59c4' }, away: { name: 'Flamengo', abbr: 'FLA', primary: '#e10600' } },
    match: { period: 'SECOND_HALF', scoreHome: 1, scoreAway: 1 }
  });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1920,1080', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {}
    await wait(100);
  }
  const client = await connect(page.webSocketDebuggerUrl);
  await client.cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await client.cdp('Page.navigate', { url: `${origin}/overlay.html` });
  await wait(4500);
  assert.equal(await client.run(`document.querySelectorAll('.gso-box').length`), 0, 'fora dos pênaltis não aparece');

  await call('/api/patch', { match: { period: 'PENALTIES' }, penalties: { rounds: [{ id: 'round_1', home: [true, true, false, true], away: [true, false, true] }], activeRoundId: 'round_1' } });
  await wait(2000);
  const box = await client.run(`(() => {
    const r = n => { const b = n.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
    const rows = [...document.querySelectorAll('.gso-row')];
    return {
      clock: r(document.querySelector('.geo-clock')), box: r(document.querySelector('.gso-box')), placar: r(document.querySelector('.geo-placar')),
      abbr: rows.map(row => row.querySelector('.gso-abbr').textContent), totals: rows.map(row => row.querySelector('.gso-total').textContent),
      kicks: rows.map(row => [...row.querySelectorAll('.gso-k')].map(k => k.className.replace('gso-k is-', ''))),
      bar: getComputedStyle(rows[0].querySelector('.gso-bar')).backgroundColor
    };
  })()`);
  assert.deepEqual(box.abbr, ['CRU', 'FLA']);
  assert.deepEqual(box.totals, ['3', '2']);
  assert.deepEqual(box.kicks, [['hit', 'hit', 'miss', 'hit', 'wait'], ['hit', 'miss', 'hit', 'next', 'wait']]);
  assert.equal(box.bar, 'rgb(47, 89, 196)');
  assert.equal(box.box[0], box.placar[0], 'alinhado ao placar');
  assert.equal(box.box[2], box.placar[2], 'mesma largura do placar');
  assert.ok(box.box[1] >= box.clock[1] + box.clock[3] && box.box[1] <= box.clock[1] + box.clock[3] + 6, `logo embaixo do relógio ${JSON.stringify(box)}`);

  // Cobrança nova entra sem refazer a entrada; vencedor marcado; fim da disputa (FINAL) tira o quadro.
  await call('/api/patch', { penalties: { rounds: [{ id: 'round_1', home: [true, true, false, true, true], away: [true, false, true, false] }], activeRoundId: 'round_1' } });
  await wait(1200);
  assert.equal(await client.run(`document.querySelector('.gso-row.home .gso-total').classList.contains('is-won')`), true);
  await call('/api/patch', { match: { period: 'FINISHED' } });
  await wait(1500);
  assert.equal(await client.run(`document.querySelectorAll('.gso-box').length`), 0, 'sai no fim');
});
