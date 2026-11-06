'use strict';

// Jogo parado pelo painel do Ao vivo: Paralisar/Suspender congelam o relógio e marcam o jogo; Retomar solta.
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
const port = 64500 + Math.floor(Math.random() * 200);
const debugPort = port + 300;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-halt-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-halt-perfil-'));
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

test('Ao vivo: Paralisar congela o relógio e marca o jogo; Retomar tira a marca e o relógio volta a andar', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {}
    await wait(100);
  }
  await call('/api/patch', { match: { period: 'SECOND_HALF', clock: { seconds: 3600, running: true, startedAt: Date.now(), mode: 'countup', precision: 'seconds', displayMode: 'continuous' } } });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1920,1080', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {}
    await wait(100);
  }
  const client = await connect(page.webSocketDebuggerUrl);
  await client.cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await client.cdp('Page.navigate', { url: `${origin}/control.html` });
  await wait(2500);
  const press = async halt => { await client.run(`document.querySelector('[data-halt="${halt}"]').click()`); await wait(1200); };
  await press('PARALISADO');
  let state = await call('/api/state');
  assert.deepEqual([state.match.halt, state.match.haltSource, state.match.clock.running], ['PARALISADO', 'manual', false]);
  assert.ok(state.match.clock.seconds >= 3600);
  assert.equal(await client.run(`document.querySelector('[data-halt="PARALISADO"]').classList.contains('is-current')`), true, 'botão aceso');
  assert.match(await client.run(`document.querySelector('#livePeriod').textContent`), /PARALISADO/);
  await press('');
  state = await call('/api/state');
  assert.deepEqual([state.match.halt, state.match.clock.running], ['', true], 'retomado: relógio andando');

  // Resultado decretado: 3 × 0 sem tocar gol, W.O. na caixa do relógio.
  const goalsBefore = (state.events.items || []).filter(item => item.type === 'goal').length;
  await client.run(`document.querySelector('#woOpen').click(); document.querySelector('#woHome').value = '3'; document.querySelector('#woAway').value = '0'; document.querySelector('#woSet').click()`);
  await wait(1200);
  state = await call('/api/state');
  assert.deepEqual([state.match.scoreHome, state.match.scoreAway, state.match.halt, state.match.clock.running], [3, 0, 'W.O.', false]);
  assert.equal((state.events.items || []).filter(item => item.type === 'goal').length, goalsBefore, 'nenhum gol anotado');
  assert.equal(await client.run(`document.querySelector('#woOpen').classList.contains('is-current') && document.querySelector('.wo-row').hidden`), true, 'botão aceso');
  assert.match(await client.run(`document.querySelector('#livePeriod').textContent`), /W\.O\./);
});
