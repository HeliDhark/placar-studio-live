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
const port = 59100 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tv-promo-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tv-promo-perfil-'));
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
const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('Modelo TV no Chrome: promo de evento (medidas, textos, entrada, sem logo)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const rect = selector => client.run(`(() => { const n = document.querySelector('${selector}'); if (!n) return null; const r = n.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
  const start = request => client.run(`window.PlacarTvPromo.start(${JSON.stringify(request)}, { fixed: true, instant: true })`);
  assert.equal(await start({ logo: LOGO, title: 'GP do Brasil', line: 'Próximo domingo · 13:00' }), true);
  assert.deepEqual(await rect('.tvp-logo'), { x: 1510, y: 44, w: 300, h: 112 });
  const title = await rect('.tvp-title');
  assert.deepEqual([title.x, title.y, title.w], [1480, 166, 360]);
  assert.equal((await rect('.tvp-line')).y, 210);
  assert.deepEqual(await client.run("[document.querySelector('.tvp-title').textContent, document.querySelector('.tvp-line').textContent]"), ['GP DO BRASIL', 'PRÓXIMO DOMINGO · 13:00']);
  assert.deepEqual(await client.run("[...document.querySelectorAll('.tvp-box > *')].filter(n => n.style.transform || n.style.opacity !== '1').map(n => n.className)"), [], 'fim da entrada sem pendência');
  // Começo: o logo chegando da direita, o texto ainda apagado.
  await client.run('window.PlacarTvPromo.setProgress(150)');
  assert.match(await client.run("document.querySelector('.tvp-logo').style.transform"), /^translateX\([\d.]+px\)$/);
  assert.equal(await client.run("document.querySelector('.tvp-title').style.opacity"), '0');
  // Texto longo comprime; sem logo, o texto sobe para o lugar dele.
  await start({ title: 'Um título de evento bem comprido demais', line: '' });
  assert.equal(await client.run("document.querySelectorAll('.tvp-logo, .tvp-line').length"), 0);
  assert.equal((await rect('.tvp-title')).y, 46);
  assert.equal(await client.run("document.querySelector('.tvp-title .tvp-label').getBoundingClientRect().width <= 361"), true);
  assert.equal(await start({}), false, 'vazio não entra');
  await client.run('window.PlacarTvPromo.stop(false)');
});

test('Modelo TV no Chrome: promo pelo painel e o canto dividido com os próximos jogos', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const state = await call('/api/state');
  if (!state.catalog.teams.some(team => team.id === 'team_p1')) {
    await call('/api/patch', { catalog: { ...state.catalog, teams: [...state.catalog.teams, { id: 'team_p1', name: 'Time P1', abbr: 'PUM', primary: '#c8102e', crest: '', placeId: 'world' }, { id: 'team_p2', name: 'Time P2', abbr: 'PDO', primary: '#111111', crest: '', placeId: 'world' }] } });
  }
  const promo = () => client.run('window.PlacarTvPromo.busy()');
  const next = () => client.run('window.PlacarTvNext.busy()');
  await call('/api/patch', { visual: { promoShow: { id: Date.now(), action: 'show', seconds: 1, fixed: false, title: 'Evento', line: 'Sábado' } } });
  await wait(900);
  assert.equal(await promo(), true);
  await wait(2000);
  assert.equal(await promo(), false, 'saiu depois do tempo');
  // Canto dividido: os próximos jogos entram e a promo sai; a promo entra e os próximos jogos saem.
  await call('/api/patch', { visual: { promoShow: { id: Date.now(), action: 'show', seconds: 10, fixed: true, title: 'Evento' } } });
  await wait(900);
  await call('/api/patch', { visual: { nextShow: { id: Date.now(), action: 'show', seconds: 10, fixed: true, games: [{ homeId: 'team_p1', awayId: 'team_p2' }] } } });
  await wait(1200);
  assert.deepEqual([await next(), await promo()], [true, false]);
  await call('/api/patch', { visual: { promoShow: { id: Date.now(), action: 'show', seconds: 10, fixed: true, title: 'Evento 2' } } });
  await wait(1200);
  assert.deepEqual([await next(), await promo()], [false, true]);
  await call('/api/patch', { visual: { promoShow: { id: Date.now(), action: 'hide' } } });
  await wait(800);
  assert.equal(await promo(), false, 'Retirar tira');
});
