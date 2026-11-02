'use strict';

// GC de entrevista e de nome com até 3 pessoas: painel (+ pessoa, posição) e placar (esquerda, centro, direita).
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
const port = 61500 + Math.floor(Math.random() * 200);
const debugPort = port + 300;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-gcs-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-gcs-perfil-'));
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

test('GC com 3 pessoas: painel manda a lista; placar põe esquerda, centro e direita; 1 centralizado', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {}
    await wait(100);
  }
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1920,1080', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {}
    await wait(100);
  }
  const client = await connect(page.webSocketDebuggerUrl);
  await client.cdp('Page.navigate', { url: `${origin}/control.html` });
  await wait(2500);
  const sent = await client.run(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const $ = s => document.querySelector(s);
    const $$ = s => [...document.querySelectorAll(s)];
    const set = (node, value) => { node.value = value; node.dispatchEvent(new Event('input', { bubbles: true })); node.dispatchEvent(new Event('change', { bubbles: true })); };
    set($('#interviewName'), 'Dani Martín');
    set($('#interviewRole'), 'Goleiro');
    $('#interviewAddPerson').click();
    $('#interviewAddPerson').click();
    const out = { disabled: $('#interviewAddPerson').disabled, tags: $$('#interviewExtraPeople .gc-person-tag').map(n => n.textContent) };
    const rows = $$('#interviewExtraPeople .gc-person');
    set(rows[0].querySelector('[data-field="side"]'), 'away');
    set(rows[0].querySelector('[data-field="name"]'), 'Carles Manso');
    set(rows[0].querySelector('[data-field="role"]'), 'Técnico');
    set(rows[1].querySelector('[data-field="name"]'), 'Alvaro Cervera');
    $('#interviewFixed').checked = true;
    $('#interviewShowButton').click();
    await wait(900);
    out.people = (await (await fetch('/api/state')).json()).visual.interviewShow.people.map(p => [p.name, p.side, p.position]);
    return out;
  })()`);
  assert.equal(sent.disabled, true, 'no máximo 3');
  assert.deepEqual(sent.tags, ['Pessoa 2', 'Pessoa 3']);
  assert.deepEqual(sent.people, [['Dani Martín', 'home', 'auto'], ['Carles Manso', 'away', 'auto'], ['Alvaro Cervera', 'home', 'auto']]);

  const measure = `(() => [...document.querySelectorAll('.tvt-group')].map(group => {
    const rects = [...group.children].map(node => node.getBoundingClientRect());
    return { position: group.dataset.position, left: Math.round(Math.min(...rects.map(r => r.left))), right: Math.round(Math.max(...rects.map(r => r.right))) };
  }))()`;
  await client.cdp('Page.navigate', { url: `${origin}/overlay.html` });
  await wait(2500);
  const three = await client.run(measure);
  assert.deepEqual(three.map(item => item.position), ['left', 'center', 'right']);
  assert.ok(Math.abs(three[0].left - 172) <= 2, JSON.stringify(three));
  assert.ok(Math.abs((three[1].left + three[1].right) / 2 - 960) <= 2, JSON.stringify(three));
  assert.ok(Math.abs(three[2].right - (1920 - 172)) <= 2, JSON.stringify(three));
  assert.ok(three[0].right < three[1].left && three[1].right < three[2].left, 'sem sobrepor');

  await fetch(`${origin}/api/patch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { interviewShow: { id: Date.now(), action: 'show', fixed: true, people: [{ name: 'Sosa', role: 'Meia', position: 'center' }] } } }) });
  await wait(1500);
  const one = await client.run(measure);
  assert.equal(one.length, 1);
  assert.ok(Math.abs((one[0].left + one[0].right) / 2 - 960) <= 2, JSON.stringify(one));
});
