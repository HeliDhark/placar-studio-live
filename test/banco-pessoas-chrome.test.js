'use strict';

// Banco → Jogadores e técnicos em árvore (mockup banco-jogadores.png): regras e a tela no painel.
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
const port = 52500 + Math.floor(Math.random() * 200);
const debugPort = port + 300;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-pessoas-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-pessoas-perfil-'));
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

const vm = require('node:vm');

const CATALOG_EXTRA = {
  teams: [
    { id: 'tp_a', name: 'Time Alfa', abbr: 'ALF', type: 'club', placeId: 'other', playerIds: [], coachIds: [] },
    { id: 'tp_b', name: 'Time Beta', abbr: 'BET', type: 'club', placeId: 'other', playerIds: [], coachIds: [] }
  ],
  players: [
    { id: 'pp_1', name: 'Zé Alfa', number: '9', position: 'FW', nationalityCountryId: '', memberships: [{ teamId: 'tp_a', number: '9', position: 'FW', photo: '' }] },
    { id: 'pp_2', name: 'João Livre', number: '', position: 'MF', nationalityCountryId: '', memberships: [] }
  ]
};

test('regras: livres, busca sem acento, primeiro time da pessoa', () => {
  const window = { PlacarCatalogApply: null };
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl, document: undefined });
  for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/catalog-apply.js', 'public/js/catalog-people-tree.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
  const P = window.PlacarPeopleTree;
  const catalog = { ...CATALOG_EXTRA, coaches: [{ id: 'cc_1', name: 'Técnico Sem Time', teamIds: [] }] };
  assert.deepEqual(P.freePeople(catalog, 'players').map(item => item.id).join(), 'pp_2');
  assert.deepEqual(P.freePeople(catalog, 'coaches').map(item => item.id).join(), 'cc_1');
  assert.deepEqual(P.searchPeople(catalog, 'players', 'joao', '').map(item => item.id).join(), 'pp_2', 'sem acento');
  assert.equal(P.firstTeamOf(catalog, 'players', catalog.players[0]).id, 'tp_a');
  assert.equal(P.firstTeamOf(catalog, 'players', catalog.players[1]), null);
});

test('painel: árvore com o time e os livres, ficha pelo clique, vínculo pela busca (troca de clube) e salvar', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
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
  await call('/api/patch', { catalog: { ...state.catalog, teams: [...state.catalog.teams, ...CATALOG_EXTRA.teams], players: [...state.catalog.players, ...CATALOG_EXTRA.players] } });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1366,900', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {}
    await wait(100);
  }
  const client = await connect(page.webSocketDebuggerUrl);
  await client.cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await client.cdp('Page.navigate', { url: `${origin}/control.html` });
  await wait(3000);
  const result = await client.run(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const nodes = () => [...document.querySelectorAll('#peopleTree .people-node')];
    const click = text => { const n = nodes().find(b => b.textContent.trim().startsWith(text)); if (n) n.click(); return Boolean(n); };
    document.querySelector('[data-catalog-tab="people"]').click();
    await wait(300);
    const top = nodes().map(n => n.textContent.trim());
    click('Outros'); await wait(150);
    click('Time Alfa'); await wait(150);
    const inTeam = nodes().filter(n => n.classList.contains('is-person')).map(n => n.textContent.trim());
    click('⚑'); await wait(150);
    const free = nodes().filter(n => n.classList.contains('is-person')).map(n => n.textContent.trim());
    click('Zé Alfa'); await wait(400);
    const name = document.querySelector('#catalogPlayerName').value;
    const before = [...document.querySelectorAll('#catalogPlayerMemberships .catalog-membership-row')].map(r => r.dataset.teamId);
    const input = document.querySelector('#catalogPlayerLinkSearch');
    input.focus(); input.value = 'Beta'; input.dispatchEvent(new Event('input')); await wait(150);
    input.parentNode.querySelector('.source-result').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await wait(150);
    const after = [...document.querySelectorAll('#catalogPlayerMemberships .catalog-membership-row')].map(r => r.dataset.teamId);
    document.querySelector('[data-catalog-save="players"]').click(); await wait(1200);
    return { top, inTeam, free, name, before, after };
  })()`);
  assert.ok(result.top.some(text => text.startsWith('Outros')), result.top.join(' | '));
  assert.ok(result.top.some(text => text.startsWith('⚑ Jogadores livres') && text.endsWith('1')), 'livres com 1');
  assert.ok(result.inTeam.some(text => text.startsWith('Zé Alfa') && text.includes('9')), result.inTeam.join(' | '));
  assert.ok(result.free.some(text => text.startsWith('João Livre')), result.free.join(' | '));
  assert.equal(result.name, 'Zé Alfa');
  assert.deepEqual(result.before, ['tp_a']);
  assert.deepEqual(result.after, ['tp_b'], 'clube novo troca o anterior');
  const saved = (await call('/api/state')).catalog.players.find(player => player.id === 'pp_1');
  assert.deepEqual(saved.memberships.map(item => item.teamId), ['tp_b'], 'salvo no Banco');
});

test('competição: seção do SofaScore — ID direto escolhe sem buscar; importar salva a competição junto, com o ID e o logo', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  // Busca por nome: o servidor exige 2+ letras e o alimentador ligado.
  const short = await fetch(`${origin}/api/catalog/import`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'search', query: 'a' }) });
  assert.equal(short.status, 400);
  const off = await fetch(`${origin}/api/catalog/import`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'search', query: 'copa do brasil' }) });
  assert.equal(off.status, 409, 'sem o alimentador do Windows ligado');
  const pages = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).filter(item => item.type === 'page');
  const client = await connect(pages[0].webSocketDebuggerUrl);
  await client.cdp('Page.navigate', { url: `${origin}/control.html` });
  await wait(3000);
  const result = await client.run(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    document.querySelector('[data-catalog-tab="tree"]').click();
    await wait(200);
    document.querySelector('#catalogPlaceNewCompetition, [data-new-competition], [data-place-new="competition"]')?.click();
    await wait(400);
    const editor = document.querySelector('[data-catalog-editor="competitions"]');
    if (editor.hidden) editor.hidden = false;
    document.querySelector('#catalogCompetitionSofaQuery').value = '373';
    document.querySelector('#catalogCompetitionSofaSearch').click();
    await wait(200);
    const chosen = document.querySelector('#catalogCompetitionSofaStatus').textContent;
    document.querySelector('#catalogSofaTeams').checked = false;
    document.querySelector('#catalogCompetitionSofaImport').click();
    await wait(1500);
    return { chosen, status: document.querySelector('#catalogCompetitionSofaStatus').textContent, id: document.querySelector('#catalogCompetitionIdSofascore').value };
  })()`);
  assert.match(result.chosen, /ID 373/);
  assert.equal(result.id, '373');
  assert.match(result.status, /nome e logo/);
  const saved = (await call('/api/state')).catalog.competitions.find(item => item.externalIds && item.externalIds.sofascore === '373');
  assert.ok(saved, 'competição salva sem clicar em Salvar');
  assert.equal(saved.logo, 'https://img.sofascore.com/api/v1/unique-tournament/373/image');
  assert.equal(saved.name, 'Competição 373', 'nome provisório até o SofaScore trazer o oficial');
});
