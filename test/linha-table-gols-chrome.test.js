'use strict';

// Tabela completa do Modelo Linha e os gols do meio: gol anulado não toca, o autor vem depois do GOOOOL guardado e
// nada guardado sobrevive à troca de cena (nem o pedido pula para o Modelo 3).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 52300 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tabela-gols-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tabela-gols-perfil-'));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const call = async (pathname, body) => (await fetch(`${origin}${pathname}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
let server;
let browser;
const killTree = child => {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
  else child.kill();
};
test.after(() => { killTree(browser); killTree(server); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {} });

const connect = async url => {
  const ws = new WebSocket(url);
  await new Promise(resolve => ws.once('open', resolve));
  let id = 0;
  const pending = new Map();
  ws.on('message', message => { const data = JSON.parse(message); if (pending.has(data.id)) { pending.get(data.id)(data.result); pending.delete(data.id); } });
  const cdp = (method, params = {}) => new Promise(resolve => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  return { ws, cdp, run: async expression => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value };
};


// Sobe o servidor de teste (porta própria) com a cena 1 no Modelo Linha e a barra no ar; abre a cena no navegador.
async function open() {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) { try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {} await wait(100); }
  const state = await call('/api/state');
  const visuals = state.visuals.items.map((scene, index) => index === 0 ? { ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, template: 'linha', gameId: 'game_1' } } } : scene);
  await call('/api/patch', { visuals: { ...state.visuals, items: visuals }, visual: { scoreboardVisible: true } });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1920,1080', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) { try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {} await wait(100); }
  const linha = await connect(page.webSocketDebuggerUrl);
  await linha.cdp('Page.navigate', { url: `${origin}/overlay.html?visual=visual_1` });
  await wait(3500);
  return linha;
}

// Faixa feita pelas regras, com o jogo do estado (no navegador).
const make = (type, data) => `(async () => { const st = await (await fetch('/api/state')).json(); const g = st.games.items.find(item => item.id === 'game_1'); return window.PlacarLinhaStripRules.fromEvent({ id: 1, gameId: g.id, type: '${type}', minute: "10'", data: ${JSON.stringify(data)} }, g, { events: [] }); })()`;
const play = (type, data) => `(async () => { (await ${make(type, data)}).forEach(strip => window.PlacarLinhaStrips.play(strip)); return true; })()`;
const debug = linha => linha.run('window.PlacarLinhaStrips.debug()');

const patchVisual = visual => call('/api/patch', { visual });
const patchGame = async change => {
  const state = await call('/api/state');
  await call('/api/patch', { games: { ...state.games, items: state.games.items.map(game => game.id === 'game_1' ? change(game) : game) } });
};

const ids = Array.from({ length: 20 }, (_, index) => `t${String(index + 1).padStart(2, '0')}`);
const catalog = {
  teams: ids.map((id, index) => ({ id, name: `Time ${index + 1}`, abbr: `T${index + 1}`, primary: index === 2 ? '#000000' : '#c3281e', secondary: '#000000', textColor: '#ffffff' })),
  competitions: [{ id: 'liga', name: 'Brasileirão', format: { template: 'blank', points: { win: 3, draw: 1 }, tiebreakers: [], zones: [{ name: 'Libertadores', from: 1, to: 4, color: '#2f80ff' }], groups: [] }, standings: { main: ids.map((teamId, index) => ({ teamId, w: 20 - index, d: 1, l: index, gf: 30, ga: 10 + index })) }, manualOrder: {}, round: { games: [] } }]
};
const tableShow = request => patchVisual({ tableShow: { id: Date.now(), action: 'show', competitionId: 'liga', groupId: '', page: 1, top: 4, teamIds: [], live: false, fixed: false, ...request } });
const table = linha => linha.run('window.PlacarLinhaTable.debug()');
const scene = async template => {
  const state = await call('/api/state');
  await call('/api/patch', { visuals: { ...state.visuals, items: state.visuals.items.map((item, index) => index === 0 ? { ...item, modules: { ...item.modules, scoreboard: { ...item.modules.scoreboard, template } } } : item) } });
};

test('tabela completa: gol anulado, autor guardado e troca de cena', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const linha = await open();
  await call('/api/patch', { catalog });
  await patchGame(game => ({ ...game, match: { ...game.match, catalogCompetitionId: 'liga', period: 'SECOND_HALF' }, teams: { home: { ...game.teams.home, catalogTeamId: 't14' }, away: { ...game.teams.away, catalogTeamId: 't01' } } }));
  await wait(800);

  // Gol anulado durante a completa: não toca GOOOOL depois.
  await tableShow({ kind: 'full', mode: 'page', seconds: 3 });
  await wait(1500);
  await patchGame(game => ({ ...game, match: { ...game.match, scoreHome: (Number(game.match.scoreHome) || 0) + 1 } }));
  await wait(800);
  await patchGame(game => ({ ...game, match: { ...game.match, scoreHome: Math.max(0, (Number(game.match.scoreHome) || 0) - 1) } }));
  await wait(5500);
  assert.equal(await linha.run('window.PlacarLinha.debug().shown'), true);
  assert.equal(await linha.run('window.PlacarLinha.debug().playing'), false, 'gol anulado não toca');

  // Gol com autor durante a completa: depois do GOOOOL vem a faixa do autor.
  await tableShow({ kind: 'full', mode: 'page', seconds: 3 });
  await wait(1500);
  const before = await call('/api/state');
  await call('/api/patch', { visual: { scorerShow: { id: Date.now(), side: 'home', withGoal: true, number: '9', name: 'Pedro' } }, games: { ...before.games, items: before.games.items.map(game => game.id === 'game_1' ? { ...game, match: { ...game.match, scoreHome: (Number(game.match.scoreHome) || 0) + 1 } } : game) } });
  await wait(5500);
  assert.equal(await linha.run('window.PlacarLinha.debug().playing'), true);
  await wait(5000);
  assert.equal((await debug(linha)).showing, 'scorer', 'a faixa do autor não se perde');
  await linha.run('window.PlacarLinhaStrips.clear()');
  await wait(1000);

  // Gol guardado não sobrevive à troca de cena.
  await tableShow({ kind: 'full', mode: 'page', seconds: 3, fixed: true });
  await wait(1500);
  await patchGame(game => ({ ...game, match: { ...game.match, scoreHome: (Number(game.match.scoreHome) || 0) + 1 } }));
  await wait(800);
  await scene('tv');
  await wait(1200);
  assert.equal(await linha.run('window.PlacarModel3Table.debug().active'), false, 'o Modelo 3 não pega a tabela do Linha');
  await scene('linha');
  await wait(4000);
  assert.equal(await linha.run('window.PlacarLinha.debug().playing'), false, 'gol guardado de antes não toca');
  await patchVisual({ tableShow: { id: Date.now(), action: 'hide' } });
  await wait(1500);
  linha.ws.close();
});
