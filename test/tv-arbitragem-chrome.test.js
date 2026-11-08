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
const port = 57500 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tv-arbitragem-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tv-arbitragem-perfil-'));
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
const OFFICIALS = { referee: 'Carlos Mendes', refereeCountry: 'BR', assistant1: 'Renata Souza - RJ', assistant2: 'Marcos Vieira Lima', fourth: 'João Paulo Araújo', var: 'Fernando Costa Ribeiro', avar: '' };
const sample = (officials = OFFICIALS) => ({ id: 'game_1', match: { officials } });

test('Modelo TV no Chrome: arbitragem (medidas, textos, ícones, entrada)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const rect = selector => client.run(`(() => { const n = document.querySelector('${selector}'); if (!n) return null; const r = n.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
  const rects = selector => client.run(`[...document.querySelectorAll('${selector}')].map(n => { const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })`);
  const texts = selector => client.run(`[...document.querySelectorAll('${selector}')].map(n => n.textContent)`);
  const settled = () => client.run("[...document.querySelectorAll('.tvo-box *')].filter(n => n.style.transform && n.className !== 'tvo-name' || n.style.clipPath || (n.classList.contains('tvo-block') && n.style.display !== 'none')).map(n => n.className)");
  const start = (game, options) => client.run(`window.PlacarTvOfficials.start(${JSON.stringify(game)}, ${JSON.stringify(options)})`);

  assert.equal(await start(sample(), { fixed: true, instant: true }), true);
  // Cinco linhas (sem AVAR): bloco de 780 px a partir de x 120, base em y 990.
  assert.deepEqual(await rect('.tvo-head'), { x: 120, y: 990 - 48 - 5 * 54, w: 780, h: 48 });
  const rows = await rects('.tvo-row');
  assert.equal(rows.length, 5);
  assert.deepEqual(rows[0], [120, 990 - 5 * 54 + 4, 780, 50]);
  assert.equal(rows[4][1] + rows[4][3], 990, 'última linha encosta em y 990');
  assert.deepEqual((await rects('.tvo-icon'))[0], [842, rows[0][1] + 5, 52, 40]);
  assert.deepEqual(await texts('.tvo-head'), ['ARBITRAGEM']);
  assert.deepEqual(await texts('.tvo-name'), ['CARLOS MENDES - BR', 'RENATA SOUZA - RJ', 'MARCOS VIEIRA LIMA', 'JOÃO PAULO ARAÚJO', 'FERNANDO COSTA RIBEIRO']);
  assert.deepEqual(await client.run("[...document.querySelectorAll('.tvo-icon')].map(n => n.className.replace('tvo-icon is-', ''))"), ['whistle', 'flag', 'flag', 'board', 'var']);
  assert.deepEqual(await settled(), [], 'fim da entrada sem recorte nem bloco pendente');

  // Meio da entrada: a primeira linha com o bloco verde varrendo.
  await client.run('window.PlacarTvOfficials.setProgress(300)');
  assert.equal(await client.run("document.querySelectorAll('.tvo-block')[1].style.display"), 'block');
  assert.match(await client.run("document.querySelectorAll('.tvo-row')[0].style.clipPath"), /^inset\(0(px)? [\d.]+% 0(px)? 0(px)?\)$/);

  // Com AVAR: seis linhas, o bloco sobe (base continua em y 990); nome longo cabe antes do ícone.
  await start(sample({ ...OFFICIALS, avar: 'Ana Beatriz Prado', var: 'Fernando Costa Ribeiro de Albuquerque Vasconcellos Neto' }), { fixed: true, instant: true });
  assert.equal((await rects('.tvo-row')).length, 6);
  assert.equal((await rect('.tvo-head')).y, 990 - 48 - 6 * 54);
  assert.equal(await client.run("(() => { const n = document.querySelectorAll('.tvo-name')[4]; return Math.round(n.getBoundingClientRect().right) <= 120 + 780 - 66; })()"), true, 'nome longo não passa por baixo do ícone');

  // Ninguém preenchido: não entra.
  assert.equal(await start(sample({ referee: '' }), { fixed: true, instant: true }), false);
  assert.equal(await client.run("Boolean(document.querySelector('.tvo-box'))"), false);
});

test('Modelo TV no Chrome: arbitragem pelo painel (tempo, fixa, retirar, tela cheia, outro modelo)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const state = await call('/api/state');
  const games = { ...state.games, items: state.games.items.map(item => (item.id === 'game_1' ? { ...item, match: { ...item.match, officials: OFFICIALS } } : item)) };
  await call('/api/patch', { games });
  const show = request => call('/api/patch', { visual: { officialsShow: { id: Date.now(), action: 'show', seconds: 1, fixed: false, ...request } } });
  const busy = () => client.run('window.PlacarTvOfficials.busy()');

  // Pelo tempo: entra e sai sozinha.
  await show({ seconds: 1 });
  await wait(900);
  assert.equal(await busy(), true);
  await wait(2600);
  assert.equal(await busy(), false, 'saiu depois do tempo');

  // Fixa: fica até Retirar.
  await show({ fixed: true });
  await wait(3000);
  assert.equal(await busy(), true);
  await call('/api/patch', { visual: { officialsShow: { id: Date.now(), action: 'hide', seconds: 10, fixed: false } } });
  await wait(1500);
  assert.equal(await busy(), false, 'Retirar tira');

  // Tela cheia do Modelo 3 entrando (apresentação fixa) tira a arbitragem.
  await show({ fixed: true });
  await wait(1500);
  assert.equal(await busy(), true);
  await call('/api/patch', { visual: { introShow: { id: Date.now(), action: 'show', seconds: 8, fixed: true } } });
  await wait(1200);
  assert.equal(await busy(), false, 'apresentação tem a vez');
  await call('/api/patch', { visual: { introShow: { id: Date.now(), action: 'hide', seconds: 8, fixed: false } } });
  await wait(1500);

  // Linha (2026-11-08): a arbitragem do TV também entra no Linha, no desenho dele.
  const items = state.visuals.items.map((scene, index) => (index === 0 ? { ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, template: 'linha', gameId: 'game_1' } } } : scene));
  await call('/api/patch', { visuals: { ...state.visuals, items } });
  await wait(800);
  await show({ fixed: true });
  await wait(1200);
  assert.equal(await busy(), true, 'no Linha também aparece');
});
