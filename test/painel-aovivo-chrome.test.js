'use strict';

// Ao vivo no computador e no celular: gol, cartão e substituição à vista sem rolar, prévia 16:9, abas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const WebSocket = require('ws');

const browsers = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'];
const browserPath = browsers.find(item => fs.existsSync(item));
const port = 57100 + Math.floor(Math.random() * 400);
const debugPort = port + 500;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-aovivo-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-aovivo-perfil-'));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const call = async (pathname, body) => (await fetch(`${origin}${pathname}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
let server;
let browser;
let page;
const killTree = child => {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
  else child.kill();
};
test.after(() => { if (page) page.ws.close(); killTree(browser); killTree(server); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {} });

const connect = async url => {
  const ws = new WebSocket(url);
  await new Promise(resolve => ws.once('open', resolve));
  let id = 0;
  const pending = new Map();
  ws.on('message', message => { const data = JSON.parse(message); if (pending.has(data.id)) { pending.get(data.id)(data.result); pending.delete(data.id); } });
  const cdp = (method, params = {}) => new Promise(resolve => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  return { ws, cdp, run: async expression => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value };
};
const viewport = (width, height) => page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });

// Sobe o servidor de teste (porta própria, dados temporários) e abre o painel a 1600×900.
async function openPanel() {
  if (page) return page;
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) { try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {} await wait(100); }
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  let target = null;
  for (let attempt = 0; attempt < 60 && !target; attempt += 1) { try { target = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {} await wait(100); }
  page = await connect(target.webSocketDebuggerUrl);
  await viewport(1600, 900);
  await page.cdp('Page.navigate', { url: `${origin}/control.html` });
  await wait(3000);
  return page;
}
const rect = selector => page.run(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; })()`);
const visible = selector => page.run(`(() => { const el = document.querySelector('${selector}'); return Boolean(el && el.offsetParent !== null && el.getBoundingClientRect().height > 0); })()`);
const goLive = async () => { await page.run(`document.querySelector('[data-page-target="live"]').click(); window.scrollTo(0, 0)`); await wait(500); };
const noSideScroll = () => page.run('document.documentElement.scrollWidth <= innerWidth');

test('computador: gol, cartão e substituição à vista sem rolar', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  await openPanel();
  for (const [width, height] of [[1600, 900], [1366, 768]]) {
    await viewport(width, height);
    await goLive();
    const inner = await page.run('innerHeight');
    const boxes = [];
    for (const selector of ['#scorerRow', '#cardRow', '#subRow', '#clockStart']) {
      const box = await rect(selector);
      assert.ok(box.top >= 0 && box.bottom <= inner, `${selector} à vista em ${width}×${height} (${box.top}–${box.bottom} de ${inner})`);
      boxes.push(box);
    }
    assert.ok(Math.abs(boxes[0].top - boxes[1].top) <= 2 && Math.abs(boxes[1].top - boxes[2].top) <= 2, 'três blocos na mesma linha');
    assert.ok(boxes[0].left < boxes[1].left && boxes[1].left < boxes[2].left, 'gol, cartão, substituição da esquerda para a direita');
    assert.ok(await noSideScroll(), `sem rolagem horizontal em ${width}`);
    // Trilha de gol compacta: a barra de abas do Ao vivo continua à vista.
    const tabbar = await rect('.live-tabbar');
    if (height === 900) {
      assert.ok(tabbar.top < inner, `barra de abas começa à vista em ${width}×${height} (topo ${tabbar.top} de ${inner})`);
      assert.ok(tabbar.bottom <= inner, `barra de abas inteira à vista em ${width}×${height} (base ${tabbar.bottom} de ${inner})`);
    }
    // Par da substituição: Sai em cima, Entra embaixo, tudo dentro do bloco.
    const pair = await page.run(`(() => { const row = document.querySelector('#subRow').getBoundingClientRect(); const s = [...document.querySelectorAll('#subPairs .sub-pair select')].map(el => el.getBoundingClientRect()); return { inside: s.every(r => r.right <= row.right + 0.5), stacked: s.length >= 2 && s[1].top > s[0].bottom - 1 }; })()`);
    assert.ok(pair.inside && pair.stacked, `par da substituição em ${width}: ${JSON.stringify(pair)}`);
  }
});

test('prévia 16:9 e acréscimo ao lado', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  await openPanel();
  await viewport(1600, 900);
  await goLive();
  const preview = await rect('.live-overlay-preview');
  assert.ok(Math.abs(preview.width / preview.height - 16 / 9) <= 0.02, `prévia ${preview.width}×${preview.height}`);
  const board = await rect('.live-board');
  for (const selector of ['#liveAddedInput', '#nameRevealShow']) {
    assert.ok(await page.run(`Boolean(document.querySelector('${selector}').closest('.live-side-card'))`), `${selector} no cartão lateral`);
    assert.ok((await rect(selector)).left > board.right, `${selector} à direita do placar`);
  }
});

test('✎ define o tempo no computador', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  await openPanel();
  await viewport(1600, 900);
  await goLive();
  assert.ok(await visible('#clockSetPrompt'), '✎ visível');
  assert.equal(await visible('.clock-row.set'), false, 'campo de tempo escondido');
});

test('celular continua com acréscimo e nome no placar na aba Placar', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  await openPanel();
  await viewport(390, 844);
  await goLive();
  await page.run(`document.querySelector('#liveMobileTabs [data-live-tab="score"]').click()`);
  await wait(300);
  assert.ok(await visible('#liveAddedInput'), 'acréscimo');
  assert.ok(await visible('#nameRevealShow'), 'nome no placar');
  assert.ok(await noSideScroll());
  const lefts = [];
  for (const selector of ['#scorerRow', '#cardRow', '#subRow']) lefts.push((await rect(selector)).left);
  assert.ok(Math.abs(lefts[0] - lefts[1]) <= 2 && Math.abs(lefts[1] - lefts[2]) <= 2, `celular em uma coluna (${lefts})`);
  await viewport(1600, 900);
});

test('notebook: 1000 px sem rolagem horizontal', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  await openPanel();
  await viewport(1000, 700);
  await goLive();
  const lefts = [];
  for (const selector of ['#scorerRow', '#cardRow', '#subRow']) lefts.push((await rect(selector)).left);
  assert.ok(Math.abs(lefts[0] - lefts[1]) <= 2 && Math.abs(lefts[1] - lefts[2]) <= 2, `uma coluna (${lefts})`);
  assert.ok(await noSideScroll());
  await viewport(1600, 900);
});

const shownSections = () => page.run(`[...document.querySelectorAll('.live-bottom > [data-live-art]')].filter(el => el.offsetParent !== null).map(el => el.dataset.liveArt)`);

test('abas: uma por vez, lembrada depois de recarregar', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  await openPanel();
  await viewport(1600, 900);
  await page.run(`(() => { try { localStorage.removeItem('placar.liveTabs'); } catch {} })()`);
  await page.cdp('Page.reload');
  await wait(3000);
  await goLive();
  assert.deepEqual(await shownSections(), ['lineup'], 'começa na Escalação');
  await page.run(`(() => { document.querySelector('[data-live-tabset="lances"]').click(); document.querySelector('.art-pick[data-live-art="var"]').click(); })()`);
  await wait(200);
  assert.deepEqual(await shownSections(), ['var']);
  assert.ok(await page.run(`document.querySelector('.art-pick[data-live-art="var"]').classList.contains('active')`));
  await page.cdp('Page.reload');
  await wait(3000);
  await goLive();
  assert.deepEqual(await shownSections(), ['var'], 'lembrou a aba');
});

test('abrir pênaltis seleciona a aba Pênaltis', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  await openPanel();
  await viewport(1600, 900);
  await goLive();
  await page.run(`document.querySelector('[data-live-tabset="times"]').click()`);
  await page.run(`(() => { const panel = document.querySelector('#livePenaltyPanel'); panel.open = true; panel.dispatchEvent(new Event('toggle')); })()`);
  await wait(300);
  assert.deepEqual(await shownSections(), ['penalties']);
  await page.run(`(() => { const panel = document.querySelector('#livePenaltyPanel'); panel.open = false; })()`);
});

test('celular: VAR na aba Placar, abas do computador escondidas', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  await openPanel();
  await viewport(390, 844);
  await goLive();
  await page.run(`document.querySelector('#liveMobileTabs [data-live-tab="score"]').click()`);
  await wait(200);
  assert.equal(await visible('.live-tabbar'), false, 'barra de abas escondida na aba Placar');
  await page.run(`document.querySelector('#liveMobileTabs [data-live-tab="score"]').click()`);
  await wait(300);
  assert.ok(await visible('.live-var-card'), 'VAR na aba Placar');
  assert.equal(await visible('.live-lineup-card'), false);
  await page.run(`document.querySelector('#liveMobileTabs [data-live-tab="lineup"]').click()`);
  await page.run(`window.PlacarLiveTabs.open('lineup')`);
  await wait(300);
  assert.ok(await visible('.live-lineup-card'), 'escalação na aba Artes');
  assert.ok(await visible('.live-tabbar'), 'as 7 abas na aba Artes');
  assert.equal(await visible('.live-var-card'), false);
  await viewport(1600, 900);
});

test('770 px: abas funcionam (sem faixa morta entre celular e computador)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  await openPanel();
  await viewport(770, 800);
  await goLive();
  if (await visible('.live-tabbar')) {
    await page.run(`document.querySelector('[data-live-tabset="times"]').click()`);
    await wait(200);
    assert.deepEqual(await shownSections(), ['lineup'], 'barra visível precisa esconder os outros cartões');
  } else {
    assert.ok(await visible('#liveMobileTabs'), 'sem barra de abas, as abas do celular precisam aparecer');
  }
  await viewport(1600, 900);
});
