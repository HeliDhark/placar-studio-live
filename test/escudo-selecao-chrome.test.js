'use strict';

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
const port = 59400 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-escudo-selecao-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-escudo-selecao-perfil-'));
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
    if (pending.has(data.id)) {
      pending.get(data.id)(data.result);
      pending.delete(data.id);
    }
  });
  const cdp = (method, params = {}) => new Promise(resolve => {
    id += 1;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
  return {
    ws,
    cdp,
    run: async expression => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value
  };
};

async function openPage() {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      NO_OPEN: '1',
      NO_WINDOWS_FEEDER: '1',
      PLACAR_DATA_ROOT: dataRoot,
      PLACAR_DISCOVERY_PORT: String(port + 1)
    },
    stdio: 'ignore'
  });

  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      if ((await fetch(`${origin}/api/state`)).ok) break;
    } catch {}
    await wait(100);
  }

  const state = await call('/api/state');
  const visuals = state.visuals.items.map((scene, index) =>
    index === 0
      ? { ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, template: 'tv', gameId: 'game_1' } } }
      : scene
  );
  await call('/api/patch', { visuals: { ...state.visuals, items: visuals }, visual: { scoreboardVisible: true } });

  browser = spawn(browserPath, [
    '--headless=new',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--window-size=1920,1080',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    'about:blank'
  ], { stdio: 'ignore' });

  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    try {
      page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page');
    } catch {}
    await wait(100);
  }

  const client = await connect(page.webSocketDebuggerUrl);
  await client.cdp('Page.navigate', { url: `${origin}/overlay.html?visual=visual_1` });
  await wait(3000);
  return client;
}


// Bandeira de teste 3:2: metade esquerda vermelha, metade direita azul (mostra para onde o corte foi).
const FLAG = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="150" height="200" fill="#ff0000"/><rect x="150" width="150" height="200" fill="#0000ff"/></svg>').toString('base64');

test('escudo de seleção no Chrome: bandeira no formato de escudo, corte pela posição, time do jogo ligado', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await openPage();
  const pixels = url => client.run(`new Promise(resolve => { const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); const at = (x, y) => Array.from(g.getImageData(x, y, 1, 1).data); resolve({ size: [img.width, img.height], cornerBottom: at(2, img.height - 2)[3], center: at(100, 120), border: at(2, 2) }); }; img.src = ${JSON.stringify(url)}; })`);
  const shield = (x) => client.run(`new Promise(resolve => { const tick = () => { const url = window.PlacarFlagShield.shieldFor(${JSON.stringify(FLAG)}, ${x}); if (url) resolve(url); else setTimeout(tick, 50); }; tick(); })`);
  const center = await pixels(await shield(50));
  assert.deepEqual(center.size, [200, 240]);
  assert.equal(center.cornerBottom, 0, 'canto de baixo transparente (ponta do escudo)');
  assert.deepEqual(center.border.slice(0, 3), [255, 255, 255], 'contorno branco');
  const left = await pixels(await shield(0));
  const right = await pixels(await shield(100));
  assert.ok(left.center[0] > 150 && left.center[2] < 100, `esquerda mostra o lado esquerdo da bandeira (${left.center})`);
  assert.ok(right.center[2] > 150 && right.center[0] < 100, `direita mostra o lado direito (${right.center})`);
  // Time do jogo ligado a uma seleção do Banco: o placar recebe a imagem do escudo de seleção.
  const state = await call('/api/state');
  const teams = [...state.catalog.teams, { id: 'sel_chn', name: 'China', abbr: 'CHN', type: 'national', placeId: 'other', crest: FLAG }];
  const games = { ...state.games, items: state.games.items.map(item => (item.id === 'game_1' ? { ...item, teams: { ...item.teams, home: { ...item.teams.home, name: 'China', abbr: 'CHN', crest: FLAG, catalogTeamId: 'sel_chn', source: 'catalog' } } } : item)) };
  await call('/api/patch', { catalog: { ...state.catalog, teams }, games });
  let crest = '';
  for (let i = 0; i < 40 && !/^data:image\/png/.test(crest); i += 1) {
    await wait(150);
    crest = await client.run("fetch('/api/state').then(r => r.json()).then(s => { const copy = window.PlacarFlagShield.apply(s); return copy.games.items.find(g => g.id === 'game_1').teams.home.crest; })");
  }
  assert.match(crest, /^data:image\/png/, 'escudo do time do jogo trocado pela bandeira no escudo');
  const chinaLeft = await pixels(crest);
  assert.ok(chinaLeft.center[0] > 150, 'China: corte automático pela esquerda');
});
