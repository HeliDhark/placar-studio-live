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
const port = 56300 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-escalacao-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-escalacao-perfil-'));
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
      ? { ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, template: 'geometrico', gameId: 'game_1' } } }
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
const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const player = (number, name, position, extra = {}) => ({ number: String(number), name, position, photo: '', captain: false, ...extra });
const homeLineup = () => ({
  formation: '4-4-2', coach: 'Ben Pirmann',
  starters: [
    player(1, 'John Berner', 'GK'), player(42, 'Douglas Martínez', 'DF'), player(16, 'Graham Smith', 'DF'), player(22, 'Joey Akpunonu', 'DF'),
    player(5, 'Sean Suber', 'DF'), player(7, 'Langston Blackstock', 'MF'), player(91, 'Houssou Landru', 'MF'), player(8, 'Emilio Ycaza', 'MF', { captain: true }),
    player(29, 'Jeremy Kelly', 'MF', { photo: PHOTO }), player(90, 'Miguel Berry', 'FW'), player(9, 'Camilo Sánchez', 'FW')
  ],
  bench: [player(12, 'Nathan Dossantos', 'GK'), player(14, 'Leland Archer', 'DF')]
});
const sample = () => ({
  id: 'game_1',
  match: { competition: 'USL Championship' },
  teams: { home: { name: 'Charleston Battery', abbr: 'CHS', primary: '#fddf12', crest: '' }, away: { name: 'Boca', abbr: 'BOC', primary: '#0d47a1' } },
  lineups: { home: homeLineup(), away: { formation: '', starters: [], bench: [] } }
});

test('Geométrico no Chrome: escalação linha por linha e depois o campo', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const rect = selector => client.run(`(() => { const n = document.querySelector('${selector}'); if (!n) return null; const r = n.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
  const rects = selector => client.run(`[...document.querySelectorAll('${selector}')].map(n => { const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })`);
  const texts = selector => client.run(`[...document.querySelectorAll('${selector}')].map(n => n.textContent)`);
  const debug = () => client.run('window.PlacarGeoLineup.debug()');
  const settled = () => client.run("[...document.querySelectorAll('.geo-lineup-screen *')].filter(n => n.style.transform || n.style.clipPath || n.style.opacity === '0').map(n => n.className)");
  const next = async () => { await client.run('window.PlacarGeoLineup.advance()'); await wait(450); await client.run('window.PlacarGeoLineup.setProgress(99999)'); };

  await client.run(`(() => { const R = window.PlacarGeoLineupRules; window.PlacarGeoLineup.start([R.geoLineupSnapshot(${JSON.stringify(sample())}, 'home', [{ id: 2, type: 'card', gameId: 'game_1', data: { side: 'home', type: 'yellow', number: '16' } }])], { auto: false, instant: true }); return true; })()`);
  assert.deepEqual(await debug(), { running: true, index: 0, screen: 'GOLEIRO', team: 'CHS', total: 5, duration: 1800 });
  // Goleiro: um painel centrado, no alto do degrau.
  assert.deepEqual(await rects('.geo-lineup-panel'), [[810, 250, 300, 480]]);
  assert.deepEqual(await texts('.geo-lineup-title'), ['GOLEIRO']);
  assert.deepEqual(await texts('.geo-lineup-mark.is-on'), ['GOL']);
  assert.deepEqual(await texts('.geo-lineup-pos'), ['GOLEIRO']);
  assert.deepEqual(await texts('.geo-lineup-first'), ['JOHN']);
  assert.deepEqual(await texts('.geo-lineup-last'), ['BERNER']);
  assert.equal(await client.run("document.querySelector('.geo-lineup-head').textContent"), 'ESCALAÇÃO·CHARLESTON BATTERY·4-4-2');
  const head = await rect('.geo-lineup-head');
  assert.deepEqual([head.x, head.y, head.h], [120, 78, 52]);
  assert.deepEqual(await settled(), [], 'fim da entrada sem deslocamento nem recorte');
  // O placar some enquanto a escalação está no ar.
  assert.equal(await client.run("getComputedStyle(document.querySelector('.geo-scene')).visibility"), 'hidden');

  // Troca de linha do mesmo time: só os jogadores (e o título que muda) saem; cabeçalho, marcas e escudo ficam parados.
  const steady = () => client.run(`[...document.querySelectorAll('.geo-lineup-head, .geo-lineup-marks, .geo-lineup-crest')].map(n => getComputedStyle(n).opacity + '|' + (n.style.transform || '') + '|' + (n.style.clipPath || '') + '|' + getComputedStyle(n.closest('.geo-lineup-screen')).opacity)`);
  const kept = await steady();
  await client.run('window.PlacarGeoLineup.advance()');
  await wait(120);
  assert.deepEqual(await steady(), kept, 'saindo: cabeçalho, marcas e escudo continuam');
  await wait(330);
  assert.deepEqual(await steady(), kept, 'entrando a defesa: cabeçalho, marcas e escudo não refazem a entrada');
  await client.run('window.PlacarGeoLineup.setProgress(99999)');

  // Defesa: quatro painéis em degrau (4 px entre eles), cartão do jogo no 16.
  assert.equal((await debug()).screen, 'DEFESA');
  assert.deepEqual(await rects('.geo-lineup-panel'), [[354, 250, 300, 480], [658, 310, 300, 480], [962, 250, 300, 480], [1266, 310, 300, 480]]);
  assert.deepEqual(await texts('.geo-lineup-mark.is-on'), ['DEF']);
  assert.deepEqual(await texts('.geo-lineup-pos'), ['DEFENSOR', 'DEFENSOR', 'DEFENSOR', 'DEFENSOR']);
  assert.equal(await client.run("document.querySelectorAll('.geo-lineup-card')[1].querySelectorAll('.geo-lineup-cards i.is-yellow').length"), 1);
  assert.deepEqual((await rects('.geo-lineup-name')).map(item => item[1]), [752, 812, 752, 812], 'nome abaixo da faixa de cada painel');
  assert.deepEqual(await settled(), []);

  // Meio-campo: capitão com "C"; com foto, número pequeno em cima e a foto num quadrado embaixo.
  await next();
  assert.equal((await debug()).screen, 'MEIO-CAMPO');
  assert.equal(await client.run("document.querySelectorAll('.geo-lineup-card')[2].querySelector('.geo-lineup-cap').textContent"), 'C');
  const photoCard = await client.run("(() => { const c = document.querySelectorAll('.geo-lineup-card')[3]; const p = c.querySelector('.geo-lineup-panel').getBoundingClientRect(); const f = c.querySelector('.geo-lineup-photo').getBoundingClientRect(); const n = c.querySelector('.geo-lineup-number'); return { small: n.classList.contains('is-small'), photo: [Math.round(f.width), Math.round(f.height), Math.round(p.bottom - f.bottom)], width: Math.round(p.width) }; })()");
  assert.deepEqual(photoCard, { small: true, photo: [300, 300, 0], width: 300 }, 'foto quadrada no pé do painel');
  assert.deepEqual(await texts('.geo-lineup-number'), ['7', '91', '8', '29']);

  await next();
  assert.equal((await debug()).screen, 'ATAQUE');
  assert.deepEqual(await rects('.geo-lineup-panel'), [[658, 250, 300, 480], [962, 310, 300, 480]]);

  // Campo: painel do time, campo, lista, técnico e reservas nas medidas do conceito.
  await next();
  assert.equal((await debug()).screen, 'CAMPO');
  assert.deepEqual(await rect('.geo-lineup-team'), { x: 120, y: 150, w: 440, h: 700 });
  assert.deepEqual(await rect('.geo-lineup-team-base'), { x: 120, y: 850, w: 440, h: 22 });
  assert.deepEqual(await rect('.geo-lineup-coach'), { x: 120, y: 872, w: 440, h: 96 });
  assert.deepEqual(await rect('.geo-lineup-field'), { x: 600, y: 150, w: 640, h: 818 });
  const rows = await rects('.geo-lineup-row');
  assert.equal(rows.length, 11);
  assert.deepEqual(rows.slice(0, 2), [[1280, 150, 520, 56], [1280, 214, 520, 56]]);
  const squares = await rects('.geo-lineup-token-square');
  assert.equal(squares.length, 11);
  assert.deepEqual(squares[0], [888, 845, 64, 64], 'goleiro embaixo, no meio');
  assert.equal(await client.run("document.querySelector('.geo-lineup-head').textContent"), 'ESCALAÇÃO·USL CHAMPIONSHIP');
  assert.deepEqual(await texts('.geo-lineup-team-formation'), ['4-4-2']);
  assert.deepEqual(await texts('.geo-lineup-coach span'), ['BEN PIRMANN']);
  assert.deepEqual(await texts('.geo-lineup-bench span'), ['NATHAN DOSSANTOS · LELAND ARCHER']);
  assert.equal((await texts('.geo-lineup-row-name'))[7], 'EMILIO YCAZA (C)');
  assert.deepEqual(await settled(), []);

  // Depois do campo, sai.
  await client.run('window.PlacarGeoLineup.advance()');
  await wait(500);
  assert.equal(await client.run('window.PlacarGeoLineup.busy()'), false);
  assert.equal(await client.run("Boolean(document.querySelector('.geo-lineup-stage'))"), false);

  // Sem técnico e sem reservas: as caixas não aparecem.
  const bare = sample();
  bare.lineups.home.coach = '';
  bare.lineups.home.bench = [];
  await client.run(`(() => { const R = window.PlacarGeoLineupRules; window.PlacarGeoLineup.start([R.geoLineupSnapshot(${JSON.stringify(bare)}, 'home', [])], { auto: false, instant: true }); return true; })()`);
  for (let k = 0; k < 4; k += 1) await next();
  assert.equal((await debug()).screen, 'CAMPO');
  assert.equal(await client.run("document.querySelectorAll('.geo-lineup-coach, .geo-lineup-bench').length"), 0);

  // Linha de 5 jogadores: a entrada só acaba depois do último (C e cartões inteiros no fim).
  const five = sample();
  five.lineups.home.formation = '5-3-2';
  five.lineups.home.starters[5].captain = true;
  five.lineups.home.starters[5].position = 'DF';
  await client.run(`(() => { const R = window.PlacarGeoLineupRules; window.PlacarGeoLineup.start([R.geoLineupSnapshot(${JSON.stringify(five)}, 'home', [{ id: 2, type: 'card', gameId: 'game_1', data: { side: 'home', type: 'secondYellow', number: '7' } }])], { auto: false, instant: true }); return true; })()`);
  await next();
  assert.equal(await client.run("document.querySelectorAll('.geo-lineup-card').length"), 5);
  await client.run('window.PlacarGeoLineup.setProgress(window.PlacarGeoLineup.debug().duration)');
  assert.deepEqual(await settled(), [], 'linha de 5 inteira no fim da entrada');
  // Faixas do placar ficam escondidas debaixo da escalação.
  assert.equal(await client.run("getComputedStyle(document.getElementById('geoStripsRoot')).visibility"), 'hidden');
  // O fim (onDone) só vem quando a escalação já saiu da página: o placar volta inteiro.
  await client.run("(() => { window.__doneSaw = 'nada'; const R = window.PlacarGeoLineupRules; window.PlacarGeoLineup.start([R.geoLineupSnapshot(" + JSON.stringify(sample()) + ", 'home', [])], { auto: false, instant: true }, () => { window.__doneSaw = Boolean(document.querySelector('.geo-lineup-stage')); }); window.PlacarGeoLineup.stop(true); return true; })()");
  await wait(600);
  assert.equal(await client.run('window.__doneSaw'), false);
  // Time de cor preta: número da lista e marcador aceso em branco.
  const dark = sample();
  dark.teams.home.primary = '#000000';
  await client.run(`(() => { const R = window.PlacarGeoLineupRules; window.PlacarGeoLineup.start([R.geoLineupSnapshot(${JSON.stringify(dark)}, 'home', [])], { auto: false, instant: true }); return true; })()`);
  assert.equal(await client.run("getComputedStyle(document.querySelector('.geo-lineup-mark.is-on')).color"), 'rgb(255, 255, 255)');
  for (let k = 0; k < 4; k += 1) await next();
  assert.equal(await client.run("getComputedStyle(document.querySelector('.geo-lineup-row-number')).color"), 'rgb(255, 255, 255)');

  // A apresentação começando tira a escalação.
  await client.run(`(() => { window.PlacarGeoIntro.start(window.PlacarGeoIntroRules.geoIntroSnapshot(${JSON.stringify(sample())}), { fixed: true, instant: true }); return true; })()`);
  assert.equal(await client.run('window.PlacarGeoLineup.busy()'), false);
  assert.equal(await client.run("Boolean(document.querySelector('.geo-lineup-stage'))"), false);
  await client.run('window.PlacarGeoIntro.stop(false)');
});

test('Geométrico no Chrome: escalação pelo painel (Reproduzir, Avançar, os dois times)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const state = await call('/api/state');
  const games = { ...state.games, items: state.games.items.map(item => (item.id === 'game_1' ? { ...item, lineups: { ...item.lineups, home: homeLineup(), away: homeLineup() } } : item)) };
  await call('/api/patch', { games });
  const scene = mods => {
    const items = state.visuals.items.map((item, index) => (index === 0 ? { ...item, modules: { ...item.modules, scoreboard: { ...item.modules.scoreboard, template: 'geometrico', gameId: 'game_1' }, lineup: { ...item.modules.lineup, gameId: 'game_1', ...mods } } } : item));
    return call('/api/patch', { visuals: { ...state.visuals, items } });
  };
  await scene({ enabled: true, mode: 'both', auto: false, playId: 1, advanceId: 0 });
  await wait(1200);
  const first = await client.run('window.PlacarGeoLineup.debug()');
  assert.deepEqual([first.running, first.screen, first.total], [true, 'GOLEIRO', 10]);
  await scene({ enabled: true, mode: 'both', auto: false, playId: 1, advanceId: 1 });
  await wait(1200);
  assert.equal((await client.run('window.PlacarGeoLineup.debug()')).screen, 'DEFESA');
  // Desligar a escalação na cena tira a tela e o placar volta.
  await scene({ enabled: false, mode: 'both', auto: false, playId: 1, advanceId: 1 });
  await wait(1200);
  assert.equal(await client.run('window.PlacarGeoLineup.busy()'), false);
  assert.equal(await client.run("getComputedStyle(document.querySelector('.geo-scene')).visibility"), 'visible');
});
