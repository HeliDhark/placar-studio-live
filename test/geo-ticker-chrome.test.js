'use strict';

// Letreiro de outros jogos do Modelo Geométrico (bloco D, opção A): regras e tela.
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
const port = 65000 + Math.floor(Math.random() * 200);
const debugPort = port + 300;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-ticker-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-ticker-perfil-'));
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

const TEAMS = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ id: `tk_${id}`, name: `Time ${id.toUpperCase()}`, abbr: `T${id.toUpperCase()}A`, placeId: 'world', crest: '' }));
const COMP = { id: 'liga_tk', name: 'Liga Teste', placeId: 'world', teamIds: TEAMS.map(team => team.id) };
const feedGames = (goalsC = 0) => [
  { id: 'sofa_1', eventId: '1', groupId: 'main', homeId: 'tk_a', awayId: 'tk_b', homeScore: 1, awayScore: 0, status: 'live', minute: 30, startAt: 0 },
  { id: 'sofa_2', eventId: '2', groupId: 'main', homeId: 'tk_c', awayId: 'tk_d', homeScore: goalsC, awayScore: 0, status: 'live', minute: 31, startAt: 0 },
  { id: 'sofa_3', eventId: '3', groupId: 'main', homeId: 'tk_e', awayId: 'tk_f', homeScore: 2, awayScore: 2, status: 'finished', minute: null, startAt: 0 }
];
const liveRounds = games => ({ liga_tk: { games: [], closedGameId: '', closedEventIds: [], feed: { enabled: true, source: 'sofascore', tournamentId: '1', seasonId: '1', round: 9, updatedAt: 1, games, unknownTeams: [] } } });

test('regras: sem o jogo da transmissão, minuto/FIM, título com rodada; gol novo pelo placar que subiu', () => {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl, document: undefined });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public/js/geo-ticker.js'), 'utf8'), context);
  const R = window.PlacarGeoTickerRules;
  const game = { teams: { home: { catalogTeamId: 'tk_a' }, away: { catalogTeamId: 'tk_b' } } };
  const view = R.tickerView({ teams: TEAMS, competitions: [COMP] }, liveRounds(feedGames()), 'liga_tk', game);
  assert.equal(view.head, 'LIGA TESTE · RODADA 9');
  assert.deepEqual(view.games.map(item => `${item.home.abbr} ${item.homeScore}x${item.awayScore} ${item.away.abbr} ${item.tag}`), ["TCA 0x0 TDA 31'", 'TEA 2x2 TFA FIM']);
  const before = new Map(view.games.map(item => [item.eventId, item.homeScore + item.awayScore]));
  const after = R.tickerView({ teams: TEAMS, competitions: [COMP] }, liveRounds(feedGames(1)), 'liga_tk', game);
  assert.deepEqual([...R.newGoals(before, after.games)], ['2']);
  assert.deepEqual([...R.newGoals(null, after.games)], [], 'primeira leitura não é gol');
});

test('Geométrico: letreiro ligado pelo painel, GOL no jogo que marcou, some com o placar embaixo', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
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
  await call('/api/patch', { visuals, match: { catalogCompetitionId: 'liga_tk' }, visual: { scoreboardVisible: true, liveRounds: liveRounds(feedGames()) }, catalog: { ...state.catalog, teams: [...state.catalog.teams, ...TEAMS], competitions: [...state.catalog.competitions, COMP] } });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1920,1080', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {}
    await wait(100);
  }
  const client = await connect(page.webSocketDebuggerUrl);
  await client.cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  // Painel: a chave do letreiro (competição do jogo).
  await client.cdp('Page.navigate', { url: `${origin}/control.html` });
  await wait(3000);
  await client.run(`(() => { const t = document.querySelector('#tickerToggle'); t.checked = true; t.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await wait(800);
  assert.deepEqual((await call('/api/state')).visual.tickerShow, { enabled: true, competitionId: 'liga_tk' });
  await client.cdp('Page.navigate', { url: `${origin}/overlay.html` });
  await wait(3500);
  const look = () => client.run(`(() => { const box = document.querySelector('.geo-ticker'); return box ? { head: box.querySelector('.gtk-head small').textContent, games: box.querySelectorAll('.gtk-row:first-child .gtk-game').length, goals: [...box.querySelectorAll('.gtk-row:first-child .gtk-game.is-goal .gtk-abbr')].map(n => n.textContent), visible: getComputedStyle(box).visibility } : null; })()`);
  const first = await look();
  assert.deepEqual([first.head, first.games, first.goals, first.visible], ['LIGA TESTE · RODADA 9', 3, [], 'visible']);
  // Gol no jogo C × D.
  await call('/api/patch', { visual: { liveRounds: liveRounds(feedGames(1)) } });
  await wait(1200);
  assert.deepEqual((await look()).goals, ['TCA', 'TDA'], 'GOL no jogo que marcou');
  // Placar embaixo no ar: o letreiro some (volta quando ele sai).
  await call('/api/patch', { visual: { lowScoreShow: { id: Date.now(), action: 'show', seconds: 30, fixed: true } } });
  await wait(1500);
  assert.equal((await look()).visible, 'hidden');
  // Desligado no painel: sai.
  await call('/api/patch', { visual: { lowScoreShow: { id: Date.now(), action: 'hide' }, tickerShow: { enabled: false, competitionId: '' } } });
  await wait(1200);
  assert.equal(await look(), null);
});
