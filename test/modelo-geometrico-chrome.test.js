'use strict';

// Modelo Geométrico no navegador: entrada (contornos dos escudos, quadro, linha, blocos e números, relógio), medidas
// finais iguais à arte, número de dois dígitos cabendo, troca de número e saída.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 54300 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-perfil-'));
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
  const visuals = state.visuals.items.map((scene, index) => index === 0 ? { ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, template: 'tv', gameId: 'game_1' } } } : scene);
  await call('/api/patch', { visuals: { ...state.visuals, items: visuals }, visual: { scoreboardVisible: false } });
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

// O placar é montado direto na página (a ligação com o overlay é outra etapa), com o jogo do estado.
const mount = "(async () => { const st = await (await fetch('/api/state')).json(); window.__game = st.games.items.find(i => i.id === 'game_1'); window.__game.teams.home = { ...window.__game.teams.home, abbr: 'FLA', name: 'Flamengo', primary: '#c3281e', secondary: '#000000', crest: '' }; window.__game.teams.away = { ...window.__game.teams.away, abbr: 'PAL', name: 'Palmeiras', primary: '#006437', secondary: '#ffffff', crest: '' }; window.__game.match = { ...window.__game.match, scoreHome: 2, scoreAway: 1, period: 'FIRST_HALF', clock: { seconds: 21 * 60 + 9, running: false, mode: 'countup', displayMode: 'continuous' } }; window.PlacarGeometrico.mount(document.getElementById('geoRoot')); window.PlacarGeometrico.render(window.PlacarGeometricoRules.geoSnapshot(window.__game), { x: 0, y: 0, scale: 1 }, true); return true; })()";
const rerender = (match, shown = true) => `(() => { window.__game.match = { ...window.__game.match, ...${JSON.stringify(match)} }; window.PlacarGeometrico.render(window.PlacarGeometricoRules.geoSnapshot(window.__game), { x: 0, y: 0, scale: 1 }, ${shown}); return true; })()`;
const box = (linha, selector) => linha.run(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(v => Math.round(v * 10) / 10); })()`);
const near = (actual, expected, label) => actual.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) <= 2, `${label}: ${actual} ≈ ${expected}`));

test('Geométrico: entrada, medidas da arte, dois dígitos, troca de número e saída', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const linha = await open();
  await linha.run(mount);
  await wait(300);
  assert.ok(await linha.run("document.querySelectorAll('.geo-ring').length") >= 6, 'contornos dos dois escudos');
  assert.equal(await linha.run('window.PlacarGeometrico.debug().phase'), 'in');
  // Com o quadro ainda fechado, blocos e relógio esperam escondidos; o número anda dentro da metade dele.
  assert.deepEqual(await linha.run("['.geo-block.home', '.geo-block.away', '.geo-clock'].map(s => getComputedStyle(document.querySelector(s)).opacity)"), ['0', '0', '0']);
  assert.equal(await linha.run("document.querySelector('.geo-dig.home > .geo-dig-track > span') !== null"), true);
  await wait(3300);
  const state = await linha.run('window.PlacarGeometrico.debug()');
  assert.deepEqual([state.shown, state.phase, state.home, state.away], [true, 'idle', 2, 1]);
  near(await box(linha, '.geo-block.home'), [54.13, 52.53, 84.57, 74.4], 'bloco da casa');
  near(await box(linha, '.geo-square'), [138.7, 39.32, 167.6, 100.83], 'quadro');
  near(await box(linha, '.geo-block.away'), [306.3, 52.53, 84.57, 74.4], 'bloco visitante');
  const clock = await box(linha, '.geo-clock');
  near(clock, [138.7, 140.15, 167.6, 31.76], 'relógio do tamanho do quadro');
  // Relógio corrido (90 min): só o tempo; por tempo (45 min): com o período.
  assert.equal(await linha.run("document.querySelector('.geo-clock-text').textContent"), '21:09');
  await linha.run(rerender({ clock: { seconds: 21 * 60 + 9, running: false, mode: 'countup', displayMode: 'period' } }));
  assert.equal(await linha.run("document.querySelector('.geo-clock-text').textContent"), '1T 21:09');
  assert.equal(await linha.run("document.querySelectorAll('.geo-crest-wrap:not([hidden])').length"), 0, 'escudos foram para trás do quadro');
  // Sigla larga (RMA, WWW) diminui para caber no bloco, centrada.
  await linha.run("(() => { window.__game.teams.away = { ...window.__game.teams.away, abbr: 'WMW' }; return true; })()");
  await linha.run(rerender({}));
  const wide3 = await linha.run("(() => { const b = document.querySelector('.geo-block.away').getBoundingClientRect(); const t = document.querySelector('.geo-block.away .geo-abbr').getBoundingClientRect(); return [t.left - b.left, b.right - t.right]; })()");
  assert.ok(wide3[0] >= 3 && wide3[1] >= 3 && Math.abs(wide3[0] - wide3[1]) <= 2, `sigla cabe centrada (${wide3})`);
  await linha.run("(() => { window.__game.teams.away = { ...window.__game.teams.away, abbr: 'PAL' }; return true; })()");
  await linha.run(rerender({}));

  // Dois dígitos cabem na metade do quadro; troca de número.
  await linha.run(rerender({ scoreHome: 10 }));
  await wait(800);
  // Largura do texto (não da caixa do número), dentro da metade do quadro.
  const ten = await linha.run("(() => { const box = document.querySelector('.geo-dig.home').getBoundingClientRect(); const range = document.createRange(); range.selectNodeContents(document.querySelector('.geo-dig.home span:last-child')); const r = range.getBoundingClientRect(); return [r.left - box.left, r.top, r.width, box.right - r.right]; })()");
  assert.ok(ten[0] >= 0 && ten[3] >= 0, `"10" dentro da metade (${ten})`);
  assert.ok(ten[2] <= 83.8, `"10" cabe (${ten[2]})`);
  assert.equal(await linha.run("document.querySelector('.geo-dig.home').textContent"), '10');

  // Acréscimo: pedaço cinza na ponta direita; a caixa não muda e o tempo cabe no branco.
  const fits = "(() => { const t = document.querySelector('.geo-clock-text'); return t.scrollWidth <= t.offsetWidth; })()";
  await linha.run(rerender({ period: 'SECOND_HALF', additionalTime: 3, clock: { seconds: 45 * 60, running: false, mode: 'countup', displayMode: 'period' } }));
  await wait(400);
  near(await box(linha, '.geo-clock'), [138.7, 140.15, 167.6, 31.76], 'caixa igual com acréscimo');
  near(await box(linha, '.geo-clock-added'), [261.95, 140.15, 44.35, 31.76], 'acréscimo por tempo');
  assert.equal(await linha.run("document.querySelector('.geo-clock-added').textContent"), '+3');
  assert.ok(await linha.run(fits), 'tempo cabe no branco');
  await linha.run(rerender({ clock: { seconds: 45 * 60, running: false, mode: 'countup', displayMode: 'continuous' } }));
  near(await box(linha, '.geo-clock-added'), [244.77, 140.15, 61.53, 31.76], 'acréscimo corrido');
  await linha.run(rerender({ period: 'EXTRA_INTERVAL', additionalTime: 0 }));
  assert.ok(await linha.run(fits), 'contexto cabe');
  await wait(500); // o cinza fecha em 0,3 s (acréscimo animado)
  assert.equal(await linha.run("getComputedStyle(document.querySelector('.geo-clock-added')).display"), 'none', 'sem acréscimo, sem cinza');
  await linha.run(rerender({ period: 'SECOND_HALF', additionalTime: 3 }));

  // Aberto (pelo botão): desliza para o centro em 92,8%, nomes completos, escudos nas pontas, faixa do campeonato.
  await linha.run("(() => { window.__game.teams.away = { ...window.__game.teams.away, abbr: 'BOC', name: 'Boca Juniors' }; window.__game.match = { ...window.__game.match, competition: 'Campeonato Brasileiro' }; return true; })()");
  await linha.run(rerender({}));
  const compactClock = await linha.run("document.querySelector('.geo-clock-text').style.fontSize");
  await linha.run('window.PlacarGeometrico.setOpen(true)');
  await wait(300);
  assert.equal(await linha.run('window.PlacarGeometrico.debug().phase'), 'opening');
  await wait(1300);
  assert.deepEqual(await linha.run('[window.PlacarGeometrico.debug().open, window.PlacarGeometrico.debug().phase]'), [true, 'idle']);
  near(await box(linha, '.geo-square'), [453.0, 35.32, 155.53, 93.57], 'quadro aberto');
  near(await box(linha, '.geo-comp'), [290.33, 171.66, 480.9, 29.47], 'faixa do campeonato');
  assert.equal(await linha.run("document.querySelector('.geo-comp').textContent"), 'CAMPEONATO BRASILEIRO');
  const awayBlock = await box(linha, '.geo-block.away');
  const awayName = await box(linha, '.geo-block.away .geo-name');
  assert.ok(awayName[2] <= awayBlock[2] - 24 && awayName[0] >= awayBlock[0], `"BOCA JUNIORS" cabe no bloco (${awayName} em ${awayBlock})`);
  assert.equal(await linha.run("document.querySelector('.geo-block.away .geo-name').textContent"), 'BOCA JUNIORS');
  const homeBlock = await box(linha, '.geo-block.home');
  const homeCrest = await box(linha, '.geo-open-crest.home');
  const awayCrest = await box(linha, '.geo-open-crest.away');
  assert.ok(homeCrest[0] + homeCrest[2] <= homeBlock[0] + 1 && awayCrest[0] >= awayBlock[0] + awayBlock[2] - 1, `escudos fora dos blocos (${homeCrest} / ${awayCrest})`);
  assert.ok(Math.abs(homeBlock[0] - homeCrest[0] - homeCrest[2] / 2 - 63.9 * 0.928) <= 2, 'escudo a 63,9 da ponta');
  // A caixa do relógio não muda de largura no aberto (a escala do aberto não entra na medida).
  await linha.run(rerender({}));
  assert.equal(await linha.run("document.querySelector('.geo-clock-text').style.fontSize"), compactClock, 'relógio igual ao compacto');
  // Nome de competição longo diminui para caber na faixa.
  await linha.run(rerender({ competition: 'Conmebol Libertadores - Oitavas de Final - Jogo de Volta' }));
  assert.ok(await linha.run("(() => { const c = document.querySelector('.geo-comp'); return c.scrollWidth <= c.offsetWidth; })()"), 'competição cabe');
  // Escudo que não carrega: sigla no círculo, como sem escudo.
  await linha.run("(() => { window.__game.teams.home = { ...window.__game.teams.home, crest: '/nao-existe.png' }; return true; })()");
  await linha.run(rerender({}));
  await wait(600);
  assert.deepEqual(await linha.run("(() => { const c = document.querySelector('.geo-open-crest.home'); return [c.classList.contains('is-round'), c.textContent]; })()"), [true, 'FLA'], 'escudo quebrado vira sigla');
  await linha.run('window.PlacarGeometrico.setOpen(false)');
  await wait(1600);
  assert.deepEqual(await linha.run('[window.PlacarGeometrico.debug().open, window.PlacarGeometrico.debug().phase]'), [false, 'idle']);
  near(await box(linha, '.geo-square'), [138.7, 39.32, 167.6, 100.83], 'quadro de volta ao canto');
  near(await box(linha, '.geo-block.away'), [306.3, 52.53, 84.57, 74.4], 'bloco visitante de volta');
  assert.equal(await linha.run("getComputedStyle(document.querySelector('.geo-block.away .geo-abbr')).opacity"), '1', 'sigla de volta');
  assert.equal(await linha.run("[...document.querySelectorAll('.geo-open-crest')].filter(n => getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).opacity !== '0').length"), 0, 'escudos para trás do quadro');

  // Retirar com o placar aberto e exibir logo em seguida: volta visível (e abre de novo depois da entrada).
  await linha.run('window.PlacarGeometrico.setOpen(true)');
  await wait(1400);
  await linha.run(rerender({}, false));
  await wait(200);
  await linha.run(rerender({}, true));
  await wait(3200);
  assert.equal(await linha.run("getComputedStyle(document.querySelector('.geo-scene')).opacity"), '1', 'placar visível depois de reentrar');
  await wait(1400);
  assert.deepEqual(await linha.run('[window.PlacarGeometrico.debug().shown, window.PlacarGeometrico.debug().open]'), [true, true]);

  // Saída.
  await linha.run(rerender({}, false));
  await wait(1400);
  assert.deepEqual(await linha.run('[window.PlacarGeometrico.debug().shown, window.PlacarGeometrico.debug().phase]'), [false, 'idle']);
  linha.ws.close();
});
