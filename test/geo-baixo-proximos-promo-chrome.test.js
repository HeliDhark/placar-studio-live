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
const port = 59500 + Math.floor(Math.random() * 350);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-trio-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-trio-perfil-'));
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

const TEAMS = [
  { id: 'team_pal', name: 'Palmeiras', abbr: 'PAL', primary: '#0b8a3e', crest: '', placeId: 'world' },
  { id: 'team_cor', name: 'Corinthians', abbr: 'COR', primary: '#000000', crest: '', placeId: 'world' },
  { id: 'team_sao', name: 'São Paulo', abbr: 'SAO', primary: '#e10600', crest: '', placeId: 'world' },
  { id: 'team_cam', name: 'Atlético-MG', abbr: 'CAM', primary: '#111111', crest: '', placeId: 'world' }
];
const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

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
  const games = state.games.items.map(game =>
    game.id === 'game_1'
      ? {
          ...game,
          match: { ...game.match, period: 'HALF_TIME', competition: 'Copa do Brasil', round: 'Semifinal', scoreHome: 2, scoreAway: 1 },
          teams: {
            home: { ...game.teams.home, name: 'Cruzeiro', abbr: 'CRU', primary: '#2f59c4', crest: '' },
            away: { ...game.teams.away, name: 'Flamengo', abbr: 'FLA', primary: '#e10600', crest: '' }
          }
        }
      : game
  );
  await call('/api/patch', {
    catalog: { ...state.catalog, teams: [...state.catalog.teams, ...TEAMS] },
    games: { ...state.games, items: games },
    visuals: { ...state.visuals, items: visuals },
    visual: { scoreboardVisible: true }
  });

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
  await wait(3200);
  return client;
}

let pageOnce = null;

test('Modelo Geométrico no Chrome: Placar embaixo (Opção 3B em 3 degraus contínuos, nomes longos e placar de cima)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const rect = selector => client.run(`(() => { const n = document.querySelector('${selector}'); if (!n) return null; const r = n.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; })()`);

  // Antes de entrar: placar geométrico de cima visível.
  assert.equal(await client.run('window.PlacarGeometrico.debug().shown'), true);

  await call('/api/patch', { visual: { lowScoreShow: { id: Date.now(), action: 'show', seconds: 10, fixed: true } } });
  await wait(1500);

  assert.equal(await client.run('window.PlacarTvLowScore.busy()'), true);
  assert.equal(await client.run("document.querySelector('.tvl-box').classList.contains('is-geo')"), true);
  // Placar de cima sai enquanto o de baixo está no ar.
  assert.equal(await client.run('window.PlacarGeometrico.debug().shown'), false);

  const home = await rect('.tvl-team.is-home');
  const away = await rect('.tvl-team.is-away');
  const sq = await rect('.tvl-geo-square');
  const comp = await rect('.tvl-comp');
  const moment = await rect('.tvl-moment');

  // 3 degraus contínuos centrados em x = 960, sem fresta vertical entre eles:
  assert.equal(Math.round(sq.x + sq.w / 2), 960);
  assert.equal(Math.round(comp.x + comp.w / 2), 960);
  assert.equal(Math.round(moment.x + moment.w / 2), 960);
  assert.ok(home.w + sq.w + away.w > comp.w && comp.w > moment.w, 'larguras decrescentes em pirâmide (786 > 460 > 168)');
  // Mockup aprovado (2026-11-06): escudo dentro do quadrado preto na ponta de cada bloco (não sai para fora).
  const crestHome = await rect('.tvl-crest.is-home');
  const crestAway = await rect('.tvl-crest.is-away');
  assert.ok(crestHome.x >= home.x && crestHome.x + crestHome.w <= home.x + 85 && crestHome.y >= home.y, `escudo da casa dentro do bloco ${JSON.stringify([crestHome, home])}`);
  assert.ok(crestAway.x + crestAway.w <= away.x + away.w && crestAway.x >= away.x + away.w - 85, 'escudo do visitante dentro do bloco');
  assert.ok(comp.w < home.w + sq.w + away.w - 200, 'faixa da competição só do tamanho do texto');
  assert.ok(Math.abs((home.y + home.h) - comp.y) <= 1, 'degrau 2 (competição) grudado na base dos blocos dos times');
  assert.ok(Math.abs((comp.y + comp.h) - moment.y) <= 1, 'degrau 3 (momento branco) grudado na base da competição');

  assert.deepEqual(await client.run("[...document.querySelectorAll('.tvl-name')].map(n => n.textContent)"), ['CRUZEIRO', 'FLAMENGO']);
  assert.deepEqual(await client.run("[...document.querySelectorAll('.tvl-score')].map(n => n.textContent)"), ['2', '1']);
  assert.match(await client.run("document.querySelector('.tvl-comp').textContent"), /COPA DO BRASIL.*SEMIFINAL/);
  assert.equal(await client.run("document.querySelector('.tvl-moment').textContent"), 'INTERVALO');

  // Nomes longos encolhem e não invadem nem o escudo nem o quadro central.
  await client.run(`window.PlacarTvLowScore.start({
    id: 'game_1',
    match: { period: 'FINISHED', competition: 'UEFA Youth League', round: '4ª Rodada', scoreHome: 2, scoreAway: 0 },
    teams: {
      home: { name: 'Charleston Battery Football Club', abbr: 'CHA', primary: '#f5c400', crest: '' },
      away: { name: 'Paris Saint-Germain U19', abbr: 'PSG', primary: '#1b365d', crest: '' }
    }
  }, { fixed: true, instant: true, geo: true })`);
  const gaps = await client.run("(() => { const r = s => document.querySelector(s).getBoundingClientRect(); const names = document.querySelectorAll('.tvl-name'); return [Math.round(names[0].getBoundingClientRect().left - r('.tvl-crest.is-home').right), Math.round(r('.tvl-geo-square').left - names[0].getBoundingClientRect().right), Math.round(names[1].getBoundingClientRect().left - r('.tvl-geo-square').right), Math.round(r('.tvl-crest.is-away').left - names[1].getBoundingClientRect().right)]; })()");
  assert.ok(gaps.every(g => g >= 8), `nomes longos respeitam escudos e quadro central (${gaps.join(', ')})`);

  // Ao retirar o placar embaixo, o placar geométrico de cima volta.
  await call('/api/patch', { visual: { lowScoreShow: { id: Date.now(), action: 'hide' } } });
  await wait(800);
  assert.equal(await client.run('window.PlacarTvLowScore.busy()'), false);
  assert.equal(await client.run('window.PlacarGeometrico.debug().shown'), true);
});

test('Modelo Geométrico no Chrome: Próximos jogos e Promo em escadinha no canto superior direito', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const rect = selector => client.run(`(() => { const n = document.querySelector('${selector}'); if (!n) return null; const r = n.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; })()`);

  // 1) Próximos jogos pelo painel:
  await call('/api/patch', {
    visual: {
      nextShow: {
        id: Date.now(),
        action: 'show',
        seconds: 10,
        fixed: true,
        title: 'Brasileirão · Série A',
        when: 'Quarta · 21:30',
        games: [{ homeId: 'team_pal', awayId: 'team_cor', when: 'Sábado 16h' }, { homeId: 'team_sao', awayId: 'team_cam' }, { homeId: 'team_cor', awayId: 'team_sao', when: 'Domingo · 18:30' }, { homeId: 'team_cam', awayId: 'team_pal', when: 'Hoje' }]
      }
    }
  });
  await wait(1800);
  assert.equal(await client.run('window.PlacarTvNext.busy()'), true);
  assert.equal(await client.run("document.querySelector('.tvn-box').classList.contains('is-geo')"), true);
  // Escadinha (bloco C, 2026-11-06): título no bloco preto; 4 jogos; hora grande e dia de cada jogo (vazio: o geral).
  assert.equal(await client.run("document.querySelector('.tvn-geo-title').textContent"), 'PRÓXIMOS JOGOS · BRASILEIRÃO · SÉRIE A');
  assert.deepEqual(await client.run("[...document.querySelectorAll('.tvn-geo-abbr')].map(n => n.textContent)"), ['PAL', 'COR', 'SAO', 'CAM', 'COR', 'SAO', 'CAM', 'PAL']);
  assert.deepEqual(await client.run("[...document.querySelectorAll('.tvn-geo-time')].map(n => [n.querySelector('.tvn-geo-hour').textContent, (n.querySelector('.tvn-geo-day') || {}).textContent || ''])"),
    [['16:00', 'SÁBADO'], ['21:30', 'QUARTA'], ['18:30', 'DOMINGO'], ['HOJE', '']]);
  const bands = await client.run("[...document.querySelectorAll('.tvn-geo-band')].map(n => { const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right)]; })");
  assert.deepEqual(bands, [[1536, 75, 1866], [1496, 171, 1826], [1456, 267, 1786], [1416, 363, 1746]], 'cada jogo desce 96 px e anda 40 px para a esquerda');
  const title = await rect('.tvn-geo-title');
  assert.equal(title.x + title.w, 1866, 'título encostado na direita do canto');
  assert.equal(await client.run("document.querySelectorAll('.tvn-geo-vs').length"), 0, 'sem X');
  if (process.env.GEO_SHOTS) {
    await client.run("document.documentElement.style.background = '#2f6b34'");
    const { data } = await client.cdp('Page.captureScreenshot', { format: 'png' });
    require('node:fs').writeFileSync(require('node:path').join(process.env.GEO_SHOTS, 'codigo-c-proximos.png'), Buffer.from(data, 'base64'));
    await client.run("document.documentElement.style.background = ''");
  }

  // 2) Promo pelo painel: entra no mesmo canto e tira os Próximos jogos.
  await call('/api/patch', {
    visual: {
      promoShow: {
        id: Date.now(),
        action: 'show',
        seconds: 10,
        fixed: true,
        logo: LOGO,
        title: 'Copa do Brasil',
        line: 'Domingo · 16:00 · Ao Vivo'
      }
    }
  });
  await wait(1300);
  assert.equal(await client.run('window.PlacarTvNext.busy()'), false, 'Próximos jogos saem quando a Promo entra');
  assert.equal(await client.run('window.PlacarTvPromo.busy()'), true);
  assert.equal(await client.run("document.querySelector('.tvp-box').classList.contains('is-geo')"), true);
  assert.deepEqual(await client.run("[document.querySelector('.tvp-title').textContent, document.querySelector('.tvp-line').textContent]"), ['COPA DO BRASIL', 'DOMINGO · 16:00 · AO VIVO']);
  const logoWrap = await rect('.tvp-logo-wrap');
  const titleRect = await rect('.tvp-title');
  const lineRect = await rect('.tvp-line');
  // Mockup aprovado (2026-11-06): logo no quadrado branco grande no canto; título encostado à esquerda; linha um degrau abaixo.
  assert.deepEqual([logoWrap.x + logoWrap.w, logoWrap.y, logoWrap.w, logoWrap.h], [1866, 39, 190, 190]);
  assert.equal(await client.run("getComputedStyle(document.querySelector('.tvp-logo-wrap')).backgroundColor"), 'rgb(255, 255, 255)');
  assert.equal(titleRect.x + titleRect.w, logoWrap.x, 'bloco do título encostado à esquerda do logo');
  assert.equal(lineRect.x + lineRect.w, logoWrap.x, 'linha também encostada no logo');
  assert.equal(lineRect.y, titleRect.y + titleRect.h, 'linha grudada embaixo do título, em degrau');

  await call('/api/patch', { visual: { promoShow: { id: Date.now(), action: 'hide' } } });
  await wait(600);
  assert.equal(await client.run('window.PlacarTvPromo.busy()'), false);
});
