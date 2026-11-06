'use strict';

// Jogos da rodada no Modelo Geométrico: regras (ao vivo, encerrado, por vir, páginas) e tela pelo painel com ◀ ▶.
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
const port = 64200 + Math.floor(Math.random() * 200);
const debugPort = port + 300;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-georound-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-georound-perfil-'));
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
const sandbox = { window: {}, Date, Math, Number, String };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public/js/geo-round.js'), 'utf8'), sandbox);
const R = sandbox.window.PlacarGeoRoundRules;
const TEAMS = Array.from({ length: 24 }, (_, i) => ({ id: `r${i}`, name: `Time ${i}`, abbr: `T${String(i).padStart(2, '0')}`, primary: i === 0 ? '#000000' : '#336699', crest: '' }));
const start = Math.floor(new Date(2026, 10, 8, 16, 0).getTime() / 1000);
const FEED_GAMES = Array.from({ length: 12 }, (_, i) => ({
  id: `sofa_${i}`, eventId: String(100 + i), groupId: 'main', homeId: `r${i * 2}`, awayId: `r${i * 2 + 1}`, homeName: '', awayName: '', homeAbbr: '', awayAbbr: '',
  homeScore: i === 0 ? 2 : i === 1 ? 0 : 1, awayScore: i === 0 ? 1 : i === 1 ? 3 : 1, status: i < 2 ? 'finished' : i < 4 ? 'live' : 'pending', minute: i < 4 ? 71 : null,
  startAt: start, unknown: false, homeBase: null, awayBase: null
}));
const COMP = { id: 'liga', name: 'Liga Teste', placeId: 'world', participantIds: TEAMS.map(t => t.id), format: { groups: [] }, standings: {} };

test('regras: ao vivo, encerrado (perdedor apagado), por vir (horário e dia), 10 por página, jogo da transmissão com faixa', () => {
  const live = { liga: { games: [], feed: { enabled: true, round: 7, games: FEED_GAMES } } };
  const game = { teams: { home: { catalogTeamId: 'r6' }, away: { catalogTeamId: 'r7' } } };
  const view = JSON.parse(JSON.stringify(R.geoRoundView({ teams: TEAMS, competitions: [COMP] }, live, 'liga', game)));
  assert.equal(view.head, 'LIGA TESTE · RODADA 7');
  assert.deepEqual(view.pages.map(page => page.length), [10, 2]);
  const [fin, fin2, , liveGame, pending] = view.pages[0];
  assert.deepEqual([fin.center, fin.note, fin.lose, fin.centerWhite], ['2 × 1', 'ENCERRADO', 'away', false]);
  assert.equal(fin2.lose, 'home');
  assert.deepEqual([liveGame.center, liveGame.note], ['1 × 1', "AO VIVO · 71'"]);
  assert.deepEqual([pending.center, pending.note, pending.centerWhite], ['16:00', 'DOMINGO · 08/11', true]);
  assert.ok(view.pages[0][3].live, 'jogo da transmissão (r6 × r7) com a faixa');
  assert.equal(view.pages[0][0].live, null);
  assert.equal(R.geoRoundView({ teams: TEAMS, competitions: [COMP] }, {}, 'liga', game), null, 'sem jogos: nada');
});

test('Geométrico: jogos da rodada pelo painel, páginas automáticas e pelo botão ◀ ▶', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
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
  await call('/api/patch', {
    visuals, visual: { scoreboardVisible: true, liveRounds: { liga: { games: [], closedGameId: '', closedEventIds: [], feed: { enabled: true, source: 'sofascore', tournamentId: '1', seasonId: '1', round: 7, updatedAt: 1, games: FEED_GAMES, unknownTeams: [] } } } },
    catalog: { ...state.catalog, teams: [...state.catalog.teams, ...TEAMS], competitions: [...state.catalog.competitions, COMP] }
  });
  assert.equal((await call('/api/state')).visual.liveRounds.liga.feed.games[4].startAt, start, 'servidor guarda a hora de início');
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
  await call('/api/patch', { visual: { roundShow: { id: Date.now(), action: 'show', competitionId: 'liga', seconds: 30, fixed: true } } });
  await wait(2500);
  const look = () => client.run(`(() => ({
    rows: [...document.querySelectorAll('.geo-round-stage .ggr-row')].filter(n => getComputedStyle(n.parentNode).opacity !== '0').length,
    first: (() => { const n = document.querySelector('.geo-round-stage .ggr-row'); if (!n) return null; const b = n.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; })(),
    count: [...document.querySelectorAll('.geo-round-stage .gcu-page-count')].map(n => n.textContent).pop() || '',
    title: (document.querySelector('.geo-round-stage .gcu-title') || {}).textContent,
    scene: getComputedStyle(document.querySelector('.geo-scene')).visibility
  }))()`);
  const first = await look();
  assert.deepEqual([first.rows, first.first, first.count, first.title, first.scene], [10, [120, 270, 820, 80], 'PÁGINA 1 DE 2', 'JOGOS DA RODADA', 'hidden']);

  // Página seguinte pelo painel; e de volta.
  await call('/api/patch', { visual: { pageStep: { id: Date.now(), step: 1 } } });
  await wait(1200);
  assert.equal((await look()).count, 'PÁGINA 2 DE 2');
  await call('/api/patch', { visual: { pageStep: { id: Date.now(), step: -1 } } });
  await wait(1200);
  assert.equal((await look()).count, 'PÁGINA 1 DE 2');

  await call('/api/patch', { visual: { roundShow: { id: Date.now(), action: 'hide' } } });
  await wait(1200);
  assert.equal(await client.run(`document.querySelectorAll('.geo-round-stage').length`), 0);
  assert.equal(await client.run(`getComputedStyle(document.querySelector('.geo-scene')).visibility`), 'visible');

  // Painel: o botão existe e os dois botões de página também.
  const panel = await (await fetch(`${origin}/control.html`)).text();
  assert.ok(panel.includes('id="roundShowButton"') && panel.includes('data-page-step="-1"') && panel.includes('data-page-step="1"'));
});
