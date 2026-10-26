'use strict';

// Tabela do Modelo Linha no navegador de verdade: mini embaixo da barra (as faixas esperam), completa em tela cheia
// com páginas, fixa até Retirar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 51300 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tabela-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tabela-perfil-'));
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

// Retrato de 20 times (zona nos 4 primeiros, o 3º preto, 1º e 2º em campo e mudando de posição), pelas regras do Linha.
const rows = "Array.from({ length: 20 }, (_, i) => ({ position: i + 1, abbr: 'T' + (i + 1), name: 'Time ' + (i + 1), p: 60 - i, j: 28, w: 18, d: 5, l: 5, sg: 10 - i, gf: 30, color: i < 4 ? '#2f80ff' : '', guaranteed: false, delta: i === 0 ? 1 : i === 1 ? -1 : 0, teamId: 't' + (i + 1), crest: '', primary: i === 2 ? '#000000' : '#c3281e', secondary: '#000000', textColor: '#ffffff', gap: i === 13 }))";
const start = (kind, pages, options) => `(() => { const rows = ${rows}; const snap = window.PlacarLinhaTableRules.linhaTableSnapshot({ kind: '${kind}', group: '', zones: [{ name: 'Libertadores', color: '#2f80ff' }], pages: ${pages} }, { teams: { home: { catalogTeamId: 't1' }, away: { catalogTeamId: 't2' } } }); window.__done = 0; window.PlacarLinhaTable.start(snap, ${JSON.stringify(options)}, () => { window.__done += 1; }); return true; })()`;
const table = linha => linha.run('window.PlacarLinhaTable.debug()');

test('tabela: mini com as faixas esperando, completa com páginas, fixa até retirar', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const linha = await open();
  await linha.run("window.PlacarLinhaStrips.attach(window.PlacarLinha.layer('strips'))");

  // Mini "ao redor" (com tracinho) por 2 s; um cartão no meio espera a mini sair.
  await linha.run(start('mini', '[[rows[0], rows[1], rows[2], rows[13], rows[14]]]', { seconds: 2 }));
  await wait(1000);
  assert.deepEqual(await table(linha), { kind: 'mini', page: 1, rows: 5 });
  assert.equal(await linha.run("document.querySelectorAll('.linha-table .lt-row').length"), 5);
  assert.equal(await linha.run("document.querySelectorAll('.linha-table .lt-row.is-live').length"), 2);
  assert.equal(await linha.run("document.querySelectorAll('.linha-table .lt-delta').length"), 2);
  assert.equal(await linha.run("document.querySelectorAll('.linha-table .lt-sep').length"), 1);
  assert.equal(await linha.run('window.PlacarLinhaTable.covering()'), true);
  await linha.run(play('card', { side: 'home', type: 'yellow', name: 'Gerson' }));
  await wait(800);
  assert.equal((await debug(linha)).showing, null, 'a faixa espera a mini');
  await wait(3500);
  assert.equal((await table(linha)).kind, null);
  assert.equal(await linha.run('window.__done'), 1);
  assert.equal((await debug(linha)).showing, 'card');
  await linha.run('window.PlacarLinhaStrips.clear()');

  // Completa em duas páginas de 10.
  await linha.run(start('full', '[rows.slice(0, 10), rows.slice(10, 20)]', { seconds: 1.5 }));
  await wait(1200);
  assert.deepEqual(await table(linha), { kind: 'full', page: 1, rows: 10 });
  assert.equal(await linha.run('window.PlacarLinhaTable.busy()'), true);
  assert.equal(await linha.run("document.querySelectorAll('.linha-table .lt-legend span').length"), 1);
  await wait(1800);
  assert.equal((await table(linha)).page, 2);
  await wait(3000);
  assert.equal((await table(linha)).kind, null);
  assert.equal(await linha.run('window.__done'), 1);

  // Fixa: fica até retirar.
  await linha.run(start('full', '[rows]', { seconds: 1, fixed: true }));
  await wait(3500);
  assert.deepEqual(await table(linha), { kind: 'full', page: 1, rows: 20 });
  await linha.run('window.PlacarLinhaTable.stop(true)');
  await wait(1500);
  assert.equal((await table(linha)).kind, null);
  assert.equal(await linha.run('window.__done'), 1);
  assert.equal(await linha.run("document.querySelectorAll('.linha-table .lt-box').length"), 0);

  // Saindo, a tabela ainda ocupa o lugar: nada entra por cima até ela sumir.
  await linha.run(start('mini', '[rows.slice(0, 5)]', { seconds: 30, fixed: true }));
  await wait(1500);
  await linha.run('window.PlacarLinhaTable.stop(true)');
  assert.equal(await linha.run('window.PlacarLinhaTable.covering()'), true, 'cobre enquanto sai');
  await wait(1500);
  assert.equal(await linha.run('window.PlacarLinhaTable.covering()'), false);

  // A mini espera a faixa que já está no ar.
  await linha.run(play('card', { side: 'home', type: 'yellow', name: 'Gerson' }));
  await wait(600);
  await linha.run(start('mini', '[rows.slice(0, 5)]', { seconds: 2 }));
  await wait(800);
  assert.equal((await table(linha)).kind, null, 'a mini espera a faixa');
  await wait(6000);
  assert.equal((await table(linha)).kind, 'mini');
  linha.ws.close();
});
