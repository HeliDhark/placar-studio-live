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

const resultGame = (home, away) => ({
  id: 'game_1',
  match: { scoreHome: home, scoreAway: away },
  teams: { home: { name: 'Palmeiras', abbr: 'PAL', primary: '#1f9d4c', crest: '' }, away: { name: 'Vasco da Gama', abbr: 'VAS', primary: '#111111', crest: '' } }
});

test('Modelo TV no Chrome: lower third de resultado (escudos no fim das barras, distâncias, dois dígitos)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const measure = () => client.run(`(() => {
    const r = n => n.getBoundingClientRect();
    const crests = [...document.querySelectorAll('.tvt-crest.is-result')].map(r);
    const bands = [...document.querySelectorAll('.tvt-band')].map(r);
    const abbr = [...document.querySelectorAll('.tvt-abbr')].map(r);
    const nums = [...document.querySelectorAll('.tvt-num')].map(r);
    const body = document.querySelector('.tvt-body.is-result');
    return {
      crestCenters: crests.map(c => Math.round(c.left + c.width / 2)), bandEnds: [Math.round(bands[0].left), Math.round(bands[1].right)],
      crestMiddle: crests.map(c => Math.round(c.top + c.height / 2)), bandMiddle: Math.round(bands[0].top + bands[0].height / 2),
      bandHeight: Math.round(bands[0].height), crestSize: Math.round(crests[0].width), gapBands: Math.round(bands[1].left - bands[0].right),
      abbrToNum: nums.length ? [Math.round(nums[0].left - abbr[0].right), Math.round(abbr[1].left - nums[1].right)] : null,
      numToGap: nums.length ? [Math.round(bands[0].right - nums[0].right), Math.round(nums[1].left - bands[1].left)] : null,
      bodyGap: body ? Math.round(r(body).left - crests[1].right) : null, text: [...document.querySelectorAll('.tvt-band')].map(n => n.textContent)
    };
  })()`);
  await client.run(`window.PlacarTvTexts.start('result', { mode: 'game', body: 'Palmeiras vence o jogo de ida' }, { game: ${JSON.stringify(resultGame(1, 0))}, fixed: true, instant: true })`);
  const one = await measure();
  assert.deepEqual(one.crestCenters, one.bandEnds, 'centro de cada escudo no fim da sua barra');
  assert.deepEqual(one.crestMiddle, [one.bandMiddle, one.bandMiddle], 'escudos no meio da altura');
  assert.deepEqual([one.bandHeight, one.crestSize, one.gapBands, one.bodyGap], [65, 76, 5, 5]);
  assert.deepEqual(one.abbrToNum, [16, 16]);
  assert.deepEqual(one.numToGap, [13, 13]);
  assert.deepEqual(one.text, ['PAL1', '0VAS']);
  // Dois dígitos: a barra cresce e as distâncias continuam iguais.
  await client.run(`window.PlacarTvTexts.start('result', { mode: 'game', body: 'x' }, { game: ${JSON.stringify(resultGame(10, 12))}, fixed: true, instant: true })`);
  const two = await measure();
  assert.deepEqual(two.crestCenters, two.bandEnds);
  assert.deepEqual([two.abbrToNum, two.numToGap], [[16, 16], [13, 13]]);
  // Outro jogo, com times do Banco e sem placar digitado: só as siglas.
  const catalog = { teams: [{ id: 't1', name: 'China', abbr: 'CHN', primary: '#c8102e', crest: '' }, { id: 't2', name: 'Brasil', abbr: 'BRA', primary: '#009c3b', crest: '' }] };
  await client.run(`window.PlacarTvTexts.start('result', { mode: 'other', homeId: 't1', awayId: 't2', homeScore: '', awayScore: '', body: 'Sem placar' }, { catalog: ${JSON.stringify(catalog)}, fixed: true, instant: true })`);
  const other = await measure();
  assert.deepEqual([other.text, other.abbrToNum], [['CHN', 'BRA'], null]);
  assert.deepEqual(other.crestCenters, other.bandEnds);
  assert.deepEqual(await client.run("[...document.querySelectorAll('.tvt-box *')].filter(n => n.style.clipPath || n.style.transform && !n.classList.contains('tvt-label')).map(n => n.className)"), [], 'fim da entrada sem pendência');
  await client.run('window.PlacarTvTexts.stop(false)');
});

test('Modelo TV no Chrome: GC de entrevista (escudo da altura do bloco, centrado, dentro da caixa)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  await client.run(`window.PlacarTvTexts.start('interview', { side: 'away', name: 'Santiago Sosa', role: 'Meia' }, { game: ${JSON.stringify(resultGame(1, 0))}, fixed: true, instant: true })`);
  const m = await client.run(`(() => {
    const r = s => document.querySelector(s).getBoundingClientRect();
    const crest = r('.tvt-crest.is-interview'), name = r('.tvt-name.is-interview'), role = r('.tvt-line.is-interview');
    const label = document.querySelector('.tvt-name.is-interview .tvt-label').getBoundingClientRect();
    return { crest: [Math.round(crest.left), Math.round(crest.width), Math.round(crest.top + crest.height / 2)], block: [Math.round(name.top), Math.round(role.bottom)], boxLeft: Math.round(name.left), labelAfterCrest: Math.round(label.left - crest.right), texts: [document.querySelector('.tvt-name.is-interview').textContent, document.querySelector('.tvt-line.is-interview').textContent, document.querySelector('.tvt-crest.is-interview').textContent] };
  })()`);
  assert.deepEqual(m.block, [914, 1012], 'bloco termina na mesma linha do lower third');
  assert.equal(m.crest[1], 104);
  assert.equal(m.crest[2], Math.round((914 + 1012) / 2), 'escudo centrado na altura do bloco');
  assert.ok(m.crest[0] < m.boxLeft && m.crest[0] + 104 > m.boxLeft, 'escudo entra na caixa');
  assert.ok(m.labelAfterCrest >= 8, `nome não encosta no escudo (${m.labelAfterCrest})`);
  assert.deepEqual(m.texts, ['SANTIAGO SOSA', 'MEIA', 'VAS'], 'sem escudo: a sigla do time do lado');
  await client.run('window.PlacarTvTexts.stop(false)');
});

test('Modelo TV no Chrome: público no estádio (medidas, número com ponto, contagem na entrada)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const rect = selector => client.run(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })()`);
  assert.equal(await client.run("window.PlacarTvTexts.start('crowd', { title: '', line: '', number: '40570' }, { fixed: true, instant: true })"), true);
  assert.deepEqual(await rect('.tvt-crowd-head'), [160, 924, 430, 44]);
  assert.deepEqual(await rect('.tvt-crowd-band'), [160, 976, 430, 36]);
  assert.deepEqual(await rect('.tvt-crowd-num'), [466, 976, 124, 36]);
  assert.deepEqual(await client.run("['.tvt-crowd-head', '.tvt-crowd-band', '.tvt-crowd-num'].map(s => document.querySelector(s).textContent)"), ['PÚBLICO NO ESTÁDIO', 'PRESENTES', '40.570']);
  await client.run('window.PlacarTvTexts.setProgress(800)');
  const counting = await client.run("document.querySelector('.tvt-crowd-num').textContent");
  assert.ok(counting !== '40.570' && counting !== '0', `contando (${counting})`);
  assert.equal(await client.run("window.PlacarTvTexts.start('crowd', { number: 'abc' }, { fixed: true, instant: true })"), false, 'sem número não entra');
  await client.run('window.PlacarTvTexts.stop(false)');
});

test('Modelo TV no Chrome: próximo jogo no centro (medidas, nomes trocados, as três linhas de baixo)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const catalog = { teams: [{ id: 'm1', name: 'Vasco da Gama', abbr: 'VAS', primary: '#111111', crest: '' }, { id: 'm2', name: 'Palmeiras', abbr: 'PAL', primary: '#1f9d4c', crest: '' }] };
  const start = request => client.run(`window.PlacarTvTexts.start('matchup', ${JSON.stringify(request)}, { catalog: ${JSON.stringify(catalog)}, fixed: true, instant: true })`);
  const rects = selector => client.run(`[...document.querySelectorAll('${selector}')].map(n => { const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })`);
  const texts = selector => client.run(`[...document.querySelectorAll('${selector}')].map(n => n.textContent)`);
  assert.equal(await start({ homeId: 'm1', awayId: 'm2', homeName: 'Vasco', top: 'Copa do Brasil · Semifinal (volta)', bottomMode: 'when', when: 'Próximo domingo · 16:00' }), true);
  assert.deepEqual(await rects('.tvt-mu-band'), [[557, 934, 400, 56], [962, 934, 400, 56]]);
  const crests = await rects('.tvt-crest.is-matchup');
  assert.deepEqual(crests.map(c => c[0] + c[2] / 2), [557, 1362], 'centro do escudo no fim de fora de cada barra');
  assert.deepEqual(await texts('.tvt-mu-band'), ['VASCO', 'PALMEIRAS']);
  assert.deepEqual(await texts('.tvt-mu-box'), ['COPA DO BRASIL · SEMIFINAL (VOLTA)', 'PRÓXIMO DOMINGO · 16:00']);
  const top = (await rects('.tvt-mu-box.is-top'))[0];
  assert.ok(Math.abs(top[0] + top[2] / 2 - 960) <= 1 && top[1] === 890, 'linha de cima centrada');
  await start({ homeId: 'm1', awayId: 'm2', top: '', bottomMode: 'now' });
  assert.deepEqual([await client.run("document.querySelectorAll('.tvt-mu-box.is-top').length"), await texts('.tvt-mu-box.is-now')], [0, ['AGORA']]);
  await start({ homeId: 'm1', awayId: 'm2', bottomMode: 'free', tag: 'Ao vivo', free: 'Depois do GP' });
  assert.deepEqual(await texts('.tvt-mu-tag'), ['AO VIVO']);
  assert.equal(await client.run("document.querySelector('.tvt-mu-box.is-bottom').textContent"), 'AO VIVODEPOIS DO GP');
  assert.equal(await start({ homeId: 'm1', awayId: 'nada' }), false, 'time fora do Banco não entra');
  await client.run('window.PlacarTvTexts.stop(false)');
});

test('Modelo TV no Chrome: enquete (colunas, porcentagens com vírgula, vencedora, com e sem QR)', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  const QR = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const options = [{ label: 'Palmeiras x Atlético-MG', value: '43,16' }, { label: 'Vasco x Atlético-MG', value: '34.15' }, { label: 'Palmeiras x Grêmio', value: '12,86%' }, { label: 'Vasco x Grêmio', value: '9,83' }];
  const start = request => client.run(`window.PlacarTvTexts.start('poll', ${JSON.stringify(request)}, { fixed: true, instant: true })`);
  const rect = selector => client.run(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })()`);
  assert.equal(await start({ question: 'Qual será a final da Copa do Brasil?', options, qr: QR, qrText: 'Vote no site' }), true);
  assert.deepEqual(await rect('.tvt-poll-panel'), [160, 752, 980, 184]);
  assert.deepEqual(await rect('.tvt-poll-question'), [160, 940, 980, 72]);
  assert.deepEqual(await rect('.tvt-poll-qr'), [1144, 752, 260, 260]);
  assert.deepEqual(await client.run("[...document.querySelectorAll('.tvt-poll-pct')].map(n => n.textContent)"), ['43,16%', '34,15%', '12,86%', '9,83%']);
  assert.deepEqual(await client.run("[...document.querySelectorAll('.tvt-poll-pct')].map(n => n.classList.contains('is-win'))"), [true, false, false, false]);
  assert.equal(await client.run("document.querySelector('.tvt-poll-question').textContent"), 'QUAL SERÁ A FINAL DA COPA DO BRASIL?');
  await client.run('window.PlacarTvTexts.setProgress(900)');
  assert.notEqual(await client.run("document.querySelector('.tvt-poll-pct').textContent"), '43,16%', 'contando na entrada');
  // Sem QR: o painel ocupa o lugar dele.
  await start({ question: '', options: options.slice(0, 2) });
  assert.deepEqual([(await rect('.tvt-poll-panel'))[2], await client.run("document.querySelectorAll('.tvt-poll-qr, .tvt-poll-question').length"), await client.run("document.querySelectorAll('.tvt-poll-col').length")], [1244, 0, 2]);
  assert.equal(await start({ options: [{ label: 'A', value: 'x' }] }), false, 'sem porcentagem válida não entra');
  await client.run('window.PlacarTvTexts.stop(false)');
});

test('Modelo TV no Chrome: enquete não quebra palavra com hífen', { skip: !browserPath && 'sem Chrome/Edge' }, async () => {
  const client = await (pageOnce = pageOnce || openPage());
  await client.run(`window.PlacarTvTexts.start('poll', ${JSON.stringify({ options: [{ label: 'Vasco x Atlético-MG', value: '1' }, { label: 'B', value: '2' }, { label: 'C', value: '3' }, { label: 'D', value: '4' }] })}, { fixed: true, instant: true })`);
  const word = await client.run("(() => { const w = [...document.querySelectorAll('.tvt-poll-word')].find(n => n.textContent === 'ATLÉTICO-MG'); return w ? w.getClientRects().length : -1; })()");
  assert.equal(word, 1, 'ATLÉTICO-MG numa linha só');
  await client.run('window.PlacarTvTexts.stop(false)');
});
