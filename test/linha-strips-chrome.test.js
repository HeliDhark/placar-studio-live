'use strict';

// Faixas do Modelo Linha no navegador de verdade: uma por vez, em fila, esperando o GOOOOL; a checagem do VAR fica
// parada até a decisão (que entra na frente) e os acontecimentos da central chegam ao Linha.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 50300 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-faixas-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-faixas-perfil-'));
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

test('faixas: uma por vez, esperam o gol, VAR parado até a decisão', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const linha = await open();
  // A ligação com o overlay vem depois; aqui a camada é ligada à mão.
  await linha.run("window.PlacarLinhaStrips.attach(window.PlacarLinha.layer('strips'))");
  await linha.run(play('card', { side: 'away', type: 'yellow', name: 'Gustavo Gómez' }));
  await linha.run(play('sub', { events: [{ side: 'home', pairs: [{ inName: 'Bruno Henrique', outName: 'Gerson' }] }] }));
  await wait(900);
  assert.deepEqual(await debug(linha), { showing: 'card', queue: 1, lines: 1 });
  assert.equal(await linha.run("document.querySelectorAll('.linha-strips .ls-pill').length"), 3);
  assert.match(await linha.run("document.querySelector('.linha-strips').textContent"), /GUSTAVO GÓMEZ/);
  await wait(6000);
  assert.equal((await debug(linha)).showing, 'sub');
  await linha.run('window.PlacarLinhaStrips.clear()');
  await wait(500);
  assert.deepEqual(await debug(linha), { showing: null, queue: 0, lines: 0 });

  // Durante o GOOOOL a faixa espera.
  await linha.run("window.PlacarLinha.goal('home')");
  await wait(300);
  await linha.run(play('card', { side: 'home', type: 'red', name: 'Léo Pereira' }));
  await wait(900);
  assert.deepEqual(await debug(linha), { showing: null, queue: 1, lines: 0 }, 'espera o gol acabar');
  await wait(4500);
  assert.equal((await debug(linha)).showing, 'card');
  await linha.run('window.PlacarLinhaStrips.clear()');
  await wait(500);

  // VAR: a checagem fica; o cartão espera; a decisão entra na frente.
  await linha.run(play('var', { phase: 'check', kind: 'check', motive: 'POSSÍVEL PÊNALTI' }));
  await linha.run(play('card', { side: 'away', type: 'yellow', name: 'Piquerez' }));
  await wait(6500);
  assert.deepEqual(await debug(linha), { showing: 'varCheck', queue: 1, lines: 1 });
  await linha.run(play('var', { phase: 'decision', side: 'home', decision: 'penaltyAwarded' }));
  await wait(900);
  assert.deepEqual(await debug(linha), { showing: 'varDecision', queue: 1, lines: 1 }, 'decisão no lugar da checagem; o cartão continua na fila');
  await linha.run(play('var', { phase: 'check', kind: 'check' }));
  await wait(900);
  await linha.run(play('var', { phase: 'clear' }));
  await wait(600);
  assert.notEqual((await debug(linha)).showing, 'varCheck', 'limpar tira a checagem');
  await linha.run('window.PlacarLinhaStrips.clear()');

  // Nova checagem do VAR (outro tipo ou motivo) troca a que está no ar.
  await linha.run(play('var', { phase: 'check', kind: 'check' }));
  await wait(900);
  await linha.run(play('var', { phase: 'check', kind: 'monitor', motive: 'IMPEDIMENTO' }));
  await wait(1200);
  assert.deepEqual(await debug(linha), { showing: 'varCheck', queue: 0, lines: 1 });
  assert.match(await linha.run("document.querySelector('.linha-strips').textContent"), /REVISÃO NO MONITOR.*IMPEDIMENTO/);
  await linha.run('window.PlacarLinhaStrips.clear()');

  // Gol anulado: a faixa do autor sai da fila (e do ar).
  await linha.run(play('card', { side: 'home', type: 'yellow', name: 'Gerson' }));
  await linha.run(play('scorer', { side: 'home', name: 'Pedro' }));
  await wait(600);
  await linha.run("window.PlacarLinhaStrips.drop('scorer')");
  assert.deepEqual(await debug(linha), { showing: 'card', queue: 0, lines: 1 });
  await linha.run('window.PlacarLinhaStrips.clear()');
  await linha.run(play('scorer', { side: 'home', name: 'Pedro' }));
  await wait(900);
  await linha.run("window.PlacarLinhaStrips.drop('scorer')");
  await wait(800);
  assert.equal((await debug(linha)).showing, null);

  // Saída interrompida por uma limpeza não deixa a faixa seguinte presa na tela.
  await linha.run("window.PlacarLinhaStrips.play({ key: 'a', lines: [[{ tone: 'black', text: 'A' }]], hold: 100 })");
  await wait(640);
  await linha.run('window.PlacarLinhaStrips.clear()');
  await linha.run("window.PlacarLinhaStrips.play({ key: 'b', lines: [[{ tone: 'black', text: 'B' }]], hold: 100 })");
  await wait(2000);
  assert.equal((await debug(linha)).showing, null, 'a faixa B saiu');
  assert.equal(await linha.run("document.querySelectorAll('.linha-strips .ls-strip').length"), 0);

  // Placar fora do ar: a faixa do ar sai e as novas não tocam (como no Modelo 3).
  await linha.run(play('card', { side: 'away', type: 'yellow', name: 'Piquerez' }));
  await wait(700);
  await call('/api/patch', { visual: { scoreboardVisible: false } });
  await wait(1000);
  assert.deepEqual(await debug(linha), { showing: null, queue: 0, lines: 0 });
  await linha.run(play('card', { side: 'away', type: 'yellow', name: 'Piquerez' }));
  await wait(700);
  assert.equal((await debug(linha)).showing, null, 'fora do ar não toca');
  linha.ws.close();
});
