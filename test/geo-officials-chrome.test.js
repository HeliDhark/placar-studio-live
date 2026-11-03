'use strict';

// Arbitragem no Modelo Geométrico: regras (nome, médias, equipe) e tela cheia pelo botão do painel.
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
const port = 63300 + Math.floor(Math.random() * 200);
const debugPort = port + 300;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geoarb-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geoarb-perfil-'));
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
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public/js/geo-officials.js'), 'utf8'), sandbox);
const rules = sandbox.window.PlacarGeoOfficialsRules;
const officials = { referee: 'Raphael Claus', refereeCountry: 'Brasil', assistant1: 'Danilo Manis', assistant2: 'Rodrigo Corrêa', var: 'Rodolpho Toski' };

test('regras: árbitro em duas partes, médias por jogo, equipe na ordem e sem vazios', () => {
  const view = JSON.parse(JSON.stringify(rules.geoOfficialsView({ teams: { home: { name: 'Cruzeiro' }, away: { name: 'Flamengo' } }, match: { officials, refereeGames: 38, refereeYellow: 194, refereeRed: 8 } })));
  assert.equal(view.title, 'CRUZEIRO × FLAMENGO');
  assert.deepEqual([view.main.first, view.main.last, view.main.country], ['RAPHAEL', 'CLAUS', 'BRASIL']);
  assert.deepEqual(view.main.stats.map(s => s.value), ['5,1', '0,21', '38']);
  assert.deepEqual(view.crew.map(c => [c.label, c.last]), [['ASSISTENTE 1', 'MANIS'], ['ASSISTENTE 2', 'CORRÊA'], ['VAR', 'TOSKI']]);
  assert.equal(rules.geoOfficialsView({ match: { officials: { referee: 'A B', refereeCountry: 'BR' } } }).main.country, 'BRASIL', 'sigla vira nome');
  const bare = rules.geoOfficialsView({ match: { officials: { referee: 'Anderson' } } });
  assert.deepEqual([bare.main.first, bare.main.last, bare.main.stats.length, bare.crew.length], ['', 'ANDERSON', 0, 0]);
});

test('Geométrico: arbitragem em tela cheia pelo botão do painel; o placar some e volta', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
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
  visuals.items[0].modules.scoreboard = { ...visuals.items[0].modules.scoreboard, template: 'geometrico', gameId: 'game_1' };
  visuals.items[0].modules.fixedLineup = { enabled: true, sides: 'both', x: 0, y: 0, scale: 1, centerScoreboard: true };
  await call('/api/patch', {
    visuals, visual: { scoreboardVisible: true },
    teams: { home: { name: 'Cruzeiro', abbr: 'CRU' }, away: { name: 'Flamengo', abbr: 'FLA' } },
    match: { period: 'FIRST_HALF', officials, refereeGames: 38, refereeYellow: 194, refereeRed: 8 }
  });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1920,1080', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {}
    await wait(100);
  }
  const client = await connect(page.webSocketDebuggerUrl);
  await client.cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await client.cdp('Page.navigate', { url: `${origin}/overlay.html` });
  await wait(4500);
  await call('/api/patch', { visual: { officialsShow: { id: Date.now(), action: 'show', seconds: 30, fixed: false } } });
  await wait(2500);
  const shown = await client.run(`(() => ({
    stage: document.querySelectorAll('.geo-officials-stage').length,
    last: [...document.querySelectorAll('.gof-last')].map(n => n.textContent),
    roles: [...document.querySelectorAll('.gof-role')].map(n => n.textContent),
    stats: [...document.querySelectorAll('.gof-stat b')].map(n => n.textContent),
    scene: getComputedStyle(document.querySelector('.geo-scene')).visibility,
    fixed: getComputedStyle(document.querySelector('.flu-root')).visibility,
    main: (() => { const b = document.querySelector('.gof-main').getBoundingClientRect(); return [b.left, b.top, b.width]; })()
  }))()`);
  assert.equal(shown.stage, 1);
  assert.deepEqual(shown.last, ['CLAUS', 'MANIS', 'CORRÊA', 'TOSKI']);
  assert.deepEqual(shown.roles, ['ÁRBITRO', 'ASSISTENTE 1', 'ASSISTENTE 2', 'VAR']);
  assert.deepEqual(shown.stats, ['5,1', '0,21', '38']);
  assert.equal(shown.scene, 'hidden', 'placar escondido durante a tela');
  assert.equal(shown.fixed, 'hidden', 'escalação fixa escondida durante a tela');
  assert.deepEqual(shown.main, [120, 270, 760]);

  await call('/api/patch', { visual: { officialsShow: { id: Date.now(), action: 'hide', seconds: 10, fixed: false } } });
  await wait(1200);
  const after = await client.run(`({ stage: document.querySelectorAll('.geo-officials-stage').length, scene: getComputedStyle(document.querySelector('.geo-scene')).visibility, fixed: getComputedStyle(document.querySelector('.flu-root')).visibility })`);
  assert.deepEqual(after, { stage: 0, scene: 'visible', fixed: 'visible' });
});
