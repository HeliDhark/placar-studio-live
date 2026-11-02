'use strict';

// Limpar elenco no navegador: Banco › time › Limpar elenco › tirar os sem número › remover.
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
const port = 59600 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-limpar-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-limpar-perfil-'));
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

const member = (teamId, number) => ({ teamId, number, position: 'MF', photo: '' });
const player = (id, name, number) => ({ id, name, number, position: 'MF', externalId: id, sourceProvider: 'sofascore', memberships: [member('cap', number)] });

test('Limpar elenco no navegador: tirar os sem número e remover', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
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
    teams: [{ id: 'cap', name: 'Athletico', type: 'club', placeId: 'br', playerIds: ['p1', 'p2', 'p3', 'p4'], defaultStarterIds: [] }],
    players: [player('p1', 'Ana', '9'), player('p2', 'Bruno', ''), player('p3', 'Caio', '9'), player('p4', 'Davi', '')] } });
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
    const $$ = s => [...document.querySelectorAll(s)];
    window.confirm = () => true;
    const out = {};
    $('[data-page-target="library"]').click();
    await wait(300);
    $('[data-place="continent_america_sul"]').click();
    $('[data-place="br"]').click();
    $('[data-open-team="cap"]').click();
    await wait(400);
    out.closed = $('#catalogRosterClean').hidden;
    $('#catalogRosterCleanOpen').click();
    out.rows = $$('#catalogRosterCleanList [data-clean-keep]').map(n => n.closest('label').textContent.replace(/\s+/g, ' ').trim());
    out.button0 = $('#catalogRosterCleanApply').textContent;
    $('[data-clean-mark="noNumber"]').click();
    out.unchecked = $$('#catalogRosterCleanList [data-clean-keep]').filter(n => !n.checked).map(n => n.dataset.cleanKeep);
    out.button = $('#catalogRosterCleanApply').textContent;
    $('#catalogRosterCleanApply').click();
    await wait(1200);
    const s = await (await fetch('/api/state')).json();
    out.team = s.catalog.teams.find(t => t.id === 'cap').playerIds;
    out.players = s.catalog.players.map(p => p.id).sort();
    out.after = $('#catalogRosterClean').hidden;
    out.roster = $$('#catalogTeamRoster .roster-member').length;
    return out;
  })()`);
  assert.equal(result.closed, true);
  assert.deepEqual(result.rows, ['MF9Ana', 'MF9Caio', 'MFBruno', 'MFDavi']);
  assert.equal(result.button0, 'Remover 0 do elenco');
  assert.deepEqual(result.unchecked, ['p2', 'p4']);
  assert.equal(result.button, 'Remover 2 do elenco');
  assert.deepEqual(result.team, ['p1', 'p3']);
  assert.deepEqual(result.players, ['p1', 'p3'], 'sem outro time: saem do Banco');
  assert.equal(result.after, true, 'a lista fecha depois de remover');
  assert.equal(result.roster, 2);
});
