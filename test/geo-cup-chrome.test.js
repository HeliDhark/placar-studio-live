'use strict';

// Copa no Modelo Geométrico: confrontos da fase em degrau e chave das quartas pelo botão do painel.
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
const port = 63600 + Math.floor(Math.random() * 200);
const debugPort = port + 300;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geocup-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-geocup-perfil-'));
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

const TEAMS = ['Cruzeiro:CRU:#2f59c4', 'Flamengo:FLA:#e10600', 'Palmeiras:PAL:#0b8a3e', 'Corinthians:COR:#d9d9d9', 'São Paulo:SAO:#e10600', 'Atlético-MG:CAM:#d9d9d9', 'Grêmio:GRE:#2fa0e0', 'Internacional:INT:#e10600']
  .map((item, index) => { const [name, abbr, primary] = item.split(':'); return { id: `t${index}`, name, abbr, primary, crest: '' }; });
const qf = [
  { homeId: 't0', awayId: 't1', leg1: { home: 1, away: 1 }, leg2: { home: 2, away: 1 }, penalties: null, winnerId: '' },
  { homeId: 't2', awayId: 't3', leg1: { home: 2, away: 1 }, leg2: { home: 0, away: 0 }, penalties: null, winnerId: '' },
  { homeId: 't4', awayId: 't5', leg1: { home: 0, away: 0 }, leg2: { home: 1, away: 3 }, penalties: null, winnerId: '' },
  { homeId: 't6', awayId: 't7', leg1: { home: 1, away: 1 }, leg2: { home: 1, away: 1 }, penalties: { home: 4, away: 3 }, winnerId: '' }
];
const COPA = { id: 'copa_geo', name: 'Copa do Brasil', placeId: 'world', teamIds: TEAMS.map(team => team.id), knockout: { enabled: true, startPhase: 'qf', thirdPlace: false, legs: { qf: 2, sf: 1, final: 1 }, ties: { qf } } };

test('Geométrico: copa — confrontos da fase em degrau e chave das quartas', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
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
  visuals.items[0].modules.scoreboard = { ...visuals.items[0].modules.scoreboard, template: 'geometrico', gameId: 'game_1' };
  await call('/api/patch', { visuals, visual: { scoreboardVisible: true }, catalog: { ...state.catalog, teams: [...state.catalog.teams, ...TEAMS], competitions: [...state.catalog.competitions, COPA] } });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1920,1080', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {}
    await wait(100);
  }
  const client = await connect(page.webSocketDebuggerUrl);
  await client.cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await client.cdp('Page.navigate', { url: `${origin}/overlay.html` });
  await wait(4500);

  await call('/api/patch', { visual: { cupShow: { id: Date.now(), action: 'show', competitionId: COPA.id, kind: 'phase', phase: 'qf', tieIds: [], seconds: 30, fixed: false } } });
  await wait(2500);
  const phase = await client.run(`(() => ({
    title: document.querySelector('.gcu-title').textContent, head: document.querySelector('.gcu-head').textContent,
    rows: [...document.querySelectorAll('.ggr-row')].map(n => { const b = n.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; }),
    centers: [...document.querySelectorAll('.ggr-center')].map(n => n.textContent),
    lose: [...document.querySelectorAll('.ggr-row')].map(row => [...row.querySelectorAll('.ggr-side')].map(t => t.classList.contains('is-lose'))),
    notes: [...document.querySelectorAll('.ggr-note')].map(n => n.textContent),
    scene: getComputedStyle(document.querySelector('.geo-scene')).visibility
  }))()`);
  // Mockup aprovado (2026-11-06): lista de jogos, duas colunas de 4 (a da direita um degrau abaixo).
  assert.equal(phase.title, 'CONFRONTOS');
  assert.match(phase.head, /COPA DO BRASIL/);
  assert.deepEqual(phase.rows, [[120, 280, 820, 96], [120, 450, 820, 96], [120, 620, 820, 96], [120, 790, 820, 96]]);
  assert.deepEqual(phase.centers, ['2 × 1', '0 × 0', '1 × 3', '1 × 1'], 'placar do último jogo do confronto');
  assert.deepEqual(phase.lose, [[false, true], [false, true], [true, false], [false, true]], 'quem passou aceso');
  assert.equal(phase.notes[3], 'AGREGADO 2 × 2 · PÊNALTIS 4 × 3');
  assert.equal(phase.scene, 'hidden', 'placar fora durante a copa');

  await call('/api/patch', { visual: { cupShow: { id: Date.now(), action: 'show', competitionId: COPA.id, kind: 'bracket', phase: '', tieIds: [], seconds: 30, fixed: false } } });
  await wait(3000);
  const chave = await client.run(`(() => ({
    title: document.querySelector('.gcu-title').textContent,
    blocks: [...document.querySelectorAll('.gcu-block')].map(b => [...b.querySelectorAll('.gcu-abbr')].map(n => n.textContent).join('/')),
    scores: [...document.querySelectorAll('.gcu-block')][3].querySelector('.gcu-score').textContent,
    wires: document.querySelectorAll('.gcu-wire').length
  }))()`);
  assert.equal(chave.title, 'CHAVE');
  assert.deepEqual(chave.blocks, ['CRU/FLA', 'PAL/COR', 'SAO/CAM', 'GRE/INT', 'CRU/PAL', 'CAM/GRE', 'A DEFINIR/A DEFINIR']);
  assert.equal(chave.scores, '2 (4)', 'agregado e pênaltis');
  assert.equal(chave.wires, 12);

  // Chave grande: desde as oitavas (15 confrontos) e desde os 16 avos (31), espelhada com a final no centro.
  const big = async (startPhase, first) => {
    const fresh = await call('/api/state');
    const many = Array.from({ length: 32 }, (_, index) => ({ id: `b${index}`, name: `Time ${index}`, abbr: `T${String(index).padStart(2, '0')}`, primary: '#444444', crest: '' }));
    const ties = Array.from({ length: first }, (_, index) => ({ homeId: `b${index * 2}`, awayId: `b${index * 2 + 1}`, leg1: { home: 2, away: 1 }, leg2: null, penalties: null, winnerId: '' }));
    const copa = { id: `copa_${startPhase}`, name: 'Copa Grande', placeId: 'world', teamIds: many.map(team => team.id), knockout: { enabled: true, startPhase, thirdPlace: false, legs: { r32: 1, r16: 1, qf: 1, sf: 1, final: 1 }, ties: { [startPhase]: ties } } };
    await call('/api/patch', { catalog: { ...fresh.catalog, teams: [...fresh.catalog.teams.filter(team => !team.id.startsWith('b')), ...many], competitions: [...fresh.catalog.competitions.filter(c => c.id !== copa.id), copa] } });
    await call('/api/patch', { visual: { cupShow: { id: Date.now(), action: 'show', competitionId: copa.id, kind: 'bracket', phase: '', tieIds: [], seconds: 30, fixed: true } } });
    await wait(4500);
    return client.run(`(() => {
      const r = n => { const b = n.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
      return { blocks: [...document.querySelectorAll('.gcu-block')].map(r), labels: [...document.querySelectorAll('.gcu-col')].map(n => n.textContent), first: document.querySelector('.gcu-block .gcu-abbr').textContent };
    })()`);
  };
  for (const [phase, first, total] of [['r16', 8, 15], ['r32', 16, 31]]) {
    const view = await big(phase, first);
    assert.equal(view.blocks.length, total, `${phase}: confrontos`);
    assert.ok(view.blocks.every(([x, y, w, h]) => x >= 0 && y >= 0 && x + w <= 1920 && y + h <= 1080), `${phase}: tudo dentro da tela ${JSON.stringify(view.blocks)}`);
    const firstColumn = view.blocks.filter(([x]) => x === view.blocks[0][0]).sort((a, b) => a[1] - b[1]);
    assert.equal(firstColumn.length, first / 2, `${phase}: metade dos confrontos na primeira coluna da esquerda`);
    assert.ok(firstColumn.every((block, index) => !index || block[1] >= firstColumn[index - 1][1] + firstColumn[index - 1][3] + 4), `${phase}: blocos sem encostar`);
    const right = view.blocks.filter(([x, , w]) => x + w === 1920 - 60);
    assert.equal(right.length, first / 2, `${phase}: a outra metade espelhada à direita`);
    const final = view.blocks[view.blocks.length - 1];
    assert.equal(Math.round(final[0] + final[2] / 2), 960, `${phase}: final no centro`);
    assert.ok(view.labels.includes(phase === 'r32' ? '16 AVOS' : 'OITAVAS') && view.labels.includes('FINAL'));
  }

  // "Começar em" (painel): a copa dos 16 avos mostrada desde as oitavas (15 blocos) e desde as quartas (7).
  for (const [from, total, firstLabel] of [['r16', 15, 'OITAVAS'], ['qf', 7, 'QUARTAS']]) {
    await call('/api/patch', { visual: { cupShow: { id: Date.now(), action: 'show', competitionId: 'copa_r32', kind: 'bracket', phase: '', from, tieIds: [], seconds: 30, fixed: true } } });
    await wait(4500);
    const view = await client.run(`({ blocks: document.querySelectorAll('.gcu-block').length, labels: [...document.querySelectorAll('.gcu-col')].map(n => n.textContent) })`);
    assert.equal(view.blocks, total, `começando em ${from}`);
    assert.ok(view.labels.includes(firstLabel) && !view.labels.includes('16 AVOS'), `${from}: ${view.labels}`);
  }

  // Confrontos dos 16 avos (16 jogos): 2 páginas de 8; o painel troca de página.
  await call('/api/patch', { visual: { cupShow: { id: Date.now(), action: 'show', competitionId: 'copa_r32', kind: 'phase', phase: 'r32', tieIds: [], seconds: 30, fixed: true } } });
  await wait(2500);
  const pageText = () => client.run(`[...document.querySelectorAll('.gcu-page-count')].map(n => n.textContent).pop() || ''`);
  assert.equal(await pageText(), 'PÁGINA 1 DE 2');
  await call('/api/patch', { visual: { pageStep: { id: Date.now(), step: 1 } } });
  await wait(1200);
  assert.equal(await pageText(), 'PÁGINA 2 DE 2');

  await call('/api/patch', { visual: { cupShow: { id: Date.now(), action: 'hide' } } });
  await wait(1200);
  const after = await client.run(`({ stage: document.querySelectorAll('.geo-cup-stage').length, scene: getComputedStyle(document.querySelector('.geo-scene')).visibility })`);
  assert.deepEqual(after, { stage: 0, scene: 'visible' });
});
