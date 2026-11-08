'use strict';

// Modelo Linha ligado à central: cartão, autor do gol, VAR (parado ao reabrir), copa ao ligar a barra, troca de cena
// e a disputa de pênaltis no lugar da barra — tudo pelo servidor, como o painel faz.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 50800 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-link-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-link-perfil-'));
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

test('central → Linha: cartão, autor, VAR parado ao reabrir, copa, troca de cena e pênaltis', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const linha = await open();

  // Cartão pelo painel.
  await patchVisual({ cardShow: { id: Date.now(), side: 'away', type: 'secondYellow', number: '15', name: 'Gustavo Gómez' } });
  await wait(1500);
  assert.equal((await debug(linha)).showing, 'card');
  assert.match(await linha.run("document.querySelector('.linha-strips').textContent"), /GUSTAVO GÓMEZ.*EXPULSO/);
  await linha.run('window.PlacarLinhaStrips.clear()');

  // Gol com autor: o GOOOOL toca e a faixa do autor vem depois.
  // Como o painel: pedido do autor e placar novo no mesmo envio.
  const before = await call('/api/state');
  await call('/api/patch', { visual: { scorerShow: { id: Date.now(), side: 'home', withGoal: true, number: '9', name: 'Pedro' } }, games: { ...before.games, items: before.games.items.map(game => game.id === 'game_1' ? { ...game, match: { ...game.match, scoreHome: (Number(game.match.scoreHome) || 0) + 1 } } : game) } });
  await wait(1500);
  assert.equal(await linha.run('window.PlacarLinha.debug().playing'), true, 'gol tocando');
  assert.deepEqual(await debug(linha), { showing: null, queue: 1, lines: 0 }, 'autor espera o gol');
  await wait(4500);
  assert.equal((await debug(linha)).showing, 'scorer');
  await linha.run('window.PlacarLinhaStrips.clear()');

  // Gol com autor anulado durante o GOOOOL: a faixa do autor não aparece.
  const again = await call('/api/state');
  await call('/api/patch', { visual: { scorerShow: { id: Date.now(), side: 'home', withGoal: true, number: '9', name: 'Pedro' } }, games: { ...again.games, items: again.games.items.map(game => game.id === 'game_1' ? { ...game, match: { ...game.match, scoreHome: (Number(game.match.scoreHome) || 0) + 1 } } : game) } });
  await wait(1200);
  await patchGame(game => ({ ...game, match: { ...game.match, scoreHome: Math.max(0, (Number(game.match.scoreHome) || 0) - 1) } }));
  await wait(5500);
  assert.equal((await debug(linha)).showing, null, 'autor de gol anulado não aparece');

  // VAR: checagem parada; reabrir a página traz a checagem de volta; limpar tira.
  await patchVisual({ varShow: { id: Date.now(), phase: 'check', kind: 'check', motive: 'POSSÍVEL PÊNALTI' } });
  await wait(1500);
  assert.equal((await debug(linha)).showing, 'varCheck');
  await linha.cdp('Page.reload');
  await wait(3500);
  assert.equal((await debug(linha)).showing, 'varCheck', 'reaberta com a checagem em andamento');
  await patchVisual({ varShow: { id: Date.now(), phase: 'clear' } });
  await wait(1500);
  assert.equal((await debug(linha)).showing, null);

  // Copa no jogo de volta: ao ligar a barra entra a faixa com o agregado.
  const cup = { id: 'copa', name: 'Copa do Brasil', knockout: { enabled: true, startPhase: 'qf', thirdPlace: false, legs: { qf: 2, sf: 2, final: 1 }, ties: { qf: [{ id: 'qf_1', homeId: 'a', awayId: 'b', leg1: { home: 1, away: 2 }, leg2: null, penalties: null, winnerId: '' }] } } };
  await call('/api/patch', { catalog: { competitions: [cup], teams: [{ id: 'a', name: 'Time A' }, { id: 'b', name: 'Time B' }] } });
  await patchGame(game => ({ ...game, match: { ...game.match, catalogCompetitionId: 'copa', scoreHome: 2, scoreAway: 0, period: 'SECOND_HALF' }, teams: { home: { ...game.teams.home, catalogTeamId: 'b' }, away: { ...game.teams.away, catalogTeamId: 'a' } } }));
  await patchVisual({ scoreboardVisible: false });
  await wait(1500);
  await patchVisual({ scoreboardVisible: true });
  await wait(1500);
  assert.equal((await debug(linha)).showing, 'cup');
  assert.match(await linha.run("document.querySelector('.linha-strips').textContent"), /VOLTA.*AGREGADO.*4 – 1/);

  // Cena trocada para o Modelo 3: nada fica no ar.
  let state = await call('/api/state');
  await call('/api/patch', { visuals: { ...state.visuals, items: state.visuals.items.map((scene, index) => index === 0 ? { ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, template: 'tv' } } } : scene) } });
  await wait(1500);
  assert.deepEqual(await debug(linha), { showing: null, queue: 0, lines: 0 });
  state = await call('/api/state');
  await call('/api/patch', { visuals: { ...state.visuals, items: state.visuals.items.map((scene, index) => index === 0 ? { ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, template: 'linha' } } } : scene) } });
  await wait(3000);

  // Pênaltis: a barra sai e a disputa entra; no fim a barra volta e a disputa sai.
  await patchGame(game => ({ ...game, match: { ...game.match, catalogCompetitionId: '', period: 'PENALTIES' }, penalties: { ...game.penalties, rounds: [{ id: 'round_1', home: [true, false], away: [true] }], activeRoundId: 'round_1' } }));
  await wait(500);
  assert.equal(await linha.run("getComputedStyle(document.querySelector('.linha-shootout .lso-pill')).opacity"), '0', 'a disputa espera a barra sair');
  await wait(1500);
  assert.equal(await linha.run('window.PlacarLinha.debug().shown'), false, 'barra fora nos pênaltis');
  assert.equal(await linha.run('window.PlacarLinhaShootout.debug().shown'), true);
  assert.equal(await linha.run("document.querySelectorAll('.linha-shootout .lso-k').length"), 10);
  // Pênalti perdido é só a bolinha vermelha, sem o X; a sigla fica no meio da pílula do time.
  assert.equal(await linha.run("[...document.querySelectorAll('.linha-shootout .lso-k.is-miss')].map(ball => ball.textContent).join('|')"), '');
  const gaps = JSON.parse(await linha.run("JSON.stringify([...document.querySelectorAll('.linha-shootout .lso-abbr')].map(abbr => { const a = abbr.getBoundingClientRect(); const p = abbr.parentNode.getBoundingClientRect(); return Math.abs((a.left - p.left) - (p.right - a.right)); }))"));
  gaps.forEach(gap => assert.ok(gap <= 2, `sigla fora do centro (${gap}px)`));
  await patchVisual({ cardShow: { id: Date.now(), side: 'home', type: 'yellow', number: '5', name: 'Pulgar' } });
  await wait(1200);
  assert.equal((await debug(linha)).showing, null, 'nada por cima da disputa');
  await patchGame(game => ({ ...game, match: { ...game.match, period: 'FINISHED' } }));
  await wait(300);
  assert.equal(await linha.run('window.PlacarLinha.debug().shown'), false, 'a barra espera a disputa sair');
  await wait(1700);
  // Fim de jogo: a barra volta, ou o placar embaixo automático (como no TV) está no ar no lugar dela.
  assert.equal(await linha.run('window.PlacarLinha.debug().shown || Boolean(window.PlacarTvLowScore && window.PlacarTvLowScore.busy())'), true, 'barra de volta (ou placar embaixo no lugar)');
  assert.equal(await linha.run('window.PlacarLinhaShootout.debug().shown'), false);
  linha.ws.close();
});
