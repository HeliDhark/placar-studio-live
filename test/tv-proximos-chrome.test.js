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
const port = 58800 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tv-proximos-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tv-proximos-perfil-'));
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


let pageOnce = null;
const TEAMS = [
  { id: 'team_a', name: 'Time Alfa', abbr: 'ALF', primary: '#c8102e', crest: '', placeId: 'world' },
  { id: 'team_b', name: 'Time Beta', abbr: 'BET', primary: '#111111', crest: '', placeId: 'world' },
  { id: 'team_c', name: 'Time Gama', abbr: 'GAM', primary: '#1b8a3c', crest: '', placeId: 'world' }
];
const addTeams = async () => {
  const state = await call('/api/state');
  if (state.catalog.teams.some(team => team.id === 'team_a')) return;
  await call('/api/patch', { catalog: { ...state.catalog, teams: [...state.catalog.teams, ...TEAMS] } });
};

test('Modelo TV no Chrome: próximos jogos (medidas, um e dois jogos, entrada)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const rects = selector => client.run(`[...document.querySelectorAll('${selector}')].map(n => { const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })`);
  const catalog = { teams: TEAMS };
  const start = request => client.run(`window.PlacarTvNext.start(${JSON.stringify(request)}, ${JSON.stringify(catalog)}, { fixed: true, instant: true })`);
  assert.equal(await start({ games: [{ homeId: 'team_a', awayId: 'team_b' }, { homeId: 'team_c', awayId: 'team_a' }], title: 'Brasileirão', when: 'Quarta 21:30' }), true);
  // Dois jogos (medidas da Globo): escudos de 104 nas pontas (x 1508 e 1732), linhas a 142 px; faixas de 108 com fresta de 8, sem sigla; texto embaixo.
  assert.deepEqual((await rects('.tvn-crest')).map(r => [r[0], r[1]]), [[1508, 84], [1732, 84], [1508, 226], [1732, 226]]);
  assert.deepEqual(await rects('.tvn-band'), [[1560, 96, 108, 80], [1676, 96, 108, 80], [1560, 238, 108, 80], [1676, 238, 108, 80]]);
  assert.equal(await client.run("document.querySelectorAll('.tvn-abbr').length"), 0, 'sem sigla nas faixas');
  assert.deepEqual(await client.run("[...document.querySelectorAll('.tvn-crest.is-fallback')].map(n => n.textContent)"), ['ALF', 'BET', 'GAM', 'ALF']);
  assert.deepEqual(await client.run("[document.querySelector('.tvn-title').textContent, document.querySelector('.tvn-when').textContent]"), ['BRASILEIRÃO', 'QUARTA 21:30']);
  assert.equal((await rects('.tvn-info'))[0][1], 84 + 142 + 104 + 28);
  assert.deepEqual(await client.run("[...document.querySelectorAll('.tvn-box *')].filter(n => n.style.clipPath || n.style.transform).map(n => n.className)"), [], 'fim da entrada sem pendência');
  // Começo: só os escudos do primeiro jogo, faixas fechadas.
  await client.run('window.PlacarTvNext.setProgress(150)');
  assert.deepEqual(await client.run("[...document.querySelectorAll('.tvn-crest')].map(n => n.style.opacity)"), ['1', '1', '0', '0']);
  // Um jogo só e sem textos: sem caixa de texto.
  await start({ games: [{ homeId: 'team_c', awayId: 'team_b' }], title: '', when: '' });
  assert.equal((await rects('.tvn-crest')).length, 2);
  assert.equal(await client.run("document.querySelectorAll('.tvn-info').length"), 0);
  // Nenhum jogo válido: não entra (e o que está no ar continua).
  assert.equal(await start({ games: [{ homeId: 'team_c', awayId: 'nada' }] }), false);
  assert.equal(await client.run('window.PlacarTvNext.busy()'), true);
  await client.run('window.PlacarTvNext.stop(false)');
  assert.equal(await client.run('window.PlacarTvNext.busy()'), false);
});

test('Modelo TV no Chrome: próximos jogos pelo painel (tempo, retirar)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  await addTeams();
  await wait(600);
  const busy = () => client.run('window.PlacarTvNext.busy()');
  await call('/api/patch', { visual: { nextShow: { id: Date.now(), action: 'show', seconds: 1, fixed: false, games: [{ homeId: 'team_a', awayId: 'team_b' }], title: 'Copa', when: 'Domingo 16:00' } } });
  await wait(900);
  assert.equal(await busy(), true);
  await wait(2200);
  assert.equal(await busy(), false, 'saiu depois do tempo');
  await call('/api/patch', { visual: { nextShow: { id: Date.now(), action: 'show', seconds: 10, fixed: true, games: [{ homeId: 'team_a', awayId: 'team_b' }] } } });
  await wait(900);
  assert.equal(await busy(), true);
  await call('/api/patch', { visual: { nextShow: { id: Date.now(), action: 'hide' } } });
  await wait(800);
  assert.equal(await busy(), false, 'Retirar tira');
});
