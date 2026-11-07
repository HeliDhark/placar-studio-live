'use strict';

// Estatísticas do intervalo no Modelo Geométrico (bloco D, variação 4): regras e tela pelo painel.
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
const port = 64800 + Math.floor(Math.random() * 200);
const debugPort = port + 300;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-halfstats-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-halfstats-perfil-'));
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

const vm = require('node:vm');

function rules() {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl, document: undefined });
  for (const file of ['public/js/common.js', 'public/js/overlay-linha.js', 'public/js/geo-halfstats.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
  return window;
}

test('regras: até 8 linhas na ordem escolhida, proporção, quem lidera, título automático e cor clara para time preto', () => {
  const window = rules();
  const game = { id: 'g', match: { period: 'HALF_TIME', competition: 'Copa do Brasil', scoreHome: 1, scoreAway: 0 },
    teams: { home: { name: 'Flamengo', abbr: 'FLA', primary: '#c3281e' }, away: { name: 'Palmeiras', abbr: 'PAL', primary: '#006437' } },
    stats: { possession: { home: 58, away: 42 }, shots: { home: 9, away: 4 }, fouls: { home: 6, away: 9 }, corners: { home: 0, away: 0 } } };
  const view = window.PlacarGeoHalfStatsRules.halfStatsView(game, ['shots', 'possession', 'fouls', 'corners', 'nada']);
  assert.equal(view.head, 'INTERVALO · COPA DO BRASIL');
  assert.deepEqual(view.rows.map(row => row.label), ['FINALIZAÇÕES', 'POSSE DE BOLA', 'FALTAS', 'ESCANTEIOS']);
  assert.deepEqual(view.rows.map(row => row.lead), ['home', 'home', 'away', '']);
  assert.ok(Math.abs(view.rows[1].share - 0.58) < 0.001);
  assert.equal(view.rows[3].share, 0.5, 'sem números: meio a meio');
  assert.deepEqual([view.score.home, view.score.away], [1, 0]);
  assert.equal(window.PlacarGeoHalfStatsRules.halfStatsView(game, ['shots'], 'Fim do 1º tempo').head, 'FIM DO 1º TEMPO');
  assert.equal(window.PlacarGeoHalfStatsRules.barColor('#000000'), '#9a9a9a');
  assert.equal(window.PlacarGeoHalfStatsRules.barColor('#c3281e'), '#c3281e');
  // Vitória × Fluminense (caso real): vermelho puro e grená não são escuros; cada um com a própria cor.
  const vf = window.PlacarGeoHalfStatsRules.halfStatsView({ ...game, teams: { home: { primary: '#ff0000', secondary: '#000000' }, away: { primary: '#660000', secondary: '#006633' } } }, ['shots']);
  assert.deepEqual([vf.home.bar, vf.away.bar], ['#ff0000', '#660000']);
  assert.equal(window.PlacarGeoHalfStatsRules.barColor('#1a1a1a'), '#9a9a9a');
  // Os dois escuros: o visitante usa a secundária clara; sem ela (ou escura), branco.
  const dark = (secondary) => ({ ...game, teams: { home: { name: 'Botafogo', primary: '#000000' }, away: { name: 'Corinthians', primary: '#111111', secondary } } });
  const both = window.PlacarGeoHalfStatsRules.halfStatsView(dark('#f2f2f2'), ['shots']);
  assert.deepEqual([both.home.bar, both.away.bar], ['#9a9a9a', '#f2f2f2']);
  assert.equal(window.PlacarGeoHalfStatsRules.halfStatsView(dark('#202020'), ['shots']).away.bar, '#ffffff');
  assert.equal(window.PlacarGeoHalfStatsRules.halfStatsView(dark(''), ['shots']).away.bar, '#ffffff');
  // Só um escuro: ele fica cinza claro e o outro com a própria cor.
  const one = window.PlacarGeoHalfStatsRules.halfStatsView({ ...game, teams: { home: { primary: '#000000' }, away: { primary: '#006437', secondary: '#ffffff' } } }, ['shots']);
  assert.deepEqual([one.home.bar, one.away.bar], ['#9a9a9a', '#006437']);
});

test('Geométrico: estatísticas do intervalo pelo painel (ordem da marcação), placar some e volta ao retirar', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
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
  await call('/api/patch', { visuals, visual: { scoreboardVisible: true }, match: { period: 'HALF_TIME' }, stats: { possession: { home: 61, away: 39 }, shots: { home: 7, away: 3 }, corners: { home: 2, away: 5 } } });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1920,1080', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {}
    await wait(100);
  }
  const client = await connect(page.webSocketDebuggerUrl);
  await client.cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  // Painel: Limpar, marca escanteios e depois posse (essa é a ordem na tela), Fixa, Mostrar.
  await client.cdp('Page.navigate', { url: `${origin}/control.html` });
  await wait(3000);
  await client.run(`(async () => {
    document.querySelector('[data-hs-preset="clear"]').click();
    await new Promise(r => setTimeout(r, 100));
    for (const key of ['corners', 'possession']) { const box = document.querySelector('#halfStatsList [data-hs-key="' + key + '"]'); box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 100)); }
    document.querySelector('#halfStatsFixed').checked = true;
    document.querySelector('#halfStatsShowButton').click();
    return true;
  })()`);
  await wait(800);
  const request = (await call('/api/state')).visual.halfStatsShow;
  assert.deepEqual([request.action, request.keys, request.fixed], ['show', ['corners', 'possession'], true]);
  // Overlay: a tela entra (reaberta com o pedido fixo no ar) e o placar fica escondido.
  await client.cdp('Page.navigate', { url: `${origin}/overlay.html` });
  await wait(3500);
  const look = () => client.run(`(() => ({
    labels: [...document.querySelectorAll('.geo-halfstats-stage .ghs-label')].map(n => n.textContent),
    nums: [...document.querySelectorAll('.geo-halfstats-stage .ghs-num')].map(n => n.textContent),
    behind: [...document.querySelectorAll('.geo-halfstats-stage .ghs-num.is-behind')].map(n => n.textContent),
    head: (document.querySelector('.geo-halfstats-stage .ghs-head') || {}).textContent,
    scene: getComputedStyle(document.querySelector('.geo-scene')).visibility
  }))()`);
  const shown = await look();
  assert.deepEqual(shown.labels, ['ESCANTEIOS', 'POSSE DE BOLA']);
  assert.deepEqual(shown.nums, ['2', '5', '61%', '39%']);
  assert.deepEqual(shown.behind, ['2', '39%']);
  assert.match(shown.head, /^INTERVALO/);
  assert.equal(shown.scene, 'hidden', 'placar escondido durante a tela');
  await call('/api/patch', { visual: { halfStatsShow: { id: Date.now(), action: 'hide' } } });
  await wait(1200);
  const after = await look();
  assert.deepEqual(after.labels, [], 'tela retirada');
  assert.equal(after.scene, 'visible', 'placar de volta');
});

test('faixinha do uniforme no Geométrico: 2 ou 3 cores em partes iguais (a de fora na ponta); sem faixinha, principal + secundária', () => {
  const window = rules();
  const P = window.Placar;
  assert.deepEqual([...P.geoStripColors({ primary: '#660000', stripColors: ['#7a0f2b', '#006633', '#ffffff'] })], ['#7a0f2b', '#006633', '#ffffff']);
  assert.deepEqual([...P.geoStripColors({ primary: '#ff0000', stripColors: ['#ff0000', '#000000'] })], ['#ff0000', '#363636'], 'preto vira cinza escuro');
  assert.deepEqual([...P.geoStripColors({ primary: '#ff0000', secondary: '#1769d2' })], ['#ff0000', '#1769d2'], 'sem faixinha: principal + secundária');
  assert.deepEqual([...P.geoStripColors({ primary: '#ff0000' })], ['#ff0000', '#363636'], 'sem secundária: cinza escuro');
  assert.equal(P.geoStripPaint(['#a00000'], 0, 100), '#a00000');
  assert.equal(P.geoStripPaint(['#111111', '#222222', '#333333'], 0, 50), '#111111 0.00% 16.67%, #222222 16.67% 33.33%, #333333 33.33% 50.00%');
  assert.equal(P.geoStripPaint(['#111111', '#222222'], 50, 100, true), '#222222 50.00% 75.00%, #111111 75.00% 100.00%', 'visitante: a de fora na ponta direita');
});
