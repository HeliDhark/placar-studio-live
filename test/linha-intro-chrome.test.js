'use strict';

// Apresentação dos times do Modelo Linha pelo pedido do painel: a barra sai, a apresentação entra (rodapé só com o que
// foi preenchido), a barra volta no fim e o gol do meio toca depois; troca de cena tira tudo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 52800 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-intro-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-intro-perfil-'));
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
const intro = linha => linha.run('window.PlacarLinhaIntro.debug()');
const introShow = request => patchVisual({ introShow: { id: Date.now(), action: 'show', seconds: 3, fixed: false, ...request } });

test('apresentação: barra sai e volta, rodapé com o que existe, gol guardado, troca de cena', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const linha = await open();
  await patchGame(game => ({ ...game, match: { ...game.match, competition: 'Brasileirão', round: 'Rodada 15', stadium: 'Maracanã', city: 'Rio de Janeiro', date: '', time: '', period: 'PRE_GAME' }, teams: { home: { ...game.teams.home, name: 'Flamengo', city: 'Rio de Janeiro - RJ' }, away: { ...game.teams.away, name: 'Palmeiras', city: '' } } }));
  await wait(800);
  await introShow({});
  await wait(1800);
  assert.equal(await linha.run('window.PlacarLinha.debug().shown'), false, 'barra fora');
  assert.equal((await intro(linha)).shown, true);
  assert.equal(await linha.run("document.querySelectorAll('.li-info .li-pill').length"), 2, 'rodapé: estádio e cidade');
  assert.equal(await linha.run("document.querySelectorAll('.li-city').length"), 1, 'só a casa tem cidade');
  assert.match(await linha.run("document.querySelector('.linha-screen').textContent"), /FLAMENGO.*PALMEIRAS/);
  await patchGame(game => ({ ...game, match: { ...game.match, scoreHome: (Number(game.match.scoreHome) || 0) + 1 } }));
  await wait(800);
  assert.equal(await linha.run('window.PlacarLinha.debug().playing'), false, 'gol guardado');
  await wait(4000);
  assert.equal((await intro(linha)).shown, false);
  assert.equal(await linha.run('window.PlacarLinha.debug().shown'), true, 'barra de volta');
  assert.equal(await linha.run('window.PlacarLinha.debug().playing'), true, 'o gol guardado toca');
  await wait(5000);

  // Fixa e troca de cena no meio: some.
  await introShow({ fixed: true });
  await wait(1800);
  assert.equal((await intro(linha)).shown, true);
  await call('/api/patch', { catalog: { teams: [{ id: 'a', name: 'Time A', abbr: 'TA' }, { id: 'b', name: 'Time B', abbr: 'TB' }], competitions: [{ id: 'liga', name: 'Liga', format: { template: 'blank', points: { win: 3, draw: 1 }, tiebreakers: [], zones: [], groups: [] }, standings: { main: [{ teamId: 'a', w: 1, d: 0, l: 0, gf: 1, ga: 0 }, { teamId: 'b', w: 0, d: 0, l: 1, gf: 0, ga: 1 }] }, manualOrder: {}, round: { games: [] } }] } });
  await patchVisual({ tableShow: { id: Date.now(), action: 'show', competitionId: 'liga', kind: 'full', mode: 'page', page: 1, top: 4, teamIds: [], seconds: 5, fixed: false, live: false } });
  await wait(1500);
  assert.equal(await linha.run('window.PlacarLinhaTable.debug().kind'), null, 'a tabela não entra por cima da apresentação');
  const state = await call('/api/state');
  await call('/api/patch', { visuals: { ...state.visuals, items: state.visuals.items.map((item, index) => index === 0 ? { ...item, modules: { ...item.modules, scoreboard: { ...item.modules.scoreboard, template: 'tv' } } } : item) } });
  await wait(1200);
  assert.equal((await intro(linha)).shown, false);
  assert.equal(await linha.run('window.PlacarModel3Intro ? Boolean(window.PlacarModel3Intro.debug && window.PlacarModel3Intro.debug().active) : false'), false, 'o Modelo 3 não pega a apresentação do Linha');
  linha.ws.close();
});
