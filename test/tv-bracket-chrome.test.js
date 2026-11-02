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
const port = 58100 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tv-chave-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tv-chave-perfil-'));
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
const TEAMS = Array.from({ length: 16 }, (_, i) => ({ id: `team_c${i + 1}`, name: `Time ${i + 1}`, abbr: `T${String(i + 1).padStart(2, '0')}`, primary: '#224466', crest: '', placeId: 'world' }));
const tie = (key, i, homeId, awayId, extra = {}) => ({ id: `${key}_${i + 1}`, homeId, awayId, leg1: null, leg2: null, penalties: null, winnerId: '', ...extra });
const r16 = Array.from({ length: 8 }, (_, i) => tie('r16', i, TEAMS[i * 2].id, TEAMS[i * 2 + 1].id, { leg1: { home: 2, away: 0 }, leg2: { home: 0, away: 1 } }));
r16[7] = tie('r16', 7, TEAMS[14].id, TEAMS[15].id, { leg1: { home: 1, away: 1 } });
const COPA = { id: 'copa_chave', name: 'Copa do Brasil', placeId: 'world', teamIds: TEAMS.map(team => team.id), knockout: { enabled: true, startPhase: 'r16', thirdPlace: false, legs: { r16: 2, qf: 2, sf: 2, final: 1 }, ties: { r16 } } };

async function seed() {
  const state = await call('/api/state');
  if (state.catalog.competitions.some(item => item.id === COPA.id)) return;
  await call('/api/patch', { catalog: { ...state.catalog, teams: [...state.catalog.teams, ...TEAMS], competitions: [...state.catalog.competitions, COPA] } });
}

test('Modelo TV no Chrome: chave completa (medidas, eliminados, ida e volta, entrada)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  await seed();
  await wait(600);
  const rect = selector => client.run(`(() => { const n = document.querySelector('${selector}'); if (!n) return null; const r = n.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
  const started = await client.run(`(async () => { const s = await (await fetch('/api/state')).json(); const comp = s.catalog.competitions.find(c => c.id === '${COPA.id}'); return window.PlacarTvBracket.start(window.PlacarKnockout.fullBracketSnapshot(comp, s.catalog), { fixed: true, instant: true }); })()`);
  assert.equal(started, true);
  assert.deepEqual(await client.run('window.PlacarTvBracket.debug()'), { active: true, slots: 28, lines: 14 });
  assert.deepEqual(await rect('.tvb-frame'), { x: 66, y: 76, w: 1788, h: 864 });
  assert.deepEqual(await rect('.tvb-title'), { x: 66, y: 76, w: 1788, h: 62 });
  assert.equal(await client.run("document.querySelector('.tvb-title').textContent"), 'COPA DO BRASILCHAVEAMENTO');
  assert.deepEqual(await client.run("[...document.querySelectorAll('.tvb-phase')].map(n => n.textContent)"), ['OITAVAS', 'QUARTAS', 'SEMIFINAL', 'FINAL', 'SEMIFINAL', 'QUARTAS', 'OITAVAS']);
  const slots = await client.run("[...document.querySelectorAll('.tvb-slot')].map(n => { const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), n.classList.contains('is-lost'), n.textContent]; })");
  assert.deepEqual(slots[0], [140, 290, 240, false, 'T0120'], 'oitavas 1, mandante: ida 2 e volta 0');
  assert.deepEqual(slots[1], [140, 290, 326, true, 'T0201'], 'eliminado apagado');
  assert.deepEqual(slots[8].slice(0, 3), [1630, 1780, 240], 'oitavas 5 do lado direito, alinhada pela borda de fora');
  assert.deepEqual(slots[15].slice(3), [false, 'T161'], 'só a ida: ninguém apagado, sem caixinha');
  assert.deepEqual(slots[16].slice(0, 3), [395, 545, 283], 'quartas 1 no meio das oitavas 1 e 2');
  assert.deepEqual(slots[23].slice(0, 2), [1375, 1525]);
  assert.deepEqual(slots.slice(24).map(slot => slot[0]), [630, 630, 1140, 1140], 'semis');
  assert.deepEqual(await client.run("[...document.querySelectorAll('.tvb-slot')].slice(0, 2).map(n => Number(getComputedStyle(n.firstChild).opacity))"), [1, 0.55], 'eliminado apagado de verdade depois da entrada');
  assert.equal(await client.run("document.querySelectorAll('.tvb-slot .tvb-leg2').length"), 14, 'volta na caixinha só onde foi jogada');
  assert.equal(await client.run("document.querySelectorAll('.tvb-slot .tvb-empty').length"), 5, 'vagas ainda sem time');
  assert.deepEqual(await rect('.tvb-final'), { x: 880, y: 503, w: 160, h: 120 });
  assert.equal(await client.run("document.querySelectorAll('.tvb-badge').length"), 16 + 7, 'sem escudo: sigla no círculo');
  assert.deepEqual(await client.run("[...document.querySelectorAll('.tvb-box *')].filter(n => (n.style && (n.style.transform || (n.style.opacity && n.style.opacity !== '1') || n.style.clipPath || n.style.strokeDashoffset))).map(n => n.className.baseVal || n.className)"), [], 'fim da entrada sem pendência');
  // Começo: quadro acendendo, oitavas ainda fora, linhas por desenhar.
  await client.run('window.PlacarTvBracket.setProgress(200)');
  assert.equal(await client.run("document.querySelector('.tvb-slot').style.opacity"), '0');
  assert.equal(await client.run("document.querySelector('.tvb-lines path').style.strokeDashoffset"), '1');
  assert.match(await client.run("document.querySelector('.tvb-title').style.clipPath"), /^inset\(0px [\d.]+%\)$/, 'abre do centro (lados iguais)');
  await client.run('window.PlacarTvBracket.setProgress(1000)');
  assert.match(await client.run("document.querySelectorAll('.tvb-slot')[1].style.transform"), /^$|translateX/);
  await client.run('window.PlacarTvBracket.stop(false)');
  assert.equal(await client.run('window.PlacarTvBracket.active()'), false);
});

test('Modelo TV no Chrome: chave completa pelo painel tira o placar e devolve no fim', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  await seed();
  await call('/api/patch', { visual: { cupShow: { id: Date.now(), action: 'show', competitionId: COPA.id, kind: 'full', seconds: 1, fixed: false } } });
  assert.equal((await call('/api/state')).visual.cupShow.kind, 'full', 'o servidor aceita a chave completa');
  await wait(1500);
  assert.equal(await client.run('window.PlacarTvBracket.active()'), true, 'no ar depois da saída do placar');
  await wait(3000);
  assert.equal(await client.run('window.PlacarTvBracket.active()'), false, 'saiu depois do tempo');
  await call('/api/patch', { visual: { cupShow: { id: Date.now(), action: 'show', competitionId: COPA.id, kind: 'full', seconds: 10, fixed: true } } });
  await wait(1500);
  assert.equal(await client.run('window.PlacarTvBracket.active()'), true);
  await call('/api/patch', { visual: { cupShow: { id: Date.now(), action: 'hide' } } });
  await wait(800);
  assert.equal(await client.run('window.PlacarTvBracket.active()'), false, 'Retirar tira');
});
