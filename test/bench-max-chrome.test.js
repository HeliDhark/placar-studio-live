'use strict';

// Máximo de reservas no Preparar: time do Banco entra com 12; mudar para 5 e 15 refaz os reservas sem mudar a fonte.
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
const port = 61200 + Math.floor(Math.random() * 200);
const debugPort = port + 300;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-reservas-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-reservas-perfil-'));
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

const member = teamId => ({ teamId, number: '', position: 'MF', photo: '' });
const roster = Array.from({ length: 20 }, (_, index) => ({ id: `p${index + 1}`, name: `Jogador ${index + 1}`, number: String(index + 1), position: index ? 'MF' : 'GK', externalId: '', memberships: [{ ...member('cap'), number: String(index + 1) }] }));

test('Máximo de reservas: 12 ao escolher o time do Banco; 5 e 15 refazem os reservas', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {}
    await wait(100);
  }
  const state = await (await fetch(`${origin}/api/state`)).json();
  await fetch(`${origin}/api/patch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ catalog: { ...state.catalog,
    places: [...state.catalog.places, { id: 'br', kind: 'country', name: 'Brasil', parentId: 'continent_america_sul' }],
    teams: [{ id: 'cap', name: 'Athletico', type: 'club', placeId: 'br', playerIds: roster.map(player => player.id), defaultStarterIds: roster.slice(0, 11).map(player => player.id) }],
    players: roster } }) });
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
    const home = async () => (await (await fetch('/api/state')).json()).lineups.home;
    $('[data-page-target="prepare"]').click();
    $('[data-prepare-step="lineup"]').click();
    await wait(300);
    const mode = $('#lineupSourceMode');
    mode.value = 'catalog'; mode.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(800);
    window.PlacarCatalog && window.PlacarCatalog.render(true);
    const team = window.PlacarCatalogApply;
    const out = {};
    // Escolher o time do Banco pelo caminho do Preparar (Carregar elenco nesta equipe).
    const select = document.querySelector('#lineupCatalogTeam, [data-lineup-catalog-team]');
    if (select) { select.value = 'cap'; select.dispatchEvent(new Event('change', { bubbles: true })); }
    $('#loadCatalogLineup').click();
    await wait(1200);
    let h = await home();
    out.first = [h.source, h.bench.length, h.benchMax, $('#lineupBenchMax').value];
    const max = $('#lineupBenchMax');
    max.value = '5'; max.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(900);
    h = await home();
    out.five = [h.source, h.bench.length, h.bench.map(p => p.number).join(',')];
    max.value = '15'; max.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(900);
    h = await home();
    out.fifteen = [h.source, h.bench.length, h.starters.filter(p => p.name).length];
    return out;
  })()`);
  assert.deepEqual(result.first, ['catalog', 9, 12, '12'], JSON.stringify(result));
  assert.deepEqual(result.five, ['catalog', 5, '12,13,14,15,16']);
  assert.deepEqual(result.fifteen, ['catalog', 9, 11]);
});
