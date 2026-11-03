'use strict';

// Gol contra pelo painel do Ao vivo: lista do outro time, gol do time escolhido, marca na central e na escalação fixa.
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
const port = 63900 + Math.floor(Math.random() * 200);
const debugPort = port + 300;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-golcontra-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-golcontra-perfil-'));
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

const p = (number, name, position = 'MF') => ({ number, name, position, captain: false, yellowCards: 0, photo: '' });

test('Gol contra pelo painel: lista do outro time, gol do time escolhido, "(CONTRA)" no Modelo TV e bola vermelha na escalação fixa', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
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
  visuals.items[0].modules.fixedLineup = { enabled: true, sides: 'both', x: 0, y: 0, scale: 1, centerScoreboard: true };
  await call('/api/patch', {
    visuals, visual: { scoreboardVisible: true },
    teams: { home: { name: 'Cruzeiro', abbr: 'CRU' }, away: { name: 'Flamengo', abbr: 'FLA' } },
    match: { period: 'FIRST_HALF', scoreHome: 0, scoreAway: 0 },
    lineups: { home: { source: 'manual', coach: '', starters: [p('1', 'Cássio', 'GK'), p('2', 'William')], bench: [] }, away: { source: 'manual', coach: '', starters: [p('1', 'Rossi', 'GK'), p('4', 'Léo Ortiz')], bench: [] } }
  });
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
  const panel = await client.run(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const $ = s => document.querySelector(s);
    const names = () => [...$('#scorerPlayer').options].map(o => o.textContent).filter(t => /\\d/.test(t));
    const before = names();
    $('#scorerOwn').click();
    await wait(300);
    const own = names();
    const pick = [...$('#scorerPlayer').options].find(o => /ORTIZ|Ortiz/.test(o.textContent));
    $('#scorerPlayer').value = pick.value;
    $('#scorerGoal').click();
    await wait(1200);
    const s = await (await fetch('/api/state')).json();
    return { before, own, on: $('#scorerOwn').classList.contains('is-current'), score: [s.match.scoreHome, s.match.scoreAway], show: s.visual.scorerShow };
  })()`);
  assert.ok(panel.before.some(name => /William/i.test(name)), JSON.stringify(panel.before));
  assert.ok(panel.own.some(name => /Ortiz/i.test(name)) && !panel.own.some(name => /William/i.test(name)), JSON.stringify(panel.own));
  assert.equal(panel.on, true);
  assert.deepEqual(panel.score, [1, 0], 'gol do Cruzeiro');
  assert.deepEqual([panel.show.side, panel.show.name, panel.show.ownGoal, panel.show.withGoal], ['home', 'Léo Ortiz', true, true]);

  const events = (await call('/api/state')).events.items.filter(item => item.type === 'goal');
  assert.equal(events.pop().data.scorer.ownGoal, true, 'a central guarda a marca');

  await client.cdp('Page.navigate', { url: `${origin}/overlay.html` });
  await wait(3000);
  const fixed = await client.run(`(() => {
    const row = [...document.querySelectorAll('.flu-panel.is-away .flu-row')].find(r => r.textContent.includes('ORTIZ'));
    return { own: row.querySelectorAll('.flu-ball.is-own').length, goal: row.querySelectorAll('.flu-ball:not(.is-own)').length,
      home: document.querySelectorAll('.flu-panel.is-home .flu-ball').length };
  })()`);
  assert.deepEqual(fixed, { own: 1, goal: 0, home: 0 });
});
