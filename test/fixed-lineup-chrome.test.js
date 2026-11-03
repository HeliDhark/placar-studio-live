'use strict';

// Escalação fixa no placar: painéis nas laterais, marca de cartão vinda da central e placar do Modelo TV centralizado.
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
const port = 61800 + Math.floor(Math.random() * 200);
const debugPort = port + 300;
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-fixa-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-fixa-perfil-'));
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

const p = (number, name, position = 'MF') => ({ number, name, position, captain: false, yellowCards: 0, photo: '' });

test('Escalação fixa: painéis, cartão pela central e placar no centro', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { if ((await fetch(`${origin}/api/state`)).ok) break; } catch {}
    await wait(100);
  }
  const post = body => fetch(`${origin}/api/patch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  const state = await (await fetch(`${origin}/api/state`)).json();
  const home = ['Cássio', 'William', 'F. Bruno', 'Villalba', 'Fagner', 'Romero', 'M. Henrique', 'Arroyo', 'Matheus Pereira', 'Gabigol', 'Kayo Jorge'].map((name, index) => p(String(index + 1), name, index ? 'MF' : 'GK'));
  const away = ['Rossi', 'Varela', 'L. Ortiz', 'Danilo', 'A. Lucas', 'Pulgar', 'Paquetá', 'Arrascaeta', 'Samuel Lino', 'Carrascal', 'Pedro'].map((name, index) => p(String(index + 1), name, index ? 'MF' : 'GK'));
  const visuals = JSON.parse(JSON.stringify(state.visuals));
  visuals.items[0].modules.fixedLineup = { enabled: true, sides: 'both', x: 0, y: 0, scale: 1, centerScoreboard: true };
  await post({
    teams: { home: { name: 'Cruzeiro', abbr: 'CRU' }, away: { name: 'Flamengo', abbr: 'FLA' } },
    lineups: { home: { source: 'manual', coach: 'Leonardo Jardim', starters: home, bench: [p('81', 'Otávio')] }, away: { source: 'manual', coach: 'Filipe Luís', starters: away, bench: [] } },
    visuals
  });
  browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1920,1080', 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    try { page = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(item => item.type === 'page'); } catch {}
    await wait(100);
  }
  const client = await connect(page.webSocketDebuggerUrl);
  await client.cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await client.cdp('Page.navigate', { url: `${origin}/overlay.html` });
  await wait(3500);
  const measure = () => client.run(`(() => {
    const r = n => { const b = n.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
    const panels = [...document.querySelectorAll('.flu-panel')];
    const rows = side => [...document.querySelectorAll('.flu-panel.is-' + side + ' .flu-row')];
    const william = rows('home').find(row => row.textContent.includes('WILLIAM'));
    const m3 = document.querySelector('.model3-root');
    return {
      panels: panels.map(r), teams: [...document.querySelectorAll('.flu-team')].map(n => n.textContent),
      homeRows: rows('home').length, awayRows: rows('away').length, gk: rows('home')[0].textContent,
      bench: [...document.querySelectorAll('.flu-panel.is-home .flu-item')].map(n => n.textContent),
      coach: document.querySelector('.flu-panel.is-home .flu-coach').textContent,
      williamYellow: william.querySelectorAll('.flu-yc').length, williamFlash: william.classList.contains('is-flash'),
      m3: m3 ? m3.style.transform : ''
    };
  })()`);
  const first = await measure();
  assert.deepEqual(first.panels, [[36, 205, 416, 800], [1468, 205, 416, 800]]);
  assert.deepEqual(first.teams, ['CRUZEIRO', 'FLAMENGO']);
  assert.equal(first.homeRows, 11);
  assert.equal(first.awayRows, 11);
  assert.match(first.gk, /1CÁSSIO.*GOL/);
  assert.deepEqual(first.bench, ['81OTÁVIO']);
  assert.equal(first.coach, 'TÉCNICO · LEONARDO JARDIM');
  assert.equal(first.williamYellow, 0);
  assert.match(first.m3, /translate\(642px, 0px\)/, 'placar no centro: 960 - 163 - (318 - 163)');

  await post({ visual: { cardShow: { id: Date.now(), action: 'show', side: 'home', type: 'yellow', number: '2', name: 'William' } } });
  await wait(1500);
  const after = await measure();
  assert.equal(after.williamYellow, 1, 'cartão da central aparece na linha');
  assert.equal(after.williamFlash, true, 'a linha acende');

  // Placar aberto (nome no placar travado): o centro do aberto (x 530) vai para o meio; ao fechar, volta.
  await post({ visual: { scoreboardVisible: true } });
  await wait(3800);
  await post({ visual: { nameReveal: { id: Date.now(), sides: ['home', 'away'], locked: true } } });
  await wait(2800);
  const opened = await client.run(`document.querySelector('.model3-root').style.transform`);
  assert.match(opened, /translate\(430px, 0px\)/, 'aberto no centro: 960 - 163 - (530 - 163)');
  await post({ visual: { nameReveal: { id: Date.now(), sides: [], locked: false } } });
  await wait(9000);
  assert.match(await client.run(`document.querySelector('.model3-root').style.transform`), /translate\(642px, 0px\)/, 'fechado volta ao centro do fechado');

  // Nome grande do time: comprime e para antes do escudo (que entra 58 px no painel).
  await post({ teams: { home: { name: 'Club Atlético Independiente de Avellaneda' }, away: { name: 'Sociedade Esportiva Palmeiras Paulista' } } });
  await wait(1500);
  const names = await client.run(`(() => [...document.querySelectorAll('.flu-panel')].map(panel => {
    const label = panel.querySelector('.flu-team .flu-label').getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    return panel.classList.contains('is-home') ? Math.round(label.right - box.left) : Math.round(box.right - label.left);
  }))()`);
  assert.ok(names.every(width => width <= 22 + 328 + 1), JSON.stringify(names));

  // Dado duplicado (mesmo jogador em campo e em "saíram"): atualizações seguidas não fazem nada piscar.
  const dup = (await (await fetch(`${origin}/api/state`)).json()).lineups.home;
  const pairs = [{ outNumber: '2', outName: 'William', inNumber: '81', inName: 'Otávio', minute: "77'" }];
  await post({ lineups: { home: { ...dup, subbedOff: [{ ...dup.starters[1], yellowCards: 0 }] } }, visual: { subShow: { id: Date.now(), side: 'home', pairs, events: [{ side: 'home', pairs }] } } });
  await wait(3500);
  for (let index = 0; index < 3; index += 1) { await post({ match: { additionalTime: index + 1 } }); await wait(500); }
  const flashing = await client.run(`document.querySelectorAll('.flu-root .is-flash').length`);
  assert.equal(flashing, 0, 'nada piscando');

  const off = JSON.parse(JSON.stringify((await (await fetch(`${origin}/api/state`)).json()).visuals));
  off.items[0].modules.fixedLineup.enabled = false;
  await post({ visuals: off });
  await wait(1500);
  const gone = await client.run(`({ panels: document.querySelectorAll('.flu-panel').length, m3: (document.querySelector('.model3-root') || {}).style.transform })`);
  assert.equal(gone.panels, 0);
  assert.match(gone.m3, /translate\(0px, 0px\)/, 'placar volta para o lugar');

  // Modelo Geométrico: escalação fixa no visual geométrico (.flu-root.is-geo) e placar geométrico centralizado (fechado e aberto).
  const geoVis = JSON.parse(JSON.stringify((await (await fetch(`${origin}/api/state`)).json()).visuals));
  geoVis.items[0].modules.scoreboard = { ...geoVis.items[0].modules.scoreboard, template: 'geometrico', x: 0, y: 0, scale: 1 };
  geoVis.items[0].modules.fixedLineup = { enabled: true, sides: 'both', x: 0, y: 0, scale: 1, centerScoreboard: true };
  await post({ teams: { home: { name: 'Cruzeiro', abbr: 'CRU', primary: '#2f59c4' }, away: { name: 'Flamengo', abbr: 'FLA', primary: '#e10600' } }, visuals: geoVis, visual: { scoreboardVisible: true, nameReveal: { id: Date.now(), sides: [], locked: false } } });
  await wait(3500);
  const geoClosed = await client.run(`(() => {
    const root = document.querySelector('.flu-root');
    const placar = document.querySelector('.geo-placar').getBoundingClientRect();
    const gk = document.querySelector('.flu-gk');
    const title = document.querySelector('.flu-bench-title');
    const strip = document.querySelector('.flu-panel.is-home .flu-strip');
    return {
      isGeo: root ? root.classList.contains('is-geo') : false,
      center: Math.round(placar.left + placar.width / 2),
      gkBg: gk ? getComputedStyle(gk).backgroundColor : '',
      titleBg: title ? getComputedStyle(title).backgroundColor : '',
      stripBorder: strip ? getComputedStyle(strip).borderTopWidth : '',
      stripBg: strip ? strip.style.backgroundImage : ''
    };
  })()`);
  assert.equal(geoClosed.isGeo, true, 'flu-root ganha a classe is-geo no Modelo Geométrico');
  assert.equal(geoClosed.center, 960, 'placar geométrico fechado centralizado em x = 960');
  assert.equal(geoClosed.gkBg, 'rgb(255, 255, 255)', 'etiqueta GOL branca no Geométrico');
  assert.equal(geoClosed.titleBg, 'rgb(255, 255, 255)', 'etiqueta RESERVAS branca no Geométrico');
  assert.equal(geoClosed.stripBorder, '3px', 'linha branca de 3px na faixa do Geométrico');
  assert.match(geoClosed.stripBg, /50%/, 'faixa metade cor do time e metade preta');

  await post({ visual: { nameReveal: { id: Date.now(), sides: ['home', 'away'], locked: true } } });
  await wait(1600);
  const geoOpenedCenter = await client.run(`(() => {
    const sq = document.querySelector('.geo-square').getBoundingClientRect();
    return Math.round(sq.left + sq.width / 2);
  })()`);
  assert.equal(geoOpenedCenter, 960, 'placar geométrico aberto permanece centralizado em x = 960');

  // Painel: Cenas do OBS › Escalação fixa liga, escolhe o lado, desliga a centralização e move os painéis.
  await client.cdp('Page.navigate', { url: `${origin}/control.html` });
  await wait(2500);
  const panel = await client.run(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const $ = s => document.querySelector(s);
    $('[data-page-target="scenes"]').click();
    $('[data-scene-panel="fixed"]').click();
    const fire = (node, type) => node.dispatchEvent(new Event(type, { bubbles: true }));
    $('#visualFixedEnabled').checked = true; fire($('#visualFixedEnabled'), 'change');
    await wait(1000);
    $('#visualFixedSides').value = 'away'; fire($('#visualFixedSides'), 'change');
    await wait(1000);
    $('#visualFixedCenter').checked = false; fire($('#visualFixedCenter'), 'change');
    await wait(1000);
    const y = document.querySelector('[data-fixed-field="y"]'); y.value = '-60'; fire(y, 'input');
    await wait(900);
    const s = await (await fetch('/api/state')).json();
    return { module: s.visuals.items[0].modules.fixedLineup, tabActive: $('[data-scene-panel-content="fixed"]').classList.contains('active') };
  })()`);
  assert.equal(panel.tabActive, true);
  assert.deepEqual([panel.module.enabled, panel.module.sides, panel.module.centerScoreboard, panel.module.y], [true, 'away', false, -60]);
});
