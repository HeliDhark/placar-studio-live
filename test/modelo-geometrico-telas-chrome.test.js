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
const port = 55100 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-telas-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-telas-perfil-'));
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

test('Geométrico no Chrome: Apresentação da Partida (Full Screen, escudos 130px, losango VS, sem cidades)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await openPage();

  // Verifica que módulos globais foram expostos
  assert.equal(await client.run('Boolean(window.PlacarGeoIntro)'), true, 'PlacarGeoIntro exposto no window');
  assert.equal(await client.run('Boolean(window.PlacarGeoTable)'), true, 'PlacarGeoTable exposto no window');

  // Iniciar Apresentação da Partida
  const startIntroExpr = `(() => {
    const game = {
      id: 'game_test',
      teams: {
        home: { name: 'Flamengo', abbr: 'FLA', primary: '#c3281e', secondary: '#000000', crest: '' },
        away: { name: 'Palmeiras', abbr: 'PAL', primary: '#006437', secondary: '#ffffff', crest: '' }
      },
      match: {
        competition: 'Campeonato Brasileiro',
        round: 'Rodada 38',
        stadium: 'Maracanã',
        dateText: 'Domingo, 16:00'
      }
    };
    const snap = window.PlacarGeoIntroRules.geoIntroSnapshot(game);
    window.PlacarGeoIntro.start(snap, { fixed: true, instant: true });
    return true;
  })()`;

  await client.run(startIntroExpr);
  await wait(200);

  // Verificar elemento raiz e dimensões
  assert.equal(await client.run('window.PlacarGeoIntro.busy()'), true, 'PlacarGeoIntro deve estar busy');
  assert.equal(await client.run("Boolean(document.querySelector('.geo-intro-stage'))"), true, 'Stage intro montado');
  assert.equal(await client.run("Boolean(document.querySelector('.geo-intro-card'))"), true, 'Card intro montado');

  // Verificar dimensões dos escudos (130px)
  const crestW = await client.run("document.querySelector('.geo-intro-crest-wrap').offsetWidth");
  const crestH = await client.run("document.querySelector('.geo-intro-crest-wrap').offsetHeight");
  assert.equal(crestW, 130, 'Largura do escudo deve ser 130px');
  assert.equal(crestH, 130, 'Altura do escudo deve ser 130px');

  // Verificar que NÃO há cidades ou estados renderizados
  assert.equal(await client.run("document.querySelectorAll('.geo-intro-state, .geo-intro-city').length"), 0, 'Sem cidades ou estados');

  // Verificar nomes dos times e losango central VS
  assert.equal(await client.run("document.querySelector('.geo-intro-team.home .geo-intro-tname').textContent"), 'FLAMENGO');
  assert.equal(await client.run("document.querySelector('.geo-intro-team.away .geo-intro-tname').textContent"), 'PALMEIRAS');
  assert.equal(await client.run("document.querySelector('.geo-intro-vs-diamond').textContent.trim()"), 'VS');

  // Verificar rodapé
  assert.match(await client.run("document.querySelector('.geo-intro-footer').textContent"), /MARACANÃ/);
  assert.match(await client.run("document.querySelector('.geo-intro-footer').textContent"), /RODADA 38/);

  // Parar apresentação e verificar desmontagem
  await client.run('window.PlacarGeoIntro.stop(false)');
  await wait(100);
  assert.equal(await client.run('window.PlacarGeoIntro.busy()'), false, 'PlacarGeoIntro não deve mais estar busy');
  assert.equal(await client.run("Boolean(document.querySelector('.geo-intro-stage'))"), false, 'Stage intro desmontado');

  // Testar Tabela Completa do Modelo Geométrico
  const startTableExpr = `(() => {
    const raw = {
      competition: 'Campeonato Brasileiro',
      kind: 'full',
      pages: [[
        { position: 1, name: 'Flamengo', abbr: 'FLA', p: 72, j: 38, w: 22, d: 6, l: 10, sg: 34, primary: '#c3281e', teamId: 't1' },
        { position: 2, name: 'Palmeiras', abbr: 'PAL', p: 70, j: 38, w: 21, d: 7, l: 10, sg: 28, primary: '#006437', teamId: 't2' },
        { position: 5, name: 'São Paulo', abbr: 'SAO', p: 60, j: 38, w: 17, d: 9, l: 12, sg: 12, primary: '#ff0000', teamId: 't3' },
        { position: 17, name: 'Corinthians', abbr: 'COR', p: 38, j: 38, w: 9, d: 11, l: 18, sg: -8, primary: '#111111', teamId: 't4' }
      ]],
      zones: [
        { name: 'Libertadores', from: 1, to: 4, color: '#17bc4b' },
        { name: 'Rebaixamento', from: 17, to: 20, color: '#b6001b' }
      ]
    };
    const game = {
      teams: {
        home: { catalogTeamId: 't1' },
        away: { catalogTeamId: 't2' }
      }
    };
    const snap = window.PlacarGeoTableRules.geoTableSnapshot(raw, game);
    window.PlacarGeoTable.start(snap, { fixed: true, instant: true });
    return true;
  })()`;

  await client.run(startTableExpr);
  await wait(200);

  // Verificar estrutura da tabela cheia
  assert.equal(await client.run('window.PlacarGeoTable.busy()'), true, 'PlacarGeoTable deve estar busy');
  assert.equal(await client.run('window.PlacarGeoTable.kind()'), 'full', 'Kind deve ser full');
  assert.equal(await client.run("Boolean(document.querySelector('.geo-table-stage.is-full'))"), true, 'Stage full montado');
  assert.equal(await client.run("document.querySelectorAll('.geo-table-row').length"), 4, '4 linhas renderizadas');

  // Verificar pilar vertical de 7px
  const pillarW = await client.run("document.querySelector('.geo-table-pillar').offsetWidth");
  assert.equal(pillarW, 7, 'Largura do pilar vertical deve ser exatamente 7px');

  // Verificar badges de zona
  assert.equal(await client.run("document.querySelectorAll('.geo-table-row')[0].querySelector('.geo-table-pos').classList.contains('g4')"), true, '1º colocado é G4');
  assert.equal(await client.run("document.querySelectorAll('.geo-table-row')[3].querySelector('.geo-table-pos').classList.contains('z4')"), true, '17º colocado é Z4');

  // Verificar time ativo do jogo (Flamengo tem classe match-active)
  assert.equal(await client.run("document.querySelectorAll('.geo-table-row')[0].classList.contains('match-active')"), true, 'Flamengo tem match-active');

  // Parar tabela cheia
  await client.run('window.PlacarGeoTable.stop(false)');
  await wait(100);
  assert.equal(await client.run('window.PlacarGeoTable.busy()'), false, 'Tabela parada');

  // Testar Mini Tabela
  const startMiniExpr = `(() => {
    const raw = {
      competition: 'Campeonato Brasileiro',
      kind: 'mini',
      pages: [[
        { position: 1, name: 'Flamengo', abbr: 'FLA', p: 72, primary: '#c3281e' },
        { position: 2, name: 'Palmeiras', abbr: 'PAL', p: 70, primary: '#006437' }
      ]],
      zones: []
    };
    const snap = window.PlacarGeoTableRules.geoTableSnapshot(raw, {});
    window.PlacarGeoTable.start(snap, { fixed: true, instant: true });
    return true;
  })()`;

  await client.run(startMiniExpr);
  await wait(200);

  assert.equal(await client.run('window.PlacarGeoTable.kind()'), 'mini', 'Kind deve ser mini');
  assert.equal(await client.run("Boolean(document.querySelector('.geo-table-stage.is-mini'))"), true, 'Stage mini montado');
  const miniCardW = await client.run("document.querySelector('.geo-mini-table').offsetWidth");
  assert.equal(miniCardW, 320, 'Mini tabela deve ter exatamente 320px de largura');

  // Parar mini tabela
  await client.run('window.PlacarGeoTable.stop(false)');
  await wait(100);
  assert.equal(await client.run("Boolean(document.querySelector('.geo-table-stage'))"), false, 'Mini desmontado');

  client.ws.close();
});
