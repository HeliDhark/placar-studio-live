'use strict';

// Cena live no navegador: Montar cena live no painel; no placar, campo ao vivo 16:9, QR gerado e alerta de doação.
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
const port = 62600 + Math.floor(Math.random() * 200);
const debugPort = port + 300;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-live-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-live-perfil-'));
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
    cdp,
    run: async expression => {
      const reply = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception ? reply.exceptionDetails.exception.description : reply.exceptionDetails.text);
      return reply.result.value;
    }
  };
};

test('Cena live: montar pelo painel; campo 16:9 com o rastreador do jogo, QR e alerta', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {}
    await wait(100);
  }
  const post = (pathname, body) => fetch(`${origin}${pathname}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  await post('/api/patch', { sofascore: { url: 'https://www.sofascore.com/pt/football/match/sassuolo-fiorentina/TdbsTfb#id:16285070' } });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1920,1080', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {}
    await wait(100);
  }
  const client = await connect(page.webSocketDebuggerUrl);
  await client.cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await client.cdp('Page.navigate', { url: `${origin}/control.html` });
  await wait(2500);
  const built = await client.run(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const $ = s => document.querySelector(s);
    $('[data-page-target="scenes"]').click();
    $('[data-scene-panel="live"]').click();
    $('#liveSceneBuild').click();
    await wait(800);
    const link = document.querySelector('[data-live-field="qr.link"]');
    link.value = 'https://livepix.gg/samengo'; link.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(800);
    const s = await (await fetch('/api/state')).json();
    return { tab: $('[data-scene-panel-content="live"]').classList.contains('active'), live: s.visuals.items[0].modules.liveScene, fixed: s.visuals.items[0].modules.fixedLineup };
  })()`);
  assert.equal(built.tab, true);
  assert.deepEqual([built.live.field.enabled, built.live.field.x, built.live.field.y, built.live.field.width], [true, 594, 548, 500]);
  assert.deepEqual([built.live.qr.enabled, built.live.qr.link, built.live.alert.enabled], [true, 'https://livepix.gg/samengo', true]);
  assert.deepEqual([built.live.chat.enabled, built.live.chat.x, built.live.chat.y, built.live.chat.width, built.live.chat.height], [true, 36, 880, 1848, 180]);
  assert.deepEqual([built.fixed.enabled, built.fixed.y, built.fixed.centerScoreboard], [true, -147, true]);

  // Com o anti-serrilhado ligado (ele estica todo canvas para a tela inteira), o QR continua do tamanho certo.
  await post('/api/patch', { settings: { supersampling: true } });
  await client.cdp('Page.navigate', { url: `${origin}/overlay.html` });
  await wait(3000);
  // Antes do início o campo não carrega (aviso no lugar); com o jogo começado, entra do zero.
  const early = await client.run(`({ frame: Boolean(document.querySelector('.lw-field-frame')), note: (document.querySelector('.lw-empty') || {}).textContent })`);
  assert.deepEqual(early, { frame: false, note: 'O campo entra quando o jogo começar' });
  await post('/api/patch', { match: { period: 'FIRST_HALF' } });
  await wait(1500);
  const view = await client.run(`(() => {
    const r = n => { const b = n.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
    const field = document.querySelector('.lw-field');
    const frame = document.querySelector('.lw-field-frame');
    const qr = document.querySelector('.lw-qr-code');
    return { field: field && r(field), body: r(document.querySelector('.lw-field-body')), src: frame && frame.src, frame: frame && [frame.style.width, frame.style.transform], qr: qr && [qr.tagName, r(qr)[2], r(qr)[3], qr.querySelectorAll('path').length], qrBox: r(document.querySelector('.lw-qr')), title: document.querySelector('.lw-qr .lw-bar').textContent, chat: document.querySelector('.lw-chat') && r(document.querySelector('.lw-chat')), chatTitle: document.querySelector('.lw-chat .lw-bar') && document.querySelector('.lw-chat .lw-bar').textContent.trim(), alert: Boolean(document.querySelector('.lw-alert')) };
  })()`);
  assert.deepEqual(view.field, [594, 548, 500, 40 + 281]);
  assert.equal(view.body[3], 281, 'corpo 16:9');
  assert.equal(view.src, 'https://www.sofascore.com/api/v1/event/16285070/live-match-tracker/pt/invert-teams/false');
  assert.deepEqual(view.frame, ['620px', 'scale(0.8065)'], 'o widget roda com 620 px (16:9; abaixo de ~600 não desenha) e a escala leva ao quadro');
  assert.deepEqual(view.qr, ['svg', 192, 192, 1], 'QR em SVG, do tamanho do quadro');
  assert.deepEqual(view.qrBox, [1110, 548, 216, 40 + 216], 'o quadro do QR não cresce');
  assert.match(view.title, /MANDE SEU\s*PIX/);
  assert.deepEqual(view.chat, [36, 880, 1848, 180], 'chat na faixa de baixo');
  assert.equal(view.chatTitle, 'CHAT');
  assert.equal(view.alert, false, 'sem doação, sem alerta');

  await post('/api/livepix/test', {});
  await wait(1500);
  const alert = await client.run(`(() => { const n = document.querySelector('.lw-alert'); return n ? { text: n.textContent, in: n.classList.contains('is-in') } : null; })()`);
  assert.ok(alert && alert.in, 'alerta entrou');
  assert.match(alert.text, /PIX\s*RECEBIDO/);
  assert.match(alert.text, /R\$ 10,00/);
  assert.match(alert.text, /TORCEDOR DE TESTE/);

  // Modelo Geométrico: cena live no visual geométrico (.lw-root.is-geo) com etiquetas brancas e faixa bicolor 50%/50%.
  const st = await (await fetch(`${origin}/api/state`)).json();
  const geoVis = JSON.parse(JSON.stringify(st.visuals));
  geoVis.items[0].modules.scoreboard = { ...geoVis.items[0].modules.scoreboard, template: 'geometrico' };
  await post('/api/patch', { visuals: geoVis });
  await wait(600);
  await post('/api/livepix/test', {});
  await wait(1200);
  const geoLive = await client.run(`(() => {
    const root = document.querySelector('.lw-root');
    const accent = document.querySelector('.lw-field .lw-accent');
    const strip = document.querySelector('.lw-field .lw-strip');
    const amount = document.querySelector('.lw-alert-amount');
    return {
      isGeo: root ? root.classList.contains('is-geo') : false,
      accentBg: accent ? getComputedStyle(accent).backgroundColor : '',
      accentColor: accent ? getComputedStyle(accent).color : '',
      stripBorder: strip ? getComputedStyle(strip).borderTopWidth : '',
      stripBg: strip ? strip.style.backgroundImage : '',
      amountBg: amount ? getComputedStyle(amount).backgroundColor : ''
    };
  })()`);
  assert.equal(geoLive.isGeo, true, 'lw-root ganha a classe is-geo no Modelo Geométrico');
  assert.equal(geoLive.accentBg, 'rgb(255, 255, 255)', 'etiqueta AO VIVO branca no Geométrico');
  assert.equal(geoLive.accentColor, 'rgb(17, 17, 17)', 'texto escuro na etiqueta branca');
  assert.equal(geoLive.stripBorder, '2px', 'linha branca de 2px na faixa da cena live geométrica');
  assert.match(geoLive.stripBg, /50%/, 'faixa metade casa e metade visitante');
  assert.equal(geoLive.amountBg, 'rgb(255, 255, 255)', 'valor do PIX em caixa branca no Geométrico');
});
