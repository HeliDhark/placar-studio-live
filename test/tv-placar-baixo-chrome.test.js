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
const port = 57900 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tv-baixo-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tv-baixo-perfil-'));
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
      ? { ...scene, modules: { ...scene.modules, scoreboard: { ...scene.modules.scoreboard, template: 'tv', gameId: 'game_1' } } }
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
  await client.cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await client.cdp('Page.navigate', { url: `${origin}/overlay.html?visual=visual_1` });
  await wait(3000);
  return client;
}


let pageOnce = null;
const sample = (period = 'HALF_TIME') => ({
  id: 'game_1',
  match: { period, competition: 'Copa do Brasil', round: 'Semifinal', scoreHome: 1, scoreAway: 0 },
  teams: { home: { name: 'Palmeiras', abbr: 'PAL', primary: '#339966', crest: '' }, away: { name: 'Vasco da Gama', abbr: 'VAS', primary: '#ffffff', crest: '' } }
});

test('Modelo TV no Chrome: placar embaixo (medidas, textos, entrada)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const rect = selector => client.run(`(() => { const n = document.querySelector('${selector}'); if (!n) return null; const r = n.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
  const texts = selector => client.run(`[...document.querySelectorAll('${selector}')].map(n => n.textContent)`);
  const settled = () => client.run("[...document.querySelectorAll('.tvl-box *')].filter(n => (n.style.transform && !n.classList.contains('tvl-name')) || n.style.clipPath).map(n => n.className)");
  await client.run(`(() => { window.PlacarTvLowScore.start(${JSON.stringify(sample())}, { fixed: true, instant: true }); return true; })()`);
  assert.deepEqual(await rect('.tvl-team.is-home'), { x: 560, y: 958, w: 400, h: 60 });
  assert.deepEqual(await rect('.tvl-team.is-away'), { x: 960, y: 958, w: 400, h: 60 });
  assert.deepEqual(await rect('.tvl-sep'), { x: 958, y: 958, w: 4, h: 60 });
  const comp = await rect('.tvl-comp');
  assert.deepEqual([comp.y, comp.h], [914, 40]);
  assert.ok(Math.abs(comp.x + comp.w / 2 - 960) <= 1, 'competição centrada em cima');
  assert.deepEqual([(await rect('.tvl-crest.is-home')).x, (await rect('.tvl-crest.is-away')).x], [520, 1316]);
  assert.deepEqual(await texts('.tvl-comp'), ['COPA DO BRASIL · SEMIFINAL · INTERVALO']);
  assert.deepEqual(await texts('.tvl-name'), ['PALMEIRAS', 'VASCO DA GAMA']);
  assert.deepEqual(await texts('.tvl-score'), ['1', '0']);
  assert.deepEqual(await texts('.tvl-crest.is-fallback'), ['PAL', 'VAS'], 'sem escudo: a sigla');
  // Nomes centralizados na área livre entre escudo e placar.
  const gaps = await client.run("(() => { const r = s => document.querySelector(s).getBoundingClientRect(); const names = document.querySelectorAll('.tvl-name'); return { homeLeft: Math.round(names[0].getBoundingClientRect().left - r('.tvl-crest.is-home').right), homeRight: Math.round(r('.tvl-score.is-home').left - names[0].getBoundingClientRect().right), awayLeft: Math.round(names[1].getBoundingClientRect().left - r('.tvl-score.is-away').right), awayRight: Math.round(r('.tvl-crest.is-away').left - names[1].getBoundingClientRect().right) }; })()");
  assert.ok(Math.abs(gaps.homeLeft - gaps.homeRight) <= 2, `Mandante centralizado entre escudo e placar (${JSON.stringify(gaps)})`);
  assert.ok(Math.abs(gaps.awayLeft - gaps.awayRight) <= 2, `Visitante centralizado entre placar e escudo (${JSON.stringify(gaps)})`);

  // Centralização vertical (eixo Y) do placar: caixa de 60 px com display flex alinhado ao centro.
  const scoreMetrics = await client.run("(() => { const s = document.querySelector('.tvl-score.is-home'); const cs = window.getComputedStyle(s); const r = s.getBoundingClientRect(); return { y: Math.round(r.top), h: Math.round(r.height), display: cs.display, alignItems: cs.alignItems, justifyContent: cs.justifyContent }; })()");
  assert.deepEqual(scoreMetrics, { y: 958, h: 60, display: 'flex', alignItems: 'center', justifyContent: 'center' });

  assert.deepEqual(await settled(), [], 'fim da entrada sem recorte nem deslocamento');
  // Começo da entrada: escudos juntos no centro, faixas fechadas.
  await client.run('window.PlacarTvLowScore.setProgress(150)');
  const home = await rect('.tvl-crest.is-home');
  assert.ok(home.x > 800, `escudo da casa perto do centro (${home.x})`);
  assert.match(await client.run("document.querySelector('.tvl-team.is-home').style.clipPath"), /inset\(0(px)? 0(px)? 0(px)? 100%\)/);
  // Nomes longos encolhem e ficam entre o placar e o escudo (sem invadir o escudo de 1316 px do visitante).
  const long = sample();
  long.teams.home.name = 'Charleston Battery Football Club';
  long.teams.away.name = 'Paris Saint-Germain U19';
  await client.run(`(() => { window.PlacarTvLowScore.start(${JSON.stringify(long)}, { fixed: true, instant: true }); return true; })()`);
  const gap = await client.run("(() => { const r = s => document.querySelector(s).getBoundingClientRect(); const names = document.querySelectorAll('.tvl-name'); return [Math.round(r('.tvl-score.is-home').left - names[0].getBoundingClientRect().right), Math.round(names[1].getBoundingClientRect().left - r('.tvl-score.is-away').right), Math.round(r('.tvl-crest.is-away').left - names[1].getBoundingClientRect().right)]; })()");
  assert.ok(gap[0] >= 0 && gap[1] >= 0, 'nome não invade o placar (' + gap + ')');
  assert.ok(gap[2] >= 10, 'nome do visitante fica antes do escudo, com folga segura (' + gap + ')');
  await client.run('window.PlacarTvLowScore.stop(false)');
  assert.equal(await client.run('window.PlacarTvLowScore.busy()'), false);
});

test('Modelo TV no Chrome: placar embaixo pelo painel, automático no intervalo e placar de cima', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const busy = () => client.run('window.PlacarTvLowScore.busy()');
  const topVisible = () => client.run('window.PlacarModel3.debug().visible');
  const patchGame = async match => {
    const state = await call('/api/state');
    const items = state.games.items.map(item => (item.id === 'game_1' ? { ...item, match: { ...item.match, ...match } } : item));
    return call('/api/patch', { games: { ...state.games, items } });
  };
  await patchGame({ period: 'FIRST_HALF' });
  for (let i = 0; i < 30 && !(await topVisible()); i += 1) await wait(200);
  assert.equal(await topVisible(), true, 'placar de cima no ar: ' + JSON.stringify(await client.run('JSON.stringify([window.PlacarModel3.debug(), window.PlacarTvLowScore.debug(), window.PlacarTvLowScore.busy()])')));
  // Pelo painel, pelo tempo: entra, tira o placar de cima, sai e o de cima volta.
  await call('/api/patch', { visual: { lowScoreShow: { id: Date.now(), action: 'show', seconds: 1, fixed: false } } });
  await wait(900);
  assert.equal(await busy(), true);
  assert.equal(await topVisible(), false, 'placar de cima sai');
  await wait(2500);
  assert.equal(await busy(), false);
  await wait(800);
  assert.equal(await topVisible(), true, 'placar de cima volta');
  // Automático: o jogo chega ao intervalo e ele entra sozinho.
  await patchGame({ period: 'HALF_TIME' });
  await wait(1200);
  assert.equal(await busy(), true, 'entrou no intervalo');
  assert.equal(await client.run("document.querySelector('.tvl-comp') && document.querySelector('.tvl-comp').textContent.endsWith('INTERVALO')"), true);
  await call('/api/patch', { visual: { lowScoreShow: { id: Date.now(), action: 'hide', seconds: 10, fixed: false } } });
  await wait(800);
  assert.equal(await busy(), false, 'Retirar tira');
  // Chave desligada: o fim de jogo não chama.
  await call('/api/patch', { visual: { lowScoreAuto: false } });
  await patchGame({ period: 'FINISHED' });
  await wait(1200);
  assert.equal(await busy(), false, 'automático desligado');
});

test('Modelo TV no Chrome: comprovação visual e medidas do placar embaixo corrigido (Y e visitante)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const artDir = 'C:\\Users\\Hugo\\.gemini\\antigravity\\brain\\3663e90b-aac7-40f7-998a-3d77fb7f4234';

  const testList = [
    {
      file: 'sha-spo-real.png',
      game: {
        id: 'game_1',
        match: { period: 'FINISHED', competition: 'UEFA Champions League', round: '4ª Rodada', scoreHome: 0, scoreAway: 1 },
        teams: {
          home: { name: 'Shakhtar Donetsk', abbr: 'SHA', primary: '#f55000', crest: '' },
          away: { name: 'Sporting CP', abbr: 'SPO', primary: '#005522', crest: '' }
        }
      }
    },
    {
      file: 'vil-psg-real.png',
      game: {
        id: 'game_1',
        match: { period: 'FIRST_HALF', competition: 'UEFA Youth League', round: '4ª Rodada', scoreHome: 2, scoreAway: 0 },
        teams: {
          home: { name: 'Villarreal U19', abbr: 'VIL', primary: '#d4a000', crest: '' },
          away: { name: 'Paris Saint-Germain U19', abbr: 'PSG', primary: '#1a1a1a', crest: '' }
        }
      }
    },
    {
      file: 'pal-san-real.png',
      game: {
        id: 'game_1',
        match: { period: 'HALF_TIME', competition: 'Brasileirão Série A', round: '34ª Rodada', scoreHome: 1, scoreAway: 0 },
        teams: {
          home: { name: 'Palmeiras', abbr: 'PAL', primary: '#006437', crest: '' },
          away: { name: 'Santos', abbr: 'SAN', primary: '#ffffff', crest: '' }
        }
      }
    }
  ];

  for (const item of testList) {
    await client.run(`(() => {
      document.body.style.background = '#0e1117';
      window.PlacarTvLowScore.start(${JSON.stringify(item.game)}, { fixed: true, instant: true });
      return true;
    })()`);
    await wait(300);

    // Validações geométricas críticas
    const data = await client.run(`(() => {
      const r = s => document.querySelector(s).getBoundingClientRect();
      const names = document.querySelectorAll('.tvl-name');
      const scores = document.querySelectorAll('.tvl-score');
      return {
        scoreY: Math.round(scores[0].getBoundingClientRect().top),
        scoreH: Math.round(scores[0].getBoundingClientRect().height),
        homeScoreRight: Math.round(scores[0].getBoundingClientRect().right),
        awayScoreLeft: Math.round(scores[1].getBoundingClientRect().left),
        sepLeft: Math.round(r('.tvl-sep').left),
        name0Left: Math.round(names[0].getBoundingClientRect().left),
        name0Right: Math.round(names[0].getBoundingClientRect().right),
        name1Left: Math.round(names[1].getBoundingClientRect().left),
        name1Right: Math.round(names[1].getBoundingClientRect().right),
        crestHomeRight: Math.round(r('.tvl-crest.is-home').right),
        crestAwayLeft: Math.round(r('.tvl-crest.is-away').left)
      };
    })()`);

    assert.equal(data.scoreY, 958, 'Score no topo 958');
    assert.equal(data.scoreH, 60, 'Score com altura 60');
    assert.ok(data.name1Left >= data.awayScoreLeft + 70, 'Nome do visitante não invade o placar do visitante');
    assert.ok(data.name1Right <= data.crestAwayLeft, 'Nome do visitante não invade o escudo do visitante');

    const shot = await client.cdp('Page.captureScreenshot', {
      format: 'png',
      clip: { x: 450, y: 890, width: 1020, height: 160, scale: 1 }
    });
    fs.writeFileSync(path.join(artDir, item.file), Buffer.from(shot.data, 'base64'));
  }

  await client.run('window.PlacarTvLowScore.stop(false)');
});
