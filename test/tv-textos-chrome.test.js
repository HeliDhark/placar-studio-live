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
const port = 58500 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tv-textos-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-tv-textos-perfil-'));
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
  await client.cdp('Page.navigate', { url: `${origin}/overlay.html?visual=visual_1` });
  await wait(3000);
  return client;
}


let pageOnce = null;

test('Modelo TV no Chrome: GC de nome e lower third (medidas, textos, entrada)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const rect = selector => client.run(`(() => { const n = document.querySelector('${selector}'); if (!n) return null; const r = n.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
  const texts = selector => client.run(`[...document.querySelectorAll('${selector}')].map(n => n.textContent)`);
  const settled = () => client.run("[...document.querySelectorAll('.tvt-box *')].filter(n => n.style.clipPath || n.style.marginLeft || (n.classList.contains('tvt-block') && n.style.display !== 'none')).map(n => n.className)");
  const start = (kind, request) => client.run(`window.PlacarTvTexts.start(${JSON.stringify(kind)}, ${JSON.stringify(request)}, { fixed: true, instant: true })`);

  // GC de nome: as duas caixas do mesmo tamanho, a partir de x 160.
  assert.equal(await start('name', { name: 'Ana Ribeiro', line: 'Repórter · Allianz Parque' }), true);
  const name = await rect('.tvt-name');
  const line = await rect('.tvt-line');
  assert.deepEqual([name.x, name.y, name.h, line.x, line.y, line.h], [160, 900, 56, 160, 960, 38]);
  assert.equal(name.w, line.w, 'mesma largura');
  assert.ok(name.w >= 420 && name.w <= 1200, `largura ${name.w}`);
  assert.deepEqual(await texts('.tvt-label'), ['ANA RIBEIRO', 'REPÓRTER · ALLIANZ PARQUE']);
  assert.deepEqual(await settled(), []);
  // Começo da entrada: a faixa de baixo já entrando, o nome ainda fechado.
  await client.run('window.PlacarTvTexts.setProgress(150)');
  assert.match(await client.run("document.querySelector('.tvt-name').style.clipPath"), /inset\(0(px)? 100% 0(px)? 0(px)?\)/);
  // Nome muito comprido: a caixa para em 1200 px e o nome comprime.
  await start('name', { name: 'Nome muito comprido de uma pessoa da transmissão com muitos sobrenomes para testar', line: '' });
  assert.equal((await rect('.tvt-name')).w, 1200);
  assert.equal(await client.run("document.querySelector('.tvt-name .tvt-label').getBoundingClientRect().right <= 160 + 1200 - 5"), true);
  assert.equal(await client.run("document.querySelectorAll('.tvt-line').length"), 0, 'sem segunda linha, sem faixa');

  // Lower third: caixa do assunto e faixa do texto lado a lado; o GC sai (um de cada vez).
  await start('text', { topic: 'Copa do Brasil: semifinal', body: 'Palmeiras joga por um empate no jogo de volta; quem vencer enfrenta o vencedor de Corinthians e Cruzeiro na decisão' });
  assert.equal(await client.run("document.querySelectorAll('.tvt-name').length"), 0);
  assert.deepEqual(await rect('.tvt-topic'), { x: 160, y: 940, w: 340, h: 72 });
  assert.deepEqual(await rect('.tvt-body'), { x: 500, y: 940, w: 1260, h: 72 });
  assert.equal(await client.run("(() => { const l = document.querySelector('.tvt-body .tvt-label'); return l.scrollHeight <= parseFloat(l.style.fontSize) * 1.2 * 2 + 2; })()"), true, 'até duas linhas');
  assert.deepEqual(await settled(), []);
  // Sem assunto: o texto começa em x 160.
  await start('text', { topic: '', body: 'Só o texto' });
  assert.deepEqual([(await rect('.tvt-body')).x, await client.run("document.querySelectorAll('.tvt-topic').length")], [160, 0]);
  await client.run('window.PlacarTvTexts.stop(false)');
  assert.equal(await client.run('window.PlacarTvTexts.busy()'), false);
});

test('Modelo TV no Chrome: textos pelo painel (tempo, fixo, um de cada vez, retirar)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const current = () => client.run('window.PlacarTvTexts.current()');
  const send = visual => call('/api/patch', { visual });
  await send({ nameShow: { id: Date.now(), action: 'show', seconds: 1, fixed: false, name: 'Ana Ribeiro', line: 'Repórter' } });
  await wait(900);
  assert.equal(await current(), 'name');
  await wait(1800);
  assert.equal(await current(), null, 'saiu depois do tempo');
  await send({ textShow: { id: Date.now(), action: 'show', seconds: 10, fixed: true, topic: 'Aviso', body: 'Texto de teste' } });
  await wait(900);
  assert.equal(await current(), 'text');
  await send({ nameShow: { id: Date.now(), action: 'show', seconds: 10, fixed: true, name: 'Bia Souza', line: '' } });
  await wait(900);
  assert.equal(await current(), 'name', 'o GC tira o lower third');
  assert.equal(await client.run("document.querySelectorAll('.tvt-box').length"), 1);
  await send({ nameShow: { id: Date.now(), action: 'hide' } });
  await wait(800);
  assert.equal(await client.run('window.PlacarTvTexts.busy()'), false, 'Retirar tira');
});
