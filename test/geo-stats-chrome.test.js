'use strict';

// Estatísticas no Modelo Geométrico no navegador: formato em escadinha (números grudados embaixo dos blocos dos times
// e rótulo embaixo do relógio), atualização ao vivo, troca sem fechar e retirada.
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
const port = 58200 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-stats-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geo-stats-perfil-'));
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
    if (pending.has(data.id)) { pending.get(data.id)(data.result); pending.delete(data.id); }
  });
  const cdp = (method, params = {}) => new Promise(resolve => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  return {
    ws,
    cdp,
    run: async expression => {
      const reply = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception ? reply.exceptionDetails.exception.description : reply.exceptionDetails.text);
      return reply.result.value;
    }
  };
};

const near = (actual, expected, label) => actual.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) <= 2, `${label}: ${actual} ≈ ${expected}`));

test('Geométrico: estatísticas em escadinha (números sob os blocos dos times, título sob o relógio, atualização ao vivo e retirada)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {}
    await wait(100);
  }
  const state = await call('/api/state');
  const visuals = JSON.parse(JSON.stringify(state.visuals));
  visuals.items[0].modules.scoreboard = { ...visuals.items[0].modules.scoreboard, template: 'geometrico', gameId: 'game_1', x: 0, y: 0, scale: 1 };
  await call('/api/patch', {
    teams: {
      home: { name: 'Cruzeiro', abbr: 'CRU', primary: '#1769d2' },
      away: { name: 'Flamengo', abbr: 'FLA', primary: '#e33b2f' }
    },
    stats: {
      possession: { home: 58, away: 42 },
      shotsOnTarget: { home: 9, away: 4 }
    },
    visuals,
    visual: { scoreboardVisible: true }
  });

  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1920,1080', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {}
    await wait(100);
  }
  const geo = await connect(page.webSocketDebuggerUrl);
  await geo.cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await geo.cdp('Page.navigate', { url: `${origin}/overlay.html?visual=visual_1` });
  await wait(3600);

  // Dispara Posse de bola fixa.
  await call('/api/patch', { visual: { statShow: { id: Date.now(), key: 'possession', seconds: 10, fixed: true, active: true } } });
  await wait(1000);

  const info = await geo.run(`(() => {
    const r = sel => { const b = document.querySelector(sel).getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(v => Math.round(v * 10) / 10); };
    return {
      homeBlock: r('.geo-block.home'),
      awayBlock: r('.geo-block.away'),
      clock: r('.geo-clock'),
      statHome: r('.gst-side.home'),
      statAway: r('.gst-side.away'),
      statCenter: r('.gst-center'),
      homeText: document.querySelector('.gst-side.home .gst-val').textContent,
      awayText: document.querySelector('.gst-side.away .gst-val').textContent,
      labelText: document.querySelector('.gst-label').textContent,
      barBg: document.querySelector('.gst-prop-bar').style.backgroundImage
    };
  })()`);

  assert.equal(info.homeText, '58%');
  assert.equal(info.awayText, '42%');
  assert.equal(info.labelText, 'POSSE DE BOLA');
  assert.match(info.barBg, /58%/, 'barra proporcional reflete os 58% da casa');
  // Escadinha: números laterais grudados embaixo dos blocos dos times (39.32 + 87.61 = 126.93)
  near(info.statHome, [54.1, 126.9, 84.6, 56], 'bloco do número da casa grudado embaixo de CRU');
  near(info.statAway, [306.3, 126.9, 84.6, 56], 'bloco do número do visitante grudado embaixo de FLA');
  // Bloco central grudado embaixo do relógio branco (39.32 + 132.59 = 171.91)
  near(info.statCenter, [138.7, 171.9, 167.6, 46], 'bloco central grudado embaixo do relógio branco');
  assert.ok(info.statCenter[1] > info.statHome[1] + 40, 'formato em escadinha: centro fica um degrau abaixo dos números laterais');

  // Atualização ao vivo com a estatística no ar + troca para Finalizações no gol.
  await call('/api/patch', {
    stats: { shotsOnTarget: { home: 11, away: 5 } },
    visual: { statShow: { id: Date.now() + 1, key: 'shotsOnTarget', seconds: 10, fixed: true, active: true } }
  });
  await wait(600);
  const updated = await geo.run(`({
    home: document.querySelector('.gst-side.home .gst-val').textContent,
    away: document.querySelector('.gst-side.away .gst-val').textContent,
    label: document.querySelector('.gst-label').textContent
  })`);
  assert.deepEqual(updated, { home: '11', away: '5', label: 'FINALIZAÇÕES NO GOL' });

  // Retirar pelo painel: sai e esconde.
  await call('/api/patch', { visual: { statShow: { id: Date.now() + 2, key: 'shotsOnTarget', seconds: 10, fixed: false, active: false } } });
  await wait(900);
  const afterHide = await geo.run(`window.PlacarGeoStats.debug()`);
  assert.equal(afterHide.shown, false, 'estatística retirada');

  // Reabrir o OBS: estatística de tempo (não fixa) que ficou marcada como ativa não volta; a fixa volta.
  await call('/api/patch', { visual: { statShow: { id: Date.now() + 3, key: 'possession', seconds: 10, fixed: false, active: true } } });
  await wait(600);
  await geo.cdp('Page.navigate', { url: `${origin}/overlay.html?visual=visual_1` });
  await wait(4000);
  assert.equal((await geo.run(`window.PlacarGeoStats.debug()`)).shown, false, 'não abre com estatística de tempo');
  await call('/api/patch', { visual: { statShow: { id: Date.now() + 4, key: 'possession', seconds: 10, fixed: true, active: true } } });
  await wait(600);
  await geo.cdp('Page.navigate', { url: `${origin}/overlay.html?visual=visual_1` });
  await wait(4000);
  assert.equal((await geo.run(`window.PlacarGeoStats.debug()`)).shown, true, 'a fixa volta ao abrir');
  geo.ws.close();
});
