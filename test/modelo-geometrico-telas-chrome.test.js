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

test('Geométrico no Chrome: Apresentação da Partida (Full Screen, modelo trapezoidal, pilares, losango X/logo, sem cidades)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await openPage();

  // Verifica que módulos globais foram expostos
  assert.equal(await client.run('Boolean(window.PlacarGeoIntro)'), true, 'PlacarGeoIntro exposto no window');
  assert.equal(await client.run('Boolean(window.PlacarGeoTable)'), true, 'PlacarGeoTable exposto no window');

  // Iniciar Apresentação da Partida (Modo Padrão: X de versus)
  const startIntroExpr = `(() => {
    const game = {
      id: 'game_test',
      teams: {
        home: { name: 'Flamengo', abbr: 'FLA', primary: '#c3281e', secondary: '#111111', crest: '' },
        away: { name: 'Palmeiras', abbr: 'PAL', primary: '#006437', secondary: '#ffffff', crest: '' }
      },
      match: {
        competition: 'Campeonato Brasileiro',
        competitionLogo: '',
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
  assert.equal(await client.run("Boolean(document.querySelector('.geo-intro-matchup'))"), true, 'Matchup row montado');

  // Verificar dimensões dos escudos (380x370px no canvas 1920x1080)
  const crestW = await client.run("document.querySelector('.geo-intro-crest-wrap').offsetWidth");
  const crestH = await client.run("document.querySelector('.geo-intro-crest-wrap').offsetHeight");
  assert.equal(crestW, 380, 'Largura do escudo deve ser 380px');
  assert.equal(crestH, 370, 'Altura do escudo deve ser 370px');

  // Verificar pilares de listras (15 listras de cada lado = 30 no total)
  assert.equal(await client.run("document.querySelectorAll('.geo-intro-pillar-inner').length"), 2, 'Dois pilares de listras');
  assert.equal(await client.run("document.querySelectorAll('.geo-intro-pillar-stripe').length"), 30, '30 listras no total (15 de cada lado)');

  // Verificar que NÃO há cidades ou estados renderizados
  assert.equal(await client.run("document.querySelectorAll('.geo-intro-state, .geo-intro-city').length"), 0, 'Sem cidades ou estados');

  // Verificar nomes dos times e losango central X
  assert.equal(await client.run("document.querySelector('.geo-intro-team-card.home .geo-intro-tname').textContent"), 'FLAMENGO');
  assert.equal(await client.run("document.querySelector('.geo-intro-team-card.away .geo-intro-tname').textContent"), 'PALMEIRAS');
  assert.equal(await client.run("document.querySelector('.geo-intro-vs-diamond').textContent.trim()"), 'X');

  // Verificar barra superior da competição e rodapé com estádio centralizados
  assert.match(await client.run("document.querySelector('.geo-intro-comp-bar').textContent"), /CAMPEONATO BRASILEIRO/);
  assert.match(await client.run("document.querySelector('.geo-intro-footer').textContent"), /MARACANÃ/);
  assert.equal(await client.run("Boolean(document.querySelector('.geo-intro-stadium-icon'))"), true, 'Ícone do estádio presente');

  const compRect = await client.run("(() => { const r = document.querySelector('.geo-intro-comp-bar').getBoundingClientRect(); return { left: r.left, right: r.right, center: r.left + r.width / 2 }; })()");
  assert.ok(Math.abs(compRect.center - 960) < 10, `Barra da competição deve estar centralizada em 960px (atual: ${compRect.center})`);

  const footerRect = await client.run("(() => { const r = document.querySelector('.geo-intro-footer').getBoundingClientRect(); return { left: r.left, right: r.right, center: r.left + r.width / 2 }; })()");
  assert.ok(Math.abs(footerRect.center - 960) < 10, `Rodapé do estádio deve estar centralizado em 960px (atual: ${footerRect.center})`);

  // Verificar determinismo das 4 fases da animação via PlacarGeoIntro.setProgress(p)
  // Fase 01 (p = 0.22): Cores entraram, base preta ainda recolhida, escudos ocultos
  await client.run('window.PlacarGeoIntro.setProgress(0.22)');
  const phase1State = await client.run("(() => ({ slabClip: document.querySelector('.geo-intro-team-card.home .geo-intro-slab').style.clipPath, crestOp: Number(document.querySelector('.geo-intro-team-card.home .geo-intro-crest-mover').style.opacity), vsOp: Number(document.querySelector('.geo-intro-vs-diamond').style.opacity) }))()");
  assert.match(phase1State.slabClip, /polygon\(14(\.0)?% 0%, 14(\.0)?% 0%, 14(\.0)?% 100%, 14(\.0)?% 100%\)/, 'Na Fase 01 a base preta da casa ainda está recolhida em largura zero');
  assert.equal(phase1State.crestOp, 0, 'Na Fase 01 o escudo ainda está oculto');
  assert.equal(phase1State.vsOp, 0, 'Na Fase 01 o losango X ainda está oculto');

  // Fase 02 (p = 0.39): Base preta formada em retângulo reto (14% a 84%), escudos ainda ocultos
  await client.run('window.PlacarGeoIntro.setProgress(0.39)');
  const phase2State = await client.run("(() => ({ slabClip: document.querySelector('.geo-intro-team-card.home .geo-intro-slab').style.clipPath, crestOp: Number(document.querySelector('.geo-intro-team-card.home .geo-intro-crest-mover').style.opacity) }))()");
  assert.match(phase2State.slabClip, /polygon\(14(\.0)?% 0%, 8[34](\.\d+)?% 0%, 8[34](\.\d+)?% 100%, 14(\.0)?% 100%\)/, 'Na Fase 02 a base preta forma um retângulo reto sobre as listras');
  assert.equal(phase2State.crestOp, 0, 'Na Fase 02 o escudo ainda não subiu');

  // Fase 03 (p = 0.60): Escudos subiram e X girou para 45deg, mas barra ainda reta e textos ocultos
  await client.run('window.PlacarGeoIntro.setProgress(0.60)');
  const phase3State = await client.run("(() => ({ crestOp: Number(document.querySelector('.geo-intro-team-card.home .geo-intro-crest-mover').style.opacity), vsOp: Number(document.querySelector('.geo-intro-vs-diamond').style.opacity), compOp: Number(document.querySelector('.geo-intro-comp-bar').style.opacity) }))()");
  assert.ok(phase3State.crestOp > 0.95, 'Na Fase 03 o escudo já subiu');
  assert.ok(phase3State.vsOp > 0.95, 'Na Fase 03 o losango X já apareceu');
  assert.equal(phase3State.compOp, 0, 'Na Fase 03 o topo da competição ainda não apareceu');

  // Fase 04 (p = 1.0): Barra ajustada em trapézio (11% topo, 84% topo, 96% base, 18% base) e informações visíveis
  await client.run('window.PlacarGeoIntro.setProgress(1.0)');
  const phase4State = await client.run("(() => ({ slabClip: document.querySelector('.geo-intro-team-card.home .geo-intro-slab').style.clipPath, compOp: Number(document.querySelector('.geo-intro-comp-bar').style.opacity), footerOp: Number(document.querySelector('.geo-intro-stadium-center').style.opacity) }))()");
  assert.match(phase4State.slabClip, /polygon\(11(\.0)?% 0%, 84(\.0)?% 0%, 96(\.0)?% 100%, 18(\.0)?% 100%\)/, 'Na Fase 04 a base preta está ajustada em trapézio');
  assert.equal(phase4State.compOp, 1, 'Na Fase 04 o topo da competição está 100% visível');
  assert.equal(phase4State.footerOp, 1, 'Na Fase 04 o rodapé do estádio está 100% visível');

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
