'use strict';

// Buscar fotos no navegador: Banco › time › Buscar fotos (só quem tem ID do SofaScore e está sem foto).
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
const port = 60100 + Math.floor(Math.random() * 300);
const debugPort = port + 400;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-fotos-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-fotos-perfil-'));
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

const member = teamId => ({ teamId, number: '9', position: 'MF', photo: '' });
const player = (id, name, externalId, photo) => ({ id, name, number: '9', position: 'MF', photo, externalId, sourceProvider: externalId ? 'sofascore' : '', memberships: [member('cap')] });
const proxy = (kind, id) => `/api/image-proxy?url=${encodeURIComponent(`https://img.sofascore.com/api/v1/${kind}/${id}/image`)}`;

test('Buscar fotos no navegador: preenche quem veio do SofaScore e está sem foto', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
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
  await call('/api/patch', { catalog: { ...state.catalog,
    places: [...state.catalog.places, { id: 'br', kind: 'country', name: 'Brasil', parentId: 'continent_america_sul' }],
    teams: [{ id: 'cap', name: 'Athletico', type: 'club', placeId: 'br', playerIds: ['p1', 'p2', 'p3'], defaultStarterIds: [], coachIds: ['t1'] }],
    players: [player('p1', 'Ana', '101', ''), player('p2', 'Bia', '102', '/media/bia.png'), player('p3', 'Cadu', '', '')],
    coaches: [{ id: 't1', name: 'Técnico', photo: '', externalId: '77', sourceProvider: 'sofascore', teamIds: ['cap'] }] } });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {}
    await wait(100);
  }
  const client = await connect(page.webSocketDebuggerUrl);
  await client.cdp('Page.navigate', { url: `${origin}/control.html` });
  await wait(2500);
  const result = await client.run(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const $ = s => document.querySelector(s);
    $('[data-page-target="library"]').click();
    await wait(300);
    $('[data-place="continent_america_sul"]').click();
    $('[data-place="br"]').click();
    $('[data-open-team="cap"]').click();
    await wait(400);
    const out = { visible: !$('#catalogRosterPhotos').hidden && $('#catalogRosterPhotos').offsetParent !== null };
    $('#catalogRosterPhotos').click();
    await wait(1200);
    const s = await (await fetch('/api/state')).json();
    out.photos = Object.fromEntries(s.catalog.players.map(p => [p.id, p.photo]));
    out.coach = s.catalog.coaches.find(c => c.id === 't1').photo;
    out.toast = document.body.innerText.includes('2 foto(s) do SofaScore em Athletico');
    return out;
  })()`);
  assert.equal(result.visible, true);
  assert.deepEqual(result.photos, { p1: proxy('player', '101'), p2: '/media/bia.png', p3: '' });
  assert.equal(result.coach, proxy('manager', '77'));
  assert.equal(result.toast, true);
});
